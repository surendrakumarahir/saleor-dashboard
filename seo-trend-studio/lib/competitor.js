/**
 * Real-Time Competitor SERP & Price Benchmark (India gl=in)
 */

import { requestWithRetry } from "./httpClient.js";
import { readJsonFile, writeJsonSerialized } from "./storage.js";

const COMPETITORS_FILE = "competitors.json";

export function listCompetitorDomains() {
  return readJsonFile(COMPETITORS_FILE, {
    domains: ["amazon.in", "flipkart.com", "bookswagon.com"],
  });
}

export async function addCompetitorDomain(domain) {
  const clean = String(domain || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
  if (!clean || !clean.includes(".")) throw new Error("Enter a valid domain (e.g. bookswagon.com).");

  const store = listCompetitorDomains();
  if (!store.domains.includes(clean)) {
    store.domains.push(clean);
    await writeJsonSerialized(COMPETITORS_FILE, store, 1);
  }
  return store;
}

export async function removeCompetitorDomain(domain) {
  const store = listCompetitorDomains();
  store.domains = store.domains.filter(d => d !== domain);
  await writeJsonSerialized(COMPETITORS_FILE, store, 1);
  return store;
}

export function analyzeCompetitorGap({ query, competitors = [], ourTitle = "", ourDesc = "" }) {
  const tokens = new Set(
    competitors
      .flatMap(c => `${c.title} ${c.snippet}`.toLowerCase().split(/[^a-z0-9]+/))
      .filter(w => w.length >= 4 && !["book", "books", "india", "online", "price", "flipkart", "amazon"].includes(w)),
  );
  const ourText = `${ourTitle} ${ourDesc}`.toLowerCase();
  const missingTerms = [...tokens].filter(t => !ourText.includes(t)).slice(0, 10);

  return {
    query,
    missingTerms,
    avgCompetitorTitleLen:
      competitors.length > 0
        ? Math.round(competitors.reduce((a, c) => a + (c.title?.length || 0), 0) / competitors.length)
        : 0,
    ourTitleLen: ourTitle.length,
    note: "Derived strictly from live SERP snippets; no traffic or backlink estimates fabricated.",
  };
}

function extractInrPrices(text) {
  const matches = String(text || "").match(/₹\s*([0-9,]{2,6})/g) || [];
  return matches
    .map(m => parseInt(m.replace(/[^0-9]/g, ""), 10))
    .filter(n => n >= 30 && n <= 25000);
}

function decodeEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseDuckDuckGoSerpHtml(html) {
  const results = [];
  const blockRegex = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/gi;
  let match;
  while ((match = blockRegex.exec(html)) !== null && results.length < 8) {
    const rawHref = match[1] || "";
    const title = decodeEntities(match[2]);
    const snippet = decodeEntities(match[3] || "");
    if (!title) continue;

    let domain = "";
    try {
      const u = rawHref.includes("uddg=")
        ? new URL(decodeURIComponent(rawHref.split("uddg=")[1].split("&")[0]))
        : new URL(rawHref.startsWith("//") ? `https:${rawHref}` : rawHref);
      domain = u.hostname.replace(/^www\./, "");
    } catch {
      domain = "web";
    }

    const prices = extractInrPrices(`${title} ${snippet}`);
    results.push({
      title,
      domain,
      snippet,
      priceInr: prices[0] || null,
    });
  }
  return results;
}

export async function fetchCompetitorSerp(query) {
  const clean = String(query || "").trim();
  if (!clean) throw new Error("Query is required.");

  const serpApiKey = process.env.SERPAPI_KEY;
  if (serpApiKey) {
    try {
      const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(
        `${clean} book price india`,
      )}&gl=in&hl=en&num=6&api_key=${encodeURIComponent(serpApiKey)}`;
      const res = await requestWithRetry(url, { timeoutMs: 12000 }, 2);
      if (res.status === 200) {
        const data = JSON.parse(res.body);
        const organic = (data.organic_results || []).slice(0, 5).map(r => {
          const prices = extractInrPrices(`${r.title} ${r.snippet || ""}`);
          let domain = "";
          try {
            domain = new URL(r.link).hostname.replace(/^www\./, "");
          } catch {
            domain = "google";
          }
          return {
            title: r.title || "",
            domain,
            snippet: r.snippet || "",
            priceInr: prices[0] || null,
          };
        });
        if (organic.length > 0) {
          return summarizeBenchmark(clean, "serpapi-google-in", organic);
        }
      }
    } catch {
      // Fall through to DuckDuckGo HTML fallback
    }
  }

  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(
      `${clean} book price india amazon flipkart`,
    )}`;
    const res = await requestWithRetry(ddgUrl, { timeoutMs: 12000 }, 2);
    if (res.status === 200) {
      const parsed = parseDuckDuckGoSerpHtml(res.body).slice(0, 5);
      if (parsed.length > 0) {
        return summarizeBenchmark(clean, "duckduckgo-in", parsed);
      }
    }
  } catch {
    // Graceful empty fallback
  }

  return summarizeBenchmark(clean, "unavailable", []);
}

function summarizeBenchmark(query, source, items) {
  const prices = items.map(i => i.priceInr).filter(Boolean);
  const minPrice = prices.length ? Math.min(...prices) : null;
  const maxPrice = prices.length ? Math.max(...prices) : null;

  return {
    query,
    source,
    competitors: items,
    priceRangeInr: minPrice != null ? { min: minPrice, max: maxPrice } : null,
  };
}
