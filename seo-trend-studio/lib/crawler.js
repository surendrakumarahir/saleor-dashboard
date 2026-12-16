/**
 * SSRF-Safe Technical SEO Crawler for easytopick.in
 */

import crypto from "crypto";
import { requestWithRetry } from "./httpClient.js";
import { assertSafeExternalUrl, resolvePublicHost } from "./security.js";
import { readJsonFile, updateJsonSerialized, writeJsonSerialized } from "./storage.js";

const CRAWLER_FILE = "crawler-reports.json";

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function decodeXml(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function getSitemapLocations(xml) {
  return [...String(xml || "").matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc>/gi)]
    .map(match => decodeXml(match[1].trim()))
    .filter(Boolean);
}

function parseRobots(xml, userAgent = "*") {
  const groups = [];
  let group = { agents: [], rules: [] };
  for (const raw of String(xml || "").split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (group.rules.length) {
        groups.push(group);
        group = { agents: [], rules: [] };
      }
      group.agents.push(value.toLowerCase());
    } else if ((key === "disallow" || key === "allow") && value)
      group.rules.push({ type: key, path: value });
  }
  if (group.agents.length || group.rules.length) groups.push(group);
  const applicable = groups.filter(item => item.agents.includes(userAgent.toLowerCase()));
  const chosen = applicable.length ? applicable : groups.filter(item => item.agents.includes("*"));
  return chosen.flatMap(item => item.rules);
}

function isRobotsAllowed(url, rules) {
  const pathname = new URL(url).pathname;
  const matched = rules
    .filter(rule => pathname.startsWith(rule.path))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return !matched || matched.type === "allow";
}

