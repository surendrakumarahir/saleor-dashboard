/**
 * Google Search Console (GSC) Service — Zero-dependency RS256 JWT + 6h Cache
 */

import fs from "fs";
import path from "path";
import { requestWithRetry } from "./httpClient.js";
import {
  getGoogleOAuthStatus,
  loadServiceAccountCreds,
  resolveGoogleAccessToken,
} from "./googleAuth.js";
import { readJsonFile, writeJsonAtomic } from "./storage.js";

const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const CACHE_FILE = "gsc-cache.json";
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

function getServiceAccountConfig(rootDir) {
  const jsonPath = process.env.GSC_SERVICE_ACCOUNT_JSON_PATH || "";
  const siteUrl = process.env.GSC_SITE_URL || "sc-domain:easytopick.in";
  if (!jsonPath)
    return { configured: false, siteUrl, reason: "GSC_SERVICE_ACCOUNT_JSON_PATH not set in .env" };

  const resolved = path.isAbsolute(jsonPath) ? jsonPath : path.resolve(rootDir, jsonPath);
  if (!fs.existsSync(resolved)) {
    return {
      configured: false,
      siteUrl,
      reason: `Service account JSON file not found at: ${resolved}`,
    };
  }

  try {
    const creds = JSON.parse(fs.readFileSync(resolved, "utf8"));
    if (!creds.client_email || !creds.private_key) {
      return {
        configured: false,
        siteUrl,
        reason: "Invalid Service Account JSON (missing client_email or private_key)",
      };
    }
    return { configured: true, siteUrl, creds };
  } catch (err) {
    return {
      configured: false,
      siteUrl,
      reason: `Failed to parse Service Account JSON: ${err.message}`,
    };
  }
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

async function queryGscApi(token, siteUrl, payload) {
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
    const oauth = getGoogleOAuthStatus();
    if (oauth.connected) {
      return {
        connected: true,
        mode: "oauth",
        siteUrl: oauth.gscSiteUrl || "sc-domain:easytopick.in",
        clientEmail: oauth.email,
        oauthClientConfigured: oauth.oauthClientConfigured,
        reason: null,
        setupGuide: [],
      };
    }

    const cfg = getServiceAccountConfig(rootDir);
    return {
      connected: cfg.configured,
      mode: cfg.configured ? "service-account" : "none",
      siteUrl: cfg.siteUrl,
      oauthClientConfigured: oauth.oauthClientConfigured,
      reason: cfg.configured
        ? null
        : oauth.oauthClientConfigured
          ? "Click 'Sign in with Google' to connect Search Console & GA4 in 1 click."
          : cfg.reason,
      clientEmail: cfg.creds?.client_email || null,
      setupGuide: [
        "1. Sabse Aasan (Recommended): Google Cloud Console -> Credentials -> Create OAuth Client ID (Web App) me Redirect URI `http://localhost:9010/api/google/oauth/callback` daalein aur `.env` me `GOOGLE_OAUTH_CLIENT_ID` & `GOOGLE_OAUTH_CLIENT_SECRET` set karke 'Sign in with Google' click karein.",
        "2. Ya Service Account JSON: `.env` me `GSC_SERVICE_ACCOUNT_JSON_PATH` aur `GSC_SITE_URL` set karein.",
      ],
    };
  }

  async function getPages(days = 28) {
    const auth = await resolveGoogleAccessToken({ rootDir, scope: GSC_SCOPE });
    if (!auth) {
      return { connected: false, status: getStatus(), pages: [] };
    }

    const cacheKey = `pages_${days}_${auth.gscSiteUrl}`;
    const cache = readJsonFile(CACHE_FILE, {});
    const cached = cache[cacheKey];
    if (cached && Date.now() - cached.fetchedAt < SIX_HOURS_MS) {
      return { connected: true, cached: true, ...cached.data };
    }

    const { startDate, endDate } = getDateRange(days);
    const rows = await queryGscApi(auth.token, auth.gscSiteUrl, {
      startDate,
      endDate,
      dimensions: ["page"],
      rowLimit: 25000,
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
    const auth = await resolveGoogleAccessToken({ rootDir, scope: GSC_SCOPE });
    if (!auth) {
      return { connected: false, queries: [] };
    }

    const cacheKey = `queries_${days}_${pageUrl}`;
    const cache = readJsonFile(CACHE_FILE, {});
    const cached = cache[cacheKey];
    if (cached && Date.now() - cached.fetchedAt < SIX_HOURS_MS) {
      return { connected: true, cached: true, queries: cached.data };
    }

    const { startDate, endDate } = getDateRange(days);
    const rows = await queryGscApi(auth.token, auth.gscSiteUrl, {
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
    const auth = await resolveGoogleAccessToken({ rootDir, scope: GSC_SCOPE });
    if (!auth) {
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
      const rows = await queryGscApi(auth.token, auth.gscSiteUrl, {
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

    const auth = await resolveGoogleAccessToken({ rootDir, scope: GSC_SCOPE });
    if (auth) {
      try {
        const res = await requestWithRetry(
          "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${auth.token}`,
            },
            body: JSON.stringify({
              inspectionUrl: cleanUrl,
              siteUrl: auth.gscSiteUrl,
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

  async function fetchSitemapUrls(limit = 60) {
    const cleanBase = storefrontUrl.replace(/\/+$/, "");
    const urls = [];
    try {
      const res = await requestWithRetry(`${cleanBase}/sitemap.xml`, { timeoutMs: 10000 }, 1);
      if (res.status !== 200) return [];
      const locs = [...res.body.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)].map(m => m[1].trim());

      // Handle sitemapindex if child sitemaps are listed
      const childSitemaps = locs.filter(u => u.endsWith(".xml"));
      if (childSitemaps.length > 0) {
        for (const sm of childSitemaps.slice(0, 3)) {
          try {
            const cRes = await requestWithRetry(sm, { timeoutMs: 8000 }, 1);
            if (cRes.status === 200) {
              const cLocs = [...cRes.body.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)].map(m =>
                m[1].trim(),
              );
              urls.push(...cLocs.filter(u => !u.endsWith(".xml")));
            }
          } catch {
            // ignore child sitemap failure
          }
          if (urls.length >= limit) break;
        }
      } else {
        urls.push(...locs);
      }
    } catch {
      // ignore
    }
    return Array.from(new Set(urls)).slice(0, limit);
  }

  async function bulkInspectUrls({ urls = [], forceRefresh = false }) {
    const cap = Array.from(new Set(urls.map(u => String(u || "").trim()).filter(Boolean))).slice(
      0,
      30,
    );
    const statusInfo = getStatus();
    const gscResource = encodeURIComponent(statusInfo.siteUrl || "sc-domain:easytopick.in");
    const results = [];
    let idx = 0;

    async function worker() {
      while (idx < cap.length) {
        const cur = cap[idx++];
        try {
          const r = await inspectUrl(cur, forceRefresh);
          results.push({
            ...r,
            gscConsoleUrl: `https://search.google.com/search-console/inspect?resource_id=${gscResource}&id=${encodeURIComponent(
              cur,
            )}`,
          });
        } catch (err) {
          results.push({
            url: cur,
            indexed: null,
            verdict: "ERROR",
            coverageState: err.message,
            gscConsoleUrl: `https://search.google.com/search-console/inspect?resource_id=${gscResource}&id=${encodeURIComponent(
              cur,
            )}`,
          });
        }
        await new Promise(resolve => setTimeout(resolve, 200));
      }
    }

    await Promise.all([worker(), worker()]);

    const indexedCount = results.filter(r => r.indexed === true).length;
    const notIndexedCount = results.filter(r => r.indexed === false).length;
    const unknownCount = results.filter(r => r.indexed === null).length;

    return {
      connected: statusInfo.connected,
      total: results.length,
      indexedCount,
      notIndexedCount,
      unknownCount,
      items: results,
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
    fetchSitemapUrls,
    bulkInspectUrls,
  };
}
