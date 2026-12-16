/** Date-bounded Saleor sales, GSC visibility and GA4 organic search analytics. */
import fs from "fs";
import path from "path";
import { resolveGoogleAccessToken } from "./googleAuth.js";
import { requestWithRetry } from "./httpClient.js";

const GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const GA4_REPORT_CACHE = new Map();

function dateBounds(days) {
  const safeDays = Math.min(365, Math.max(1, Number.parseInt(days, 10) || 28));
  const end = new Date();
  end.setDate(end.getDate() - 2);
  const start = new Date(end);
  start.setDate(start.getDate() - safeDays + 1);
  return {
    days: safeDays,
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

function readServiceAccount(rootDir) {
  const configPath = process.env.GSC_SERVICE_ACCOUNT_JSON_PATH || "";
  if (!configPath) return { error: "GSC_SERVICE_ACCOUNT_JSON_PATH is not configured." };
  const resolved = path.isAbsolute(configPath)
    ? configPath
    : path.resolve(rootDir || process.cwd(), configPath);
  try {
    const credentials = JSON.parse(fs.readFileSync(resolved, "utf8"));
    if (!credentials.client_email || !credentials.private_key)
      return { error: "Service account JSON is missing client_email/private_key." };
    return { credentials };
  } catch (error) {
    return { error: `Service account credentials unavailable: ${error.message}` };
  }
}

async function fetchGa4OrganicUncached({ propertyId, token, startDate, endDate }) {
  const endpoint = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`;
  const postReport = async body => {
    const response = await requestWithRetry(
      endpoint,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      2,
    );
    const data = JSON.parse(response.body);
    if (response.status !== 200)
      throw new Error(data?.error?.message || `GA4 Data API error (${response.status})`);
    return data;
  };
  const organicFilter = {
    filter: {
      fieldName: "sessionDefaultChannelGroup",
      stringFilter: { matchType: "EXACT", value: "Organic Search" },
    },
  };
  const dateRanges = [{ startDate, endDate }];
  const metrics = ["sessions", "ecommercePurchases", "purchaseRevenue", "sessionKeyEventRate"].map(
    name => ({ name }),
  );
  const [summary, landingPages] = await Promise.all([
    postReport({
      dateRanges,
      dimensions: [{ name: "sessionDefaultChannelGroup" }],
      metrics,
      dimensionFilter: organicFilter,
    }),
    postReport({
      dateRanges,
      dimensions: [{ name: "landingPagePlusQueryString" }],
      metrics,
      dimensionFilter: organicFilter,
      limit: 100,
    }),
  ]);
  const rows = summary.rows || [];
  const totals = rows.reduce((acc, row) => {
    (row.metricValues || []).forEach((value, index) => {
      acc[index] = (acc[index] || 0) + Number(value.value || 0);
    });
    return acc;
  }, []);
  const pages = (landingPages.rows || []).map(row => ({
    landingPage: row.dimensionValues?.[0]?.value || "",
    sessions: Number(row.metricValues?.[0]?.value || 0),
    purchases: Number(row.metricValues?.[1]?.value || 0),
    purchaseRevenue: Number(row.metricValues?.[2]?.value || 0),
    sessionKeyEventRate: Number(row.metricValues?.[3]?.value || 0),
  }));
  return {
    connected: true,
    startDate,
    endDate,
    organicSessions: totals[0] || 0,
    ecommercePurchases: totals[1] || 0,
    organicRevenue: totals[2] || 0,
    currencyCode: summary.metadata?.currencyCode || process.env.GA4_CURRENCY_CODE || "INR",
    sessionKeyEventRate: Number(rows[0]?.metricValues?.[3]?.value || 0),
    landingPages: pages.sort((a, b) => b.sessions - a.sessions).slice(0, 20),
  };
}

async function fetchGa4Organic(args) {
  const key = `${args.propertyId}:${args.startDate}:${args.endDate}`;
  const cached = GA4_REPORT_CACHE.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.promise;
  const promise = fetchGa4OrganicUncached(args);
  GA4_REPORT_CACHE.set(key, { promise, expiresAt: Date.now() + 15 * 60 * 1000 });
  try {
    return await promise;
  } catch (error) {
    GA4_REPORT_CACHE.delete(key);
    throw error;
  }
}

export async function getAnalyticsOverview({
  saleorGraphQL,
  token,
  gscService,
  rootDir,
  days = 28,
}) {
  const range = dateBounds(days);
  const saleor = {
    connected: false,
    ordersCount: 0,
    totalRevenueInr: 0,
    revenueByCurrency: {},
    topProducts: [],
    startDate: range.startDate,
    endDate: range.endDate,
  };
  if (token) {
    try {
      const orders = [];
      let after = null;
      let hasNextPage = true;
      while (hasNextPage && orders.length < 5000) {
        const data = await saleorGraphQL(
          `query AnalyticsOrders($after: String, $from: DateTime, $to: DateTime) {
            orders(first: 100, after: $after, where: { createdAt: { gte: $from, lte: $to }, status: { oneOf: [UNFULFILLED, PARTIALLY_FULFILLED, FULFILLED] } }) {
              edges { cursor node { id created status total { gross { amount currency } } lines { productName quantity totalPrice { gross { amount currency } } } } }
              pageInfo { hasNextPage endCursor }
            }
          }`,
          { after, from: `${range.startDate}T00:00:00Z`, to: `${range.endDate}T23:59:59Z` },
          token,
        );
        const connection = data?.orders;
        orders.push(...(connection?.edges || []).map(edge => edge.node));
        hasNextPage = Boolean(connection?.pageInfo?.hasNextPage && connection.pageInfo.endCursor);
        after = connection?.pageInfo?.endCursor || null;
        if (!connection?.edges?.length) break;
      }
      const revenueByCurrency = {};
      const productRevenue = new Map();
      for (const order of orders) {
        const amount = Number(order.total?.gross?.amount || 0);
        const currency = order.total?.gross?.currency || "UNKNOWN";
        revenueByCurrency[currency] = (revenueByCurrency[currency] || 0) + amount;
        for (const line of order.lines || []) {
          const name = line.productName || "Unknown";
          const lineCurrency = line.totalPrice?.gross?.currency || currency;
          const item = productRevenue.get(`${name}:${lineCurrency}`) || {
            name,
            units: 0,
            revenue: 0,
            currency: lineCurrency,
          };
          item.units += Number(line.quantity || 0);
          item.revenue += Number(line.totalPrice?.gross?.amount || 0);
          productRevenue.set(`${name}:${lineCurrency}`, item);
        }
      }
      saleor.connected = true;
      saleor.ordersCount = orders.length;
      saleor.revenueByCurrency = Object.fromEntries(
        Object.entries(revenueByCurrency).map(([currency, value]) => [
          currency,
          Number(value.toFixed(2)),
        ]),
      );
      saleor.totalRevenueInr = Number((revenueByCurrency.INR || 0).toFixed(2));
      saleor.topProducts = [...productRevenue.values()]
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 10);
      if (hasNextPage) saleor.truncated = true;
    } catch (error) {
      saleor.error = error.message;
    }
  }

  let gsc = { connected: false, clicks: 0, impressions: 0, avgCtr: 0 };
  try {
    const result = await gscService.getPages(range.days);
    if (result.connected) {
      const clicks = result.pages.reduce((sum, page) => sum + (page.clicks || 0), 0);
      const impressions = result.pages.reduce((sum, page) => sum + (page.impressions || 0), 0);
      gsc = {
        connected: true,
        startDate: result.startDate,
        endDate: result.endDate,
        clicks,
        impressions,
        avgCtr: impressions ? Number(((clicks / impressions) * 100).toFixed(2)) : 0,
      };
    }
  } catch (error) {
    gsc.error = error.message;
  }

  const googleAuth = await resolveGoogleAccessToken({ rootDir, scope: GA4_SCOPE });
  const propertyId = process.env.GA4_PROPERTY_ID || googleAuth?.ga4PropertyId || "";
  const ga4 = {
    configured: Boolean(propertyId && googleAuth?.token),
    connected: false,
    propertyId: propertyId || null,
    organicSessions: null,
    organicRevenue: null,
    ecommercePurchases: null,
    sessionKeyEventRate: null,
    landingPages: [],
    setupNote:
      "Sign in with Google (OAuth2) ya GA4_PROPERTY_ID + Service Account set karein to auto-fetch organic sessions & revenue.",
  };
  if (propertyId && googleAuth?.token) {
    try {
      Object.assign(
        ga4,
        await fetchGa4Organic({
          propertyId,
          token: googleAuth.token,
          startDate: range.startDate,
          endDate: range.endDate,
        }),
      );
      ga4.configured = true;
    } catch (err) {
      ga4.error = err.message;
    }
  }

  return {
    range,
    saleor,
    gsc,
    ga4,
    attributionNote:
      "Saleor gross sales and GA4 Organic Search revenue are shown as separate metrics; GA4 attribution can differ from order totals.",
  };
}
