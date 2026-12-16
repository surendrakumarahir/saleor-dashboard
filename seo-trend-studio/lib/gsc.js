/**
 * Google Search Console (GSC) Service — Zero-dependency RS256 JWT + 6h Cache
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { requestWithRetry } from "./httpClient.js";
import { readJsonFile, writeJsonAtomic } from "./storage.js";

const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const CACHE_FILE = "gsc-cache.json";
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

let cachedAccessToken = null;
let cachedTokenExpiresAt = 0;

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function getServiceAccountConfig(rootDir) {
  const jsonPath = process.env.GSC_SERVICE_ACCOUNT_JSON_PATH || "";
  const siteUrl = process.env.GSC_SITE_URL || "sc-domain:easytopick.in";
  if (!jsonPath) return { configured: false, siteUrl, reason: "GSC_SERVICE_ACCOUNT_JSON_PATH not set in .env" };

  const resolved = path.isAbsolute(jsonPath) ? jsonPath : path.resolve(rootDir, jsonPath);
  if (!fs.existsSync(resolved)) {
    return { configured: false, siteUrl, reason: `Service account JSON file not found at: ${resolved}` };
  }

  try {
    const creds = JSON.parse(fs.readFileSync(resolved, "utf8"));
    if (!creds.client_email || !creds.private_key) {
      return { configured: false, siteUrl, reason: "Invalid Service Account JSON (missing client_email or private_key)" };
    }
    return { configured: true, siteUrl, creds };
  } catch (err) {
    return { configured: false, siteUrl, reason: `Failed to parse Service Account JSON: ${err.message}` };
  }
}

async function getAccessToken(creds) {
  if (cachedAccessToken && Date.now() < cachedTokenExpiresAt - 60000) {
    return cachedAccessToken;
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope: GSC_SCOPE,
      aud: "https://oauth2.googleapis.com/token",
      exp: now + 3600,
      iat: now,
    }),
  );

  const sign = crypto.createSign("RSA-SHA256");
  sign.update(`${header}.${claim}`);
  sign.end();
  const signature = base64UrlEncode(sign.sign(creds.private_key));
  const assertion = `${header}.${claim}.${signature}`;

  const body = `grant_type=${encodeURIComponent(
    "urn:ietf:params:oauth:grant-type:jwt-bearer",
  )}&assertion=${encodeURIComponent(assertion)}`;

  const res = await requestWithRetry("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  const data = JSON.parse(res.body);
  if (res.status !== 200 || !data.access_token) {
    throw new Error(data.error_description || data.error || `OAuth token error (${res.status})`);
  }

  cachedAccessToken = data.access_token;
  cachedTokenExpiresAt = Date.now() + (data.expires_in || 3600) * 1000;
  return cachedAccessToken;
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function getDateRange(days) {
  const end = new Date();
  end.setDate(end.getDate() - 2); // GSC data has ~2 day lag
  const start = new Date(end);
  start.setDate(start.getDate() - Math.max(1, days - 1));
  return { startDate: formatDate(start), endDate: formatDate(end) };
}

function expectedCtrForPosition(pos) {
  if (pos <= 1.5) return 0.25;
  if (pos <= 2.5) return 0.14;
  if (pos <= 3.5) return 0.09;
  if (pos <= 5.5) return 0.05;
  if (pos <= 10.5) return 0.025;
  if (pos <= 20.5) return 0.01;
  return 0.004;
}

export function extractSlugFromUrl(pageUrl, storefrontUrl) {
  try {
    const parsed = new URL(pageUrl);
    const match = parsed.pathname.match(/\/products\/([^/?#]+)/i);
    if (match) return match[1];
  } catch {
    const cleanBase = (storefrontUrl || "").replace(/\/+$/, "");
    if (cleanBase && pageUrl.startsWith(`${cleanBase}/products/`)) {
      return pageUrl.slice(`${cleanBase}/products/`.length).split(/[/?#]/)[0];
    }
  }
  return "";
}

async function queryGscApi(creds, siteUrl, payload) {
  const token = await getAccessToken(creds);
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(
    siteUrl,
  )}/searchAnalytics/query`;

  const res = await requestWithRetry(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = JSON.parse(res.body);
  if (res.status !== 200) {
    throw new Error(data?.error?.message || `GSC API error (${res.status})`);
  }
  return data.rows || [];
}

export function createGscService({ rootDir, storefrontUrl }) {
  function getStatus() {
    const cfg = getServiceAccountConfig(rootDir);
    return {
      connected: cfg.configured,
      siteUrl: cfg.siteUrl,
      reason: cfg.reason || null,
      clientEmail: cfg.creds?.client_email || null,
      setupGuide: [
        "1. Google Cloud Console me jakar 'Google Search Console API' enable karein.",
        "2. IAM & Admin -> Service Accounts me ek Service Account banayein aur uski JSON key download karein.",
        "3. Google Search Console (search.google.com/search-console) me easytopick.in property ke Settings -> Users & permissions me us Service Account email ko 'Full' ya 'Restricted' user add karein.",
        "4. Root .env file me GSC_SERVICE_ACCOUNT_JSON_PATH=./gsc-key.json aur GSC_SITE_URL=sc-domain:easytopick.in set karein aur server restart karein.",
      ],
    };
  }

  async function getPages(days = 28) {
    const cfg = getServiceAccountConfig(rootDir);
    if (!cfg.configured) {
      return { connected: false, status: getStatus(), pages: [] };
    }

    const cacheKey = `pages_${days}`;
    const cache = readJsonFile(CACHE_FILE, {});
    const cached = cache[cacheKey];
    if (cached && Date.now() - cached.fetchedAt < SIX_HOURS_MS) {
      return { connected: true, cached: true, ...cached.data };
    }

    const { startDate, endDate } = getDateRange(days);
    const rows = await queryGscApi(cfg.creds, cfg.siteUrl, {
      startDate,
      endDate,
      dimensions: ["page"],
      rowLimit: 250,
    });

    const pages = rows.map(r => {
      const page = r.keys?.[0] || "";
      const pos = Number((r.position || 0).toFixed(1));
      const ctr = Number((r.ctr || 0).toFixed(4));
      const impressions = r.impressions || 0;
      const clicks = r.clicks || 0;
      const isQuickWin = pos >= 8 && pos <= 20 && impressions > 50;
      const isLowCtr = impressions > 50 && ctr < expectedCtrForPosition(pos);

      return {
        page,
        slug: extractSlugFromUrl(page, storefrontUrl),
        clicks,
        impressions,
        ctr,
        position: pos,
        isQuickWin,
        isLowCtr,
      };
    });

    const result = { startDate, endDate, days, pages };
    cache[cacheKey] = { fetchedAt: Date.now(), data: result };
    writeJsonAtomic(CACHE_FILE, cache);
    return { connected: true, cached: false, ...result };
  }

  async function getQueriesForPage(pageUrl, days = 28) {
    const cfg = getServiceAccountConfig(rootDir);
    if (!cfg.configured) {
      return { connected: false, queries: [] };
    }

    const cacheKey = `queries_${days}_${pageUrl}`;
    const cache = readJsonFile(CACHE_FILE, {});
    const cached = cache[cacheKey];
    if (cached && Date.now() - cached.fetchedAt < SIX_HOURS_MS) {
      return { connected: true, cached: true, queries: cached.data };
    }

    const { startDate, endDate } = getDateRange(days);
    const rows = await queryGscApi(cfg.creds, cfg.siteUrl, {
      startDate,
      endDate,
      dimensions: ["query"],
      dimensionFilterGroups: [
        {
          filters: [{ dimension: "page", operator: "equals", expression: pageUrl }],
        },
      ],
      rowLimit: 25,
    });

    const queries = rows.map(r => ({
      query: r.keys?.[0] || "",
      clicks: r.clicks || 0,
      impressions: r.impressions || 0,
      ctr: Number((r.ctr || 0).toFixed(4)),
      position: Number((r.position || 0).toFixed(1)),
    }));

    cache[cacheKey] = { fetchedAt: Date.now(), data: queries };
    writeJsonAtomic(CACHE_FILE, cache);
    return { connected: true, cached: false, queries };
  }

  async function getQuickWins(days = 28) {
    const data = await getPages(days);
    if (!data.connected) return data;
    return {
      ...data,
      pages: data.pages.filter(p => p.isQuickWin).sort((a, b) => b.impressions - a.impressions),
    };
  }

  async function getLowCtr(days = 28) {
    const data = await getPages(days);
    if (!data.connected) return data;
    return {
      ...data,
      pages: data.pages.filter(p => p.isLowCtr).sort((a, b) => b.impressions - a.impressions),
    };
  }

  async function compareBeforeAfter(pageUrl, publishedAt) {
    const cfg = getServiceAccountConfig(rootDir);
    if (!cfg.configured) {
      return { connected: false, before: [], after: [] };
    }

    const pubDate = publishedAt ? new Date(publishedAt) : new Date(Date.now() - 16 * 86400000);
    const beforeStart = new Date(pubDate);
    beforeStart.setDate(beforeStart.getDate() - 14);
    const beforeEnd = new Date(pubDate);
    beforeEnd.setDate(beforeEnd.getDate() - 1);

    const afterStart = new Date(pubDate);
    const afterEnd = new Date(pubDate);
    afterEnd.setDate(afterEnd.getDate() + 13);

    const fetchWindow = async (start, end) => {
      const rows = await queryGscApi(cfg.creds, cfg.siteUrl, {
        startDate: formatDate(start),
        endDate: formatDate(end),
        dimensions: ["date"],
        dimensionFilterGroups: pageUrl
          ? [{ filters: [{ dimension: "page", operator: "equals", expression: pageUrl }] }]
          : undefined,
        rowLimit: 30,
      });
      return rows.map(r => ({
        date: r.keys?.[0] || "",
        clicks: r.clicks || 0,
        impressions: r.impressions || 0,
        position: Number((r.position || 0).toFixed(1)),
      }));
    };

    const [before, after] = await Promise.all([
      fetchWindow(beforeStart, beforeEnd),
      fetchWindow(afterStart, afterEnd),
    ]);

    return { connected: true, page: pageUrl, publishedAt: formatDate(pubDate), before, after };
  }

  async function inspectUrl(pageUrl, forceRefresh = false) {
    const cleanUrl = String(pageUrl || "").trim();
    if (!cleanUrl) throw new Error("pageUrl is required.");

    const googleSiteSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(
      `site:${cleanUrl.replace(/^https?:\/\//, "")}`,
    )}`;

    const cacheKey = `inspect_${cleanUrl}`;
    const cache = readJsonFile(CACHE_FILE, {});
    if (!forceRefresh && cache[cacheKey] && Date.now() - cache[cacheKey].fetchedAt < SIX_HOURS_MS) {
      return { cached: true, ...cache[cacheKey].data };
    }

    const cfg = getServiceAccountConfig(rootDir);
    if (cfg.configured) {
      try {
        const token = await getAccessToken(cfg.creds);
        const res = await requestWithRetry(
          "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              inspectionUrl: cleanUrl,
              siteUrl: cfg.siteUrl,
            }),
          },
          2,
        );

        const data = JSON.parse(res.body);
        if (res.status === 200 && data.inspectionResult?.indexStatusResult) {
          const idx = data.inspectionResult.indexStatusResult;
          const verdict = idx.verdict || "VERDICT_UNSPECIFIED";
          const indexed = verdict === "PASS";
          const result = {
            source: "gsc-url-inspection",
            connected: true,
            url: cleanUrl,
            indexed,
            verdict,
            coverageState: idx.coverageState || "Unknown",
            lastCrawlTime: idx.lastCrawlTime || null,
            pageFetchState: idx.pageFetchState || null,
            robotsTxtState: idx.robotsTxtState || null,
            googleSiteSearchUrl,
          };
          cache[cacheKey] = { fetchedAt: Date.now(), data: result };
          writeJsonAtomic(CACHE_FILE, cache);
          return { cached: false, ...result };
        }
      } catch (err) {
        // Fall through to live HTTP/noindex check with warning
        console.warn("GSC URL Inspection failed:", err.message);
      }
    }

    // Fallback when GSC Service Account is not configured:
    // Check live storefront HTTP status + x-robots-tag / meta robots noindex
    let httpStatus = null;
    let hasNoindex = false;
    let checkError = null;
    try {
      const pageRes = await requestWithRetry(cleanUrl, { method: "GET", timeoutMs: 8000 }, 1);
      httpStatus = pageRes.status;
      const xRobots = String(pageRes.headers?.["x-robots-tag"] || "").toLowerCase();
      const metaNoindex = /<meta[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(
        pageRes.body.slice(0, 15000),
      );
      hasNoindex = xRobots.includes("noindex") || metaNoindex;
    } catch (err) {
      checkError = err.message;
    }

    return {
      source: "http-fallback",
      connected: false,
      url: cleanUrl,
      indexed: null,
      verdict: "UNKNOWN",
      coverageState: checkError
        ? `Storefront unreachable (${checkError})`
        : hasNoindex
          ? `Blocked by noindex (HTTP ${httpStatus})`
          : httpStatus === 200
            ? `Page Live (HTTP 200, indexable) — Connect GSC for official Google index status`
            : `Storefront returned HTTP ${httpStatus}`,
      httpStatus,
      hasNoindex,
      lastCrawlTime: null,
      googleSiteSearchUrl,
    };
  }

  return {
    getStatus,
    getPages,
    getQueriesForPage,
    getQuickWins,
    getLowCtr,
    compareBeforeAfter,
    inspectUrl,
  };
}
