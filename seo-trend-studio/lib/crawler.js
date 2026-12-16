/**
 * SSRF-Safe Technical SEO Crawler for easytopick.in
 */

import crypto from "crypto";
import { requestWithRetry } from "./httpClient.js";
import { assertSafeExternalUrl } from "./security.js";
import { readJsonFile, writeJsonSerialized } from "./storage.js";

const CRAWLER_FILE = "crawler-reports.json";

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function extractPageSeoSignals(html, pageUrl, status, responseTimeMs, headers = {}) {
  const snippet = String(html || "").slice(0, 250000);
  const titleMatch = snippet.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";

  const metaDescMatch =
    snippet.match(/<meta[^>]*name=["']description["'][^>]*content=["']([\s\S]*?)["'][^>]*>/i) ||
    snippet.match(/<meta[^>]*content=["']([\s\S]*?)["'][^>]*name=["']description["'][^>]*>/i);
  const metaDescription = metaDescMatch ? metaDescMatch[1].replace(/\s+/g, " ").trim() : "";

  const canonicalMatch =
    snippet.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/i) ||
    snippet.match(/<link[^>]*href=["']([^"']+)["'][^>]*rel=["']canonical["'][^>]*>/i);
  const canonical = canonicalMatch ? canonicalMatch[1].trim() : "";

  const h1Matches = snippet.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi) || [];
  const h1Count = h1Matches.length;

  const robotsMeta =
    snippet.match(/<meta[^>]*name=["']robots["'][^>]*content=["']([^"']+)["'][^>]*>/i)?.[1] || "";
  const xRobots = String(headers["x-robots-tag"] || "");
  const isNoindex = `${robotsMeta} ${xRobots}`.toLowerCase().includes("noindex");

  // Image alt check
  const imgTags = snippet.match(/<img\b[^>]*>/gi) || [];
  const missingAltCount = imgTags.filter(tag => {
    const altMatch = tag.match(/\balt=["']([^"']*)["']/i);
    return !altMatch || !altMatch[1].trim();
  }).length;

  // JSON-LD validation
  const jsonLdScripts = [...snippet.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  let invalidJsonLdCount = 0;
  for (const m of jsonLdScripts) {
    try {
      JSON.parse(m[1].trim());
    } catch {
      invalidJsonLdCount++;
    }
  }

  // Viewport mobile usability check
  const hasViewport = /<meta[^>]*name=["']viewport["']/i.test(snippet);

  // Extract internal links
  const baseHost = new URL(pageUrl).hostname.replace(/^www\./, "");
  const internalLinks = [];
  const hrefRegex = /<a\b[^>]*href=["']([^"'#]+)["']/gi;
  let linkMatch;
  while ((linkMatch = hrefRegex.exec(snippet)) !== null) {
    try {
      const resolved = new URL(linkMatch[1], pageUrl);
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      if (resolved.hostname.replace(/^www\./, "") === baseHost) {
        resolved.hash = "";
        internalLinks.push(resolved.toString());
      }
    } catch {
      // Ignore malformed links
    }
  }

  return {
    url: pageUrl,
    status,
    responseTimeMs,
    title,
    metaDescription,
    canonical,
    h1Count,
    isNoindex,
    missingAltCount,
    jsonLdCount: jsonLdScripts.length,
    invalidJsonLdCount,
    hasViewport,
    internalLinks: Array.from(new Set(internalLinks)),
  };
}

export function createCrawlerService({ storefrontUrl }) {
  const allowedHost = (() => {
    try {
      return new URL(storefrontUrl).hostname.replace(/^www\./, "");
    } catch {
      return "easytopick.in";
    }
  })();

  async function validateRobotsAndSitemap(baseUrl) {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    let robotsOk = false;
    let sitemapOk = false;
    let sitemapUrls = [];

    try {
      const robUrl = assertSafeExternalUrl(`${cleanBase}/robots.txt`, [allowedHost]);
      const r = await requestWithRetry(robUrl, { timeoutMs: 8000 }, 1);
      robotsOk = r.status === 200 && r.body.length > 0;
    } catch {
      robotsOk = false;
    }

    try {
      const smUrl = assertSafeExternalUrl(`${cleanBase}/sitemap.xml`, [allowedHost]);
      const s = await requestWithRetry(smUrl, { timeoutMs: 8000 }, 1);
      sitemapOk = s.status === 200 && s.body.includes("<url");
      const locs = [...s.body.matchAll(/<loc>(.*?)<\/loc>/gi)].map(m => m[1].trim());
      sitemapUrls = locs.slice(0, 100);
    } catch {
      sitemapOk = false;
    }

    return { robotsOk, sitemapOk, sitemapUrlsCount: sitemapUrls.length, sitemapUrls };
  }

  async function runAudit({ urls = [], maxPages = 20 }) {
    const cap = Math.min(Math.max(1, parseInt(maxPages, 10) || 20), 50);
    const seedUrls = (Array.isArray(urls) && urls.length > 0 ? urls : [storefrontUrl])
      .map(u => assertSafeExternalUrl(u, [allowedHost]));

    const visited = new Set();
    const queue = [...seedUrls];
    const pages = [];

    const infra = await validateRobotsAndSitemap(storefrontUrl);

    while (queue.length > 0 && visited.size < cap) {
      const current = queue.shift();
      if (visited.has(current)) continue;
      visited.add(current);

      try {
        const safeUrl = assertSafeExternalUrl(current, [allowedHost]);
        const start = Date.now();
        const res = await requestWithRetry(safeUrl, { timeoutMs: 12000 }, 1);
        const elapsed = Date.now() - start;

        const signals = extractPageSeoSignals(res.body, safeUrl, res.status, elapsed, res.headers);
        pages.push(signals);

        if (urls.length === 0) {
          for (const nextLink of signals.internalLinks) {
            if (!visited.has(nextLink) && queue.length + visited.size < cap * 2) {
              queue.push(nextLink);
            }
          }
        }
      } catch (err) {
        pages.push({
          url: current,
          status: 0,
          responseTimeMs: 0,
          error: err.message,
          title: "",
          metaDescription: "",
          canonical: "",
          h1Count: 0,
          isNoindex: false,
          missingAltCount: 0,
          jsonLdCount: 0,
          invalidJsonLdCount: 0,
          hasViewport: false,
          internalLinks: [],
        });
      }

      await sleep(120);
    }

    // Detect issues
    const issues = [];
    const titleCounts = new Map();
    const descCounts = new Map();
    for (const p of pages) {
      if (p.title) titleCounts.set(p.title.toLowerCase(), (titleCounts.get(p.title.toLowerCase()) || 0) + 1);
      if (p.metaDescription) {
        descCounts.set(p.metaDescription.toLowerCase(), (descCounts.get(p.metaDescription.toLowerCase()) || 0) + 1);
      }
    }

    const pushIssue = (url, severity, type, message) => {
      issues.push({
        id: `iss_${crypto.createHash("md5").update(`${url}:${type}`).digest("hex").slice(0, 10)}`,
        url,
        severity, // critical | warning | info
        type,
        message,
        resolved: false,
      });
    };

    for (const p of pages) {
      if (p.status === 404 || p.status >= 500 || p.status === 0) {
        pushIssue(p.url, "critical", "broken_page", `HTTP ${p.status} ${p.error || "Broken/unreachable page"}`);
      }
      if (p.url.startsWith("http://")) {
        pushIssue(p.url, "warning", "non_https", "Page uses HTTP instead of HTTPS.");
      }
      if (!p.title) {
        pushIssue(p.url, "critical", "missing_title", "Missing <title> tag.");
      } else if ((titleCounts.get(p.title.toLowerCase()) || 0) > 1) {
        pushIssue(p.url, "warning", "duplicate_title", `Duplicate title: "${p.title}"`);
      }
      if (!p.metaDescription) {
        pushIssue(p.url, "warning", "missing_meta", "Missing meta description.");
      } else if ((descCounts.get(p.metaDescription.toLowerCase()) || 0) > 1) {
        pushIssue(p.url, "warning", "duplicate_meta", "Duplicate meta description.");
      }
      if (!p.canonical) pushIssue(p.url, "warning", "missing_canonical", "Missing canonical tag.");
      if (p.h1Count === 0) pushIssue(p.url, "warning", "missing_h1", "Missing H1 heading.");
      if (p.h1Count > 1) pushIssue(p.url, "info", "multiple_h1", `Multiple H1 tags (${p.h1Count}).`);
      if (p.missingAltCount > 0) {
        pushIssue(p.url, "warning", "missing_alt", `${p.missingAltCount} image(s) missing alt text.`);
      }
      if (p.isNoindex) pushIssue(p.url, "critical", "noindex", "Page has noindex directive.");
      if (p.invalidJsonLdCount > 0) {
        pushIssue(p.url, "critical", "invalid_schema", `${p.invalidJsonLdCount} invalid JSON-LD block(s).`);
      }
      if (!p.hasViewport) pushIssue(p.url, "info", "mobile_viewport", "Missing mobile viewport meta tag.");
      if (p.responseTimeMs > 2500) {
        pushIssue(p.url, "warning", "slow_ttfb", `Slow response time (${p.responseTimeMs}ms).`);
      }
    }

    if (!infra.robotsOk) pushIssue(storefrontUrl, "warning", "robots_txt", "robots.txt missing or unreachable.");
    if (!infra.sitemapOk) pushIssue(storefrontUrl, "warning", "sitemap_xml", "sitemap.xml missing or invalid.");

    const report = {
      reportId: `crawl_${Date.now()}`,
      createdAt: new Date().toISOString(),
      pagesCrawled: pages.length,
      infra,
      pages: pages.map(({ internalLinks, ...rest }) => ({
        ...rest,
        internalLinksCount: internalLinks.length,
      })),
      issues,
    };

    await writeJsonSerialized(CRAWLER_FILE, report, 1);
    return report;
  }

  function getLatestReport() {
    return readJsonFile(CRAWLER_FILE, null);
  }

  async function resolveIssue(issueId, resolved = true) {
    const report = getLatestReport();
    if (!report) return null;
    const item = report.issues.find(i => i.id === issueId);
    if (!item) return null;
    item.resolved = Boolean(resolved);
    await writeJsonSerialized(CRAWLER_FILE, report, 1);
    return item;
  }

  return { runAudit, getLatestReport, resolveIssue };
}
