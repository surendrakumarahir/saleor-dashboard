/**
 * Analytics & Organic Revenue Attribution (Saleor Orders + GSC + Optional GA4)
 */

export async function getAnalyticsOverview({ saleorGraphQL, token, gscService }) {
  let saleorSummary = {
    connected: false,
    ordersCount: 0,
    totalRevenueInr: 0,
    topProducts: [],
  };

  if (token) {
    try {
      const data = await saleorGraphQL(
        `query AnalyticsOrders {
          orders(first: 50) {
            edges {
              node {
                id
                created
                total { gross { amount currency } }
                lines {
                  productName
                  quantity
                  totalPrice { gross { amount } }
                }
              }
            }
          }
        }`,
        {},
        token,
      );

      const orders = (data?.orders?.edges || []).map(e => e.node);
      let totalRevenue = 0;
      const productRev = new Map();

      for (const ord of orders) {
        totalRevenue += Number(ord.total?.gross?.amount || 0);
        for (const line of ord.lines || []) {
          const name = line.productName || "Unknown";
          const amt = Number(line.totalPrice?.gross?.amount || 0);
          const prev = productRev.get(name) || { name, units: 0, revenueInr: 0 };
          prev.units += line.quantity || 0;
          prev.revenueInr += amt;
          productRev.set(name, prev);
        }
      }

      saleorSummary = {
        connected: true,
        ordersCount: orders.length,
        totalRevenueInr: Math.round(totalRevenue),
        topProducts: [...productRev.values()].sort((a, b) => b.revenueInr - a.revenueInr).slice(0, 10),
      };
    } catch (err) {
      saleorSummary.error = err.message;
    }
  }

  let gscSummary = { connected: false, clicks: 0, impressions: 0, avgCtr: 0 };
  try {
    const gsc = await gscService.getPages(28);
    if (gsc.connected) {
      const clicks = gsc.pages.reduce((a, p) => a + (p.clicks || 0), 0);
      const impressions = gsc.pages.reduce((a, p) => a + (p.impressions || 0), 0);
      gscSummary = {
        connected: true,
        clicks,
        impressions,
        avgCtr: impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0,
      };
    }
  } catch {
    // Ignore GSC errors
  }

  const ga4PropertyId = process.env.GA4_PROPERTY_ID || "";
  const ga4 = {
    configured: Boolean(ga4PropertyId && process.env.GSC_SERVICE_ACCOUNT_JSON_PATH),
    propertyId: ga4PropertyId || null,
    organicSessions: null,
    organicRevenueInr: null,
    conversionRate: null,
    setupNote:
      "Set GA4_PROPERTY_ID and grant Service Account 'Viewer' access in GA4 Property Access Management to attribute organic sessions & organic-only revenue.",
  };

  return {
    saleor: saleorSummary,
    gsc: gscSummary,
    ga4,
    attributionNote:
      "Total Saleor Revenue and Organic-Attributed Revenue (GA4) are kept strictly separate and never mixed.",
  };
}