function decodeHtmlText(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function parseAttributes(tag) {
  const attrs = {};
  const pattern = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let match;
  while ((match = pattern.exec(tag))) {
    const name = match[1].toLowerCase();
    attrs[name] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attrs;
}

async function fetchSafeUrl(url, allowedHost, maxRedirects = 4) {
  let current = url;
  const redirects = [];
  for (let i = 0; i <= maxRedirects; i++) {
    const resolved = await resolvePublicHost(current, [allowedHost]);
    current = resolved.url;
    const response = await requestWithRetry(
      current,
      { timeoutMs: 12000, lookup: resolved.lookup },
      1,
    );
    if (![301, 302, 303, 307, 308].includes(response.status))
      return { response, finalUrl: current, redirects };
    const location = response.headers.location;
    if (!location) return { response, finalUrl: current, redirects };
    const next = new URL(location, current).toString();
    redirects.push({ from: current, to: next, status: response.status });
    if (i === maxRedirects) throw new Error(`Redirect limit exceeded (${maxRedirects}).`);
    current = next;
  }
  throw new Error("Redirect limit exceeded.");
}

export function extractPageSeoSignals(html, pageUrl, status, responseTimeMs, headers = {}) {
  const snippet = String(html || "").slice(0, 250000);
  const titleMatch = snippet.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlText(titleMatch[1]) : "";

  const metaTags = [...snippet.matchAll(/<meta\b[^>]*>/gi)].map(match => parseAttributes(match[0]));
  const descriptionTag = metaTags.find(tag => tag.name?.toLowerCase() === "description");
  const metaDescription = decodeHtmlText(descriptionTag?.content || "");

  const linkTags = [...snippet.matchAll(/<link\b[^>]*>/gi)].map(match => parseAttributes(match[0]));
  const canonicalTag = linkTags.find(tag =>
    tag.rel?.toLowerCase().split(/\s+/).includes("canonical"),
  );
  const canonical = canonicalTag?.href?.trim() || "";

  const h1Matches = snippet.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi) || [];
  const h1Count = h1Matches.length;

  const robotsMeta = metaTags
    .filter(tag => tag.name?.toLowerCase() === "robots")
    .map(tag => tag.content || "")
    .join(" ");
  const xRobots = String(headers["x-robots-tag"] || "");
  const isNoindex = `${robotsMeta} ${xRobots}`.toLowerCase().includes("noindex");

  // Image alt check
  const imgTags = snippet.match(/<img\b[^>]*>/gi) || [];
  const missingAltCount = imgTags.filter(tag => {
    const attrs = parseAttributes(tag);
    return !("alt" in attrs) || !attrs.alt.trim();
  }).length;

  // JSON-LD validation
  const jsonLdScripts = [
    ...snippet.matchAll(
      /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  let invalidJsonLdCount = 0;
  for (const m of jsonLdScripts) {
    try {
      const schema = JSON.parse(m[1].trim());
      const records = Array.isArray(schema) ? schema : schema?.["@graph"] || [schema];
      if (
        !records.some(
          record => record && typeof record === "object" && record["@context"] && record["@type"],
        )
      )
        invalidJsonLdCount++;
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
    let sitemapSources = [];
    let robotsRules = [];

    try {
      const robResolved = await resolvePublicHost(`${cleanBase}/robots.txt`, [allowedHost]);
      const r = await requestWithRetry(
        robResolved.url,
        { timeoutMs: 8000, lookup: robResolved.lookup },
        1,
      );
      robotsOk = r.status === 200 && r.body.length > 0;
      if (robotsOk) {
        robotsRules = parseRobots(r.body);
        sitemapSources = [...r.body.matchAll(/^\s*Sitemap\s*:\s*(\S+)/gim)].map(match => match[1]);
      }
    } catch {
      robotsOk = false;
    }

    try {
      if (!sitemapSources.length) sitemapSources.push(`${cleanBase}/sitemap.xml`);
      const processed = new Set();
      while (sitemapSources.length && processed.size < 10 && sitemapUrls.length < 1000) {
        const sitemapUrl = sitemapSources.shift();
        if (processed.has(sitemapUrl)) continue;
        processed.add(sitemapUrl);
        const resolved = await resolvePublicHost(sitemapUrl, [allowedHost]);
        const response = await requestWithRetry(
          resolved.url,
          { timeoutMs: 10000, lookup: resolved.lookup },
          1,
        );
        if (response.status !== 200) continue;
        const locations = getSitemapLocations(response.body);
        if (/<sitemapindex\b/i.test(response.body))
          sitemapSources.push(...locations.slice(0, 10 - processed.size));
        else sitemapUrls.push(...locations);
      }
      sitemapUrls = [
        ...new Set(sitemapUrls.map(url => assertSafeExternalUrl(url, [allowedHost]))),
      ].slice(0, 1000);
      sitemapOk = sitemapUrls.length > 0;
    } catch {
      sitemapOk = false;
    }

    return {
      robotsOk,
      sitemapOk,
      sitemapUrlsCount: sitemapUrls.length,
      sitemapUrls,
      robotsRules,
      sitemapSourcesProcessed: sitemapSources.length,
    };
  }

  async function runAudit({ urls = [], maxPages = 20, onProgress = null }) {
    const cap = Math.min(Math.max(1, parseInt(maxPages, 10) || 20), 50);
    const seedUrls = (Array.isArray(urls) && urls.length > 0 ? urls : [storefrontUrl]).map(u =>
      assertSafeExternalUrl(u, [allowedHost]),
    );

    const visited = new Set();
    const queue = [...seedUrls];
    const pages = [];

    const infra = await validateRobotsAndSitemap(storefrontUrl);
    if (!urls.length && infra.sitemapUrls.length) {
      queue.splice(0, queue.length, ...infra.sitemapUrls.slice(0, cap));
    }

    while (queue.length > 0 && visited.size < cap) {
      const current = queue.shift();
      if (visited.has(current)) continue;
      visited.add(current);

      try {
        const safeUrl = assertSafeExternalUrl(current, [allowedHost]);
        if (!isRobotsAllowed(safeUrl, infra.robotsRules)) {
          pages.push({
            url: safeUrl,
            status: 0,
            responseTimeMs: 0,
            error: "Blocked by robots.txt.",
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
            robotsBlocked: true,
          });
          if (typeof onProgress === "function")
            onProgress({ visited: pages.length, limit: cap, currentUrl: safeUrl });
          continue;
        }
        const start = Date.now();
        const { response: res, finalUrl, redirects } = await fetchSafeUrl(safeUrl, allowedHost);
        const elapsed = Date.now() - start;

        const signals = extractPageSeoSignals(res.body, finalUrl, res.status, elapsed, res.headers);
        signals.requestedUrl = safeUrl;
        signals.redirects = redirects;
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
      if (typeof onProgress === "function") {
        onProgress({ visited: pages.length, limit: cap, currentUrl: current });
      }
    }

    // Detect issues
    const issues = [];
    const titleCounts = new Map();
    const descCounts = new Map();
    for (const p of pages) {
      if (p.title)
        titleCounts.set(p.title.toLowerCase(), (titleCounts.get(p.title.toLowerCase()) || 0) + 1);
      if (p.metaDescription) {
        descCounts.set(
          p.metaDescription.toLowerCase(),
          (descCounts.get(p.metaDescription.toLowerCase()) || 0) + 1,
        );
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
      if (!p.robotsBlocked && (p.status >= 400 || p.status === 0)) {
        pushIssue(
          p.url,
          "critical",
          "broken_page",
          `HTTP ${p.status} ${p.error || "Broken/unreachable page"}`,
        );
      }
      if (p.redirects?.length)
        pushIssue(
          p.requestedUrl || p.url,
          "info",
          "redirect",
          `Page redirected ${p.redirects.length} time(s); final URL: ${p.url}`,
        );
      if (p.robotsBlocked)
        pushIssue(
          p.url,
          "info",
          "robots_blocked",
          "Page was skipped because robots.txt disallows crawling it.",
        );
      if (p.url.startsWith("http://")) {
        pushIssue(p.url, "warning", "non_https", "Page uses HTTP instead of HTTPS.");
      }
      if (!p.title) {
        pushIssue(p.url, "critical", "missing_title", "Missing <title> tag.");
      } else if ((titleCounts.get(p.title.toLowerCase()) || 0) > 1) {
        pushIssue(p.url, "warning", "duplicate_title", `Duplicate title: "${p.title}"`);
      }
      if (p.title && (p.title.length < 15 || p.title.length > 60))
        pushIssue(
          p.url,
          "info",
          "title_length",
          `Title is ${p.title.length} characters; review for clarity and likely truncation (reference range 15–60).`,
        );
      if (!p.metaDescription) {
        pushIssue(p.url, "warning", "missing_meta", "Missing meta description.");
      } else if ((descCounts.get(p.metaDescription.toLowerCase()) || 0) > 1) {
        pushIssue(p.url, "warning", "duplicate_meta", "Duplicate meta description.");
      }
      if (p.metaDescription && (p.metaDescription.length < 70 || p.metaDescription.length > 160))
        pushIssue(
          p.url,
          "info",
          "meta_length",
          `Meta description is ${p.metaDescription.length} characters; review whether it communicates the page value clearly.`,
        );
      if (!p.canonical) pushIssue(p.url, "warning", "missing_canonical", "Missing canonical tag.");
      if (p.h1Count === 0) pushIssue(p.url, "warning", "missing_h1", "Missing H1 heading.");
      if (p.h1Count > 1)
        pushIssue(p.url, "info", "multiple_h1", `Multiple H1 tags (${p.h1Count}).`);
      if (p.missingAltCount > 0) {
        pushIssue(
          p.url,
          "warning",
          "missing_alt",
          `${p.missingAltCount} image(s) missing alt text.`,
        );
      }
      if (p.isNoindex) pushIssue(p.url, "critical", "noindex", "Page has noindex directive.");
      if (p.invalidJsonLdCount > 0) {
        pushIssue(
          p.url,
          "critical",
          "invalid_schema",
          `${p.invalidJsonLdCount} invalid JSON-LD block(s).`,
        );
      }
      if (!p.hasViewport)
        pushIssue(p.url, "info", "mobile_viewport", "Missing mobile viewport meta tag.");
      if (p.responseTimeMs > 2500) {
        pushIssue(
          p.url,
          "warning",
          "slow_response",
          `Slow full response time (${p.responseTimeMs}ms).`,
        );
      }
    }

    if (!infra.robotsOk)
      pushIssue(storefrontUrl, "warning", "robots_txt", "robots.txt missing or unreachable.");
    if (!infra.sitemapOk)
      pushIssue(storefrontUrl, "warning", "sitemap_xml", "sitemap.xml missing or invalid.");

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
    let item = null;
    await updateJsonSerialized(
      CRAWLER_FILE,
      report => {
        if (!report?.issues) return report;
        item = report.issues.find(issue => issue.id === issueId) || null;
        if (item) item.resolved = Boolean(resolved);
        return report;
      },
      null,
      1,
    );
    return item;
  }

  return { runAudit, getLatestReport, resolveIssue };
}
