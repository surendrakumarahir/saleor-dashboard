/**
 * Keyword Rank Tracker & India Exam Trend Radar + Book Opportunity Finder
 */

import crypto from "crypto";
import { requestWithRetry } from "./httpClient.js";
import { readJsonFile, writeJsonSerialized } from "./storage.js";

const RANKINGS_FILE = "rankings.json";

export const INDIA_EXAM_HUBS = [
  { id: "jee", name: "JEE", queries: ["jee mains 2026 books", "jee advanced physics book", "cengage jee maths"] },
  { id: "neet", name: "NEET", queries: ["neet ug biology ncert", "38 years neet pyq", "neet chemistry books"] },
  { id: "cuet", name: "CUET", queries: ["cuet ug preparation books", "cuet domain subject books"] },
  { id: "upsc", name: "UPSC", queries: ["upsc prelims books list", "laxmikanth polity latest edition", "spectrum modern history"] },
  { id: "ssc", name: "SSC", queries: ["ssc cgl maths book", "kiran ssc reasoning", "lucent gk latest edition"] },
  { id: "rpsc-ras", name: "RPSC / RAS", queries: ["ras pre books rajasthan", "rpsc 2nd grade gk book", "lakshya rajasthan gk"] },
  { id: "reet", name: "REET", queries: ["reet level 1 2 books", "reet psychology book", "reet rajasthan gk"] },
  { id: "rajasthan-cet", name: "Rajasthan CET", queries: ["rajasthan cet 12th level book", "rajasthan cet graduation book"] },
  { id: "rajasthan-police", name: "Rajasthan Police", queries: ["rajasthan police constable book", "rajasthan gk constable"] },
  { id: "cbse", name: "CBSE", queries: ["cbse class 10 sample paper", "cbse class 12 physics question bank"] },
  { id: "rbse", name: "RBSE", queries: ["rbse class 12 books", "rbse rajasthan adhyayan book"] },
  { id: "ncert", name: "NCERT", queries: ["ncert class 6 to 12 set", "ncert exemplar class 12"] },
];

function loadRankings() {
  return readJsonFile(RANKINGS_FILE, { keywords: [] });
}

async function saveRankings(data) {
  await writeJsonSerialized(RANKINGS_FILE, data, 1);
}

export function listTrackedKeywords() {
  const store = loadRankings();
  const list = store.keywords || [];
  const top3 = list.filter(k => k.currentPosition && k.currentPosition <= 3).length;
  const top10 = list.filter(k => k.currentPosition && k.currentPosition <= 10).length;
  const top50 = list.filter(k => k.currentPosition && k.currentPosition <= 50).length;
  const drops = list.filter(k => typeof k.delta === "number" && k.delta < 0).length;

  return {
    keywords: list,
    summary: { total: list.length, top3, top10, top50, drops },
    serpProviderConfigured: Boolean(process.env.SERPAPI_KEY),
  };
}

export async function addTrackedKeyword({ keyword, targetUrl = "", examCategory = "" }) {
  const clean = String(keyword || "").trim();
  if (!clean) throw new Error("Keyword is required.");

  const store = loadRankings();
  const exists = store.keywords.find(k => k.keyword.toLowerCase() === clean.toLowerCase());
  if (exists) return exists;

  const entry = {
    id: `kw_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
    keyword: clean,
    targetUrl: targetUrl.trim(),
    examCategory: examCategory.trim(),
    currentPosition: null,
    previousPosition: null,
    delta: null,
    rankingUrl: null,
    lastCheckedAt: null,
    history: [],
  };

  store.keywords.unshift(entry);
  await saveRankings(store);
  return entry;
}

export async function removeTrackedKeyword(id) {
  const store = loadRankings();
  store.keywords = store.keywords.filter(k => k.id !== id);
  await saveRankings(store);
  return { ok: true };
}

export async function refreshKeywordRank(id, storefrontHost = "easytopick.in") {
  const serpKey = process.env.SERPAPI_KEY;
  if (!serpKey) {
    return {
      configured: false,
      error: "SERPAPI_KEY is not configured in .env. Add SERPAPI_KEY for real Google India rank tracking (we never simulate rank positions).",
    };
  }

  const store = loadRankings();
  const item = store.keywords.find(k => k.id === id);
  if (!item) throw new Error("Tracked keyword not found.");

  const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(
    item.keyword,
  )}&gl=in&hl=en&num=50&api_key=${encodeURIComponent(serpKey)}`;

  const res = await requestWithRetry(url, { timeoutMs: 15000 }, 2);
  if (res.status !== 200) throw new Error(`SerpApi returned HTTP ${res.status}`);

  const data = JSON.parse(res.body);
  const organic = data.organic_results || [];
  const cleanHost = storefrontHost.replace(/^www\./, "").toLowerCase();
  const found = organic.find(r => (r.link || "").toLowerCase().includes(cleanHost));

  const newPos = found ? found.position : null;
  const prevPos = item.currentPosition;
  const delta = prevPos != null && newPos != null ? prevPos - newPos : null;

  item.previousPosition = prevPos;
  item.currentPosition = newPos;
  item.delta = delta;
  item.rankingUrl = found ? found.link : null;
  item.lastCheckedAt = new Date().toISOString();
  item.history.push({
    date: item.lastCheckedAt.slice(0, 10),
    position: newPos,
    url: item.rankingUrl,
  });
  if (item.history.length > 60) item.history = item.history.slice(-60);

  await saveRankings(store);
  return { configured: true, item };
}

export function findBookOpportunities({ keyword, products = [], categories = [] }) {
  const clean = String(keyword || "").trim();
  const tokens = clean
    .toLowerCase()
    .split(/\s+/)
    .filter(w => w.length >= 3 && !["book", "books", "best", "for", "2026", "2027", "india"].includes(w));

  const matchingProducts = products
    .filter(p => {
      const hay = `${p.name || ""} ${p.category?.name || ""} ${p.seoTitle || ""}`.toLowerCase();
      return tokens.some(t => hay.includes(t));
    })
    .slice(0, 10)
    .map(p => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      hasSeoTitle: Boolean(p.seoTitle?.trim()),
      hasSeoDesc: Boolean(p.seoDescription?.trim()),
    }));

  const matchingCategories = categories
    .filter(c => tokens.some(t => (c.name || "").toLowerCase().includes(t)))
    .map(c => ({ id: c.id, name: c.name, slug: c.slug }));

  const actions = [];
  if (matchingProducts.length === 0) {
    actions.push(`Catalog Gap: No existing books matched "${clean}". Consider sourcing & adding genuine titles for this exam/topic.`);
  } else {
    const unoptimized = matchingProducts.filter(p => !p.hasSeoTitle || !p.hasSeoDesc);
    if (unoptimized.length > 0) {
      actions.push(`Optimize ${unoptimized.length} matching product(s) missing SEO title/meta.`);
    }
  }
  if (matchingCategories.length === 0) {
    actions.push(`Category Gap: Create or optimize a dedicated Exam Hub category page targeting "${clean}".`);
  }
  actions.push(`Write a supporting guide: "Best ${clean} (Latest Edition Guide)" linking to matching PDPs.`);

  return {
    keyword: clean,
    matchingProducts,
    matchingCategories,
    missingProductOpportunity: matchingProducts.length === 0,
    suggestedBlogTopics: [
      `Best ${clean} for 2026–2027 Preparation`,
      `${clean}: Syllabus Coverage, Editions & Buyer FAQ`,
    ],
    actions,
  };
}
