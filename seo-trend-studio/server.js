/**
 * SEO & Trend Studio — Backend Proxy & API Server for easytopick.in
 * Zero external dependencies (uses native Node.js http, https, fs, path, url).
 */

import fs from "fs";
import crypto from "crypto";
import http from "http";
import https from "https";
import path from "path";
import { fileURLToPath } from "url";
import { generateAgentDailyReport } from "./lib/agent.js";
import { getAnalyticsOverview } from "./lib/analytics.js";
import {
  getApprovalById,
  listApprovals,
  recordChange,
  updateApprovalStatus,
} from "./lib/approvals.js";
import { createAutomationService } from "./lib/automation.js";
import { createBulkBlogQueueService } from "./lib/bulkBlogQueue.js";
import { createBulkQueueService } from "./lib/bulkQueue.js";
import {
  addCompetitorDomain,
  analyzeCompetitorGap,
  fetchCompetitorSerp,
  listCompetitorDomains,
  removeCompetitorDomain,
} from "./lib/competitor.js";
import { createCrawlerService } from "./lib/crawler.js";
import {
  disconnectGoogleOAuth,
  exchangeOAuthCode,
  getGoogleOAuthStatus,
  getOAuthConsentUrl,
} from "./lib/googleAuth.js";
import { createGscService } from "./lib/gsc.js";
import { requestWithRetry } from "./lib/httpClient.js";
import { auditProductImages } from "./lib/imageSeo.js";
import { verifyBookByIsbn } from "./lib/isbn.js";
import {
  applyInternalLinksToHtml,
  buildTopicClusters,
  detectOrphanPages,
  scanBlogForInternalLinks,
  suggestRelatedForProduct,
} from "./lib/linker.js";
import {
  BLOG_RESPONSE_SCHEMA,
  PDP_RESPONSE_SCHEMA,
  buildStructuredPdpPrompt,
  validateGeneratedPdp,
} from "./lib/prompts.js";
import { analyzeContentQuality } from "./lib/quality.js";
import {
  INDIA_EXAM_HUBS,
  addTrackedKeyword,
  findBookOpportunities,
  listTrackedKeywords,
  refreshKeywordRank,
  removeTrackedKeyword,
} from "./lib/rankTracker.js";
import {
  assertSafeExternalUrl,
  checkRateLimit,
  getAllowedCorsOrigin,
  logEvent,
} from "./lib/security.js";
import { createDataBackup, listDataBackups, restoreDataBackup } from "./lib/storage.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(__dirname, "public");
const BLOG_COVERS_DIR = path.join(__dirname, "blog-covers");
const BLOG_DRAFTS_DIR = path.join(__dirname, "blog-drafts");

// ---------------------------------------------------------------------------
// Load .env from repo root (without overriding already-set env vars)
// ---------------------------------------------------------------------------
function loadRootEnv() {
  const envPath = path.join(ROOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadRootEnv();

const PORT = parseInt(process.env.SEO_STUDIO_PORT || "9010", 10);
const HOST = process.env.SEO_STUDIO_HOST || "127.0.0.1";
const SESSION_COOKIE = "seo_studio_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const AUTH_SESSIONS = new Map();
const SALEOR_API_URL = process.env.API_URL || "http://localhost:8000/graphql/";
const STOREFRONT_URL = (process.env.STOREFRONT_URL || "https://easytopick.in").replace(/\/+$/, "");
const STOREFRONT_CHANNEL = (process.env.STOREFRONT_CHANNEL || "india").replace(/^\/+|\/+$/g, "");
const STOREFRONT_CHANNEL_BASE = STOREFRONT_CHANNEL ? `${STOREFRONT_URL}/${STOREFRONT_CHANNEL}` : STOREFRONT_URL;
const gscService = createGscService({ rootDir: ROOT_DIR, storefrontUrl: STOREFRONT_URL });
const crawlerService = createCrawlerService({ storefrontUrl: STOREFRONT_URL });
const CRAWL_JOBS = new Map();

// ---------------------------------------------------------------------------
// HTTP Helpers
// ---------------------------------------------------------------------------
function sendJson(res, statusCode, payload, corsOrigin = `http://localhost:${PORT}`) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": corsOrigin,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Credentials": "true",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  });
  res.end(JSON.stringify(payload));
}

function getJwtExpiresAt(token) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part) return 0;
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    return Number(JSON.parse(Buffer.from(normalized, "base64").toString("utf8")).exp || 0) * 1000;
  } catch {
    return 0;
  }
}

function createAuthSession(token, user, refreshToken, req, res) {
  if (AUTH_SESSIONS.size > 1000) {
    for (const [key, session] of AUTH_SESSIONS)
      if (Date.now() > session.expiresAt) AUTH_SESSIONS.delete(key);
  }
  const id = crypto.randomBytes(32).toString("hex");
  AUTH_SESSIONS.set(id, {
    token,
    user,
    refreshToken: refreshToken || "",
    tokenExpiresAt: getJwtExpiresAt(token),
    expiresAt: Date.now() + SESSION_TTL_MS,
    refreshPromise: null,
  });
  const secure = Boolean(
    req.socket?.encrypted ||
      (process.env.SEO_STUDIO_TRUST_PROXY === "true" &&
        req.headers["x-forwarded-proto"] === "https"),
  );
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${id}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure ? "; Secure" : ""}`,
  );
}

async function getAuthenticatedToken(req) {
  const cookie = String(req.headers.cookie || "")
    .split(";")
    .map(value => value.trim())
    .find(value => value.startsWith(`${SESSION_COOKIE}=`));
  const sessionId = cookie?.slice(SESSION_COOKIE.length + 1);
  const session = sessionId ? AUTH_SESSIONS.get(sessionId) : null;
  if (session && Date.now() <= session.expiresAt) {
    if (session.tokenExpiresAt && Date.now() > session.tokenExpiresAt - 60000) {
      if (!session.refreshToken)
        throw new Error("Saleor session expired. Reconnect Saleor to continue.");
      if (!session.refreshPromise) {
        session.refreshPromise = (async () => {
          const data = await saleorGraphQL(
            `mutation SeoStudioRefreshToken($refreshToken: String!) {
              tokenRefresh(refreshToken: $refreshToken) { token errors { message code } }
            }`,
            { refreshToken: session.refreshToken },
          );
          const refresh = data?.tokenRefresh;
          if (refresh?.errors?.length || !refresh?.token)
            throw new Error(
              refresh?.errors?.map(error => error.message).join("; ") ||
                "Saleor token refresh failed.",
            );
          session.token = refresh.token;
          session.tokenExpiresAt = getJwtExpiresAt(refresh.token);
        })().finally(() => {
          session.refreshPromise = null;
        });
      }
      try {
        await session.refreshPromise;
      } catch {
        throw new Error("Saleor session expired. Reconnect Saleor to continue.");
      }
    }
    return `Bearer ${session.token}`;
  }
  if (sessionId) AUTH_SESSIONS.delete(sessionId);
  return req.headers.authorization || "";
}

function clearAuthSession(req, res) {
  const cookie = String(req.headers.cookie || "")
    .split(";")
    .map(value => value.trim())
    .find(value => value.startsWith(`${SESSION_COOKIE}=`));
  const sessionId = cookie?.slice(SESSION_COOKIE.length + 1);
  if (sessionId) AUTH_SESSIONS.delete(sessionId);
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0`,
  );
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => {
      data += chunk;
      if (data.length > 10 * 1024 * 1024) {
        reject(new Error("Request body too large (max 10MB)"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!data.trim()) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function httpRequest(targetUrl, options = {}) {
  return requestWithRetry(targetUrl, options, 3);
}

async function saleorGraphQL(query, variables = {}, token = "") {
  const headers = {
    "Content-Type": "application/json",
  };
  if (token) {
    headers.Authorization = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
  }

  const res = await httpRequest(SALEOR_API_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, variables }),
    timeoutMs: 20000,
  });

  let parsed;
  try {
    parsed = JSON.parse(res.body);
  } catch {
    throw new Error(`Saleor returned non-JSON (${res.status}): ${res.body.slice(0, 200)}`);
  }

  if (parsed.errors && parsed.errors.length > 0) {
    throw new Error(parsed.errors.map(e => e.message).join("; "));
  }

  return parsed.data;
}

async function fetchProductSnapshot(productId, token) {
  const data = await saleorGraphQL(
    `query SeoStudioProductSnapshot($id: ID!) {
      products(first: 1, filter: { ids: [$id] }) {
        edges { node { id name slug seoTitle seoDescription description metadata { key value } } }
      }
    }`,
    { id: productId },
    token,
  );
  const product = data?.products?.edges?.[0]?.node;
  if (!product) return null;
  const meta = Object.fromEntries((product.metadata || []).map(item => [item.key, item.value]));
  return {
    product,
    metadata: {
      seoTitle: product.seoTitle || "",
      seoDescription: product.seoDescription || "",
      description: product.description || "",
      seo_keywords: meta.seo_keywords ?? "[]",
      exam_tags: meta.exam_tags ?? "[]",
      faqs: meta.faqs ?? "[]",
    },
  };
}

function uploadBlogMediaToSaleor({
  fileBuffer,
  filename = "blog-cover.png",
  mimeType = "image/png",
  folder = "blogs",
  token = "",
}) {
  return new Promise((resolve, reject) => {
    const ext =
      (String(filename).split(".").pop() || "png").replace(/[^a-z0-9]/gi, "").slice(0, 5) || "png";
    const safeFilename = `blog-${Date.now().toString().slice(-6)}.${ext}`;
    const parsedUrl = new URL(SALEOR_API_URL);
    const isHttps = parsedUrl.protocol === "https:";
    const client = isHttps ? https : http;
    const boundary = `----SeoStudioBoundary${Date.now()}`;

    const operations = JSON.stringify({
      query: `mutation UploadBlogMedia($file: Upload!, $folder: String) {
        uploadBlogMedia(file: $file, folder: $folder) {
          fileUrl
          storageKey
          errors { code message field }
        }
      }`,
      variables: { file: null, folder },
    });
    const map = JSON.stringify({ 0: ["variables.file"] });

    const part1 = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="operations"\r\n\r\n${operations}\r\n` +
        `--${boundary}\r\nContent-Disposition: form-data; name="map"\r\n\r\n${map}\r\n` +
        `--${boundary}\r\nContent-Disposition: form-data; name="0"; filename="${safeFilename}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
      "utf8",
    );
    const partEnd = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
    const bodyBuffer = Buffer.concat([part1, fileBuffer, partEnd]);

    const headers = {
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
      "Content-Length": bodyBuffer.length,
    };
    if (token) {
      headers.Authorization = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
    }

    const req = client.request(
      {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (isHttps ? 443 : 80),
        path: parsedUrl.pathname + parsedUrl.search,
        method: "POST",
        headers,
        timeout: 60000,
      },
      res => {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", chunk => {
          raw += chunk;
        });
        res.on("end", () => {
          try {
            const json = JSON.parse(raw);
            if (json.errors?.length) {
              return reject(new Error(json.errors.map(e => e.message).join("; ")));
            }
            const up = json.data?.uploadBlogMedia;
            if (up?.errors?.length) {
              return reject(new Error(up.errors.map(e => e.message).join("; ")));
            }
            if (!up?.fileUrl) {
              return reject(new Error(`Upload failed (${res.statusCode}): no fileUrl returned`));
            }
            resolve({ fileUrl: up.fileUrl, storageKey: up.storageKey });
          } catch {
            reject(new Error(`Invalid upload response (${res.statusCode}): ${raw.slice(0, 200)}`));
          }
        });
      },
    );

    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Upload to Saleor timed out"));
    });
    req.write(bodyBuffer);
    req.end();
  });
}

function buildBrandedSvgCover({ title, keyword }) {
  const esc = s =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const words = String(title || "EasyToPick Book Guide")
    .trim()
    .split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > 34) {
      if (cur) lines.push(cur);
      cur = w;
    } else {
      cur = (cur + " " + w).trim();
    }
    if (lines.length >= 3) break;
  }
  if (cur && lines.length < 3) lines.push(cur);

  const titleSvg = lines
    .map(
      (line, i) =>
        `<text x="72" y="${230 + i * 58}" font-family="Segoe UI, Arial, sans-serif" font-size="44" font-weight="700" fill="#ffffff">${esc(
          line,
        )}</text>`,
    )
    .join("\n  ");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1e1b4b"/>
      <stop offset="55%" stop-color="#312e81"/>
      <stop offset="100%" stop-color="#4f46e5"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <circle cx="1060" cy="120" r="180" fill="#818cf8" opacity="0.18"/>
  <circle cx="980" cy="520" r="220" fill="#38bdf8" opacity="0.12"/>
  <rect x="72" y="72" width="230" height="44" rx="22" fill="#4f46e5" stroke="#a5b4fc" stroke-width="1.5"/>
  <text x="187" y="100" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="20" font-weight="700" fill="#ffffff">EASYTOPICK.IN</text>
  ${titleSvg}
  <rect x="72" y="455" width="520" height="46" rx="8" fill="rgba(255,255,255,0.12)"/>
  <text x="92" y="485" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="600" fill="#e0e7ff">Guide: ${esc(
    (keyword || "Latest Indian Edition").slice(0, 42),
  )}</text>
  <text x="72" y="560" font-family="Segoe UI, Arial, sans-serif" font-size="20" fill="#c7d2fe">Genuine Books • Pan-India Delivery • COD Available</text>
</svg>`;

  return {
    buffer: Buffer.from(svg, "utf8"),
    mimeType: "image/svg+xml",
    filename: `${slugify(title || "blog-cover")}.svg`,
    model: "branded-svg-cover (Gemini image free-tier quota 0)",
  };
}

function listLocalBlogDrafts() {
  if (!fs.existsSync(BLOG_DRAFTS_DIR)) return [];
  return fs
    .readdirSync(BLOG_DRAFTS_DIR)
    .filter(f => f.endsWith(".json"))
    .map(filename => {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(BLOG_DRAFTS_DIR, filename), "utf8"));
        return { filename, ...parsed };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function listLocalCoverFiles() {
  if (!fs.existsSync(BLOG_COVERS_DIR)) return [];
  return fs
    .readdirSync(BLOG_COVERS_DIR)
    .filter(f => /\.(png|jpe?g|webp)$/i.test(f))
    .map(name => {
      const st = fs.statSync(path.join(BLOG_COVERS_DIR, name));
      return {
        filename: name,
        sizeKb: Math.round(st.size / 1024),
        previewUrl: `/api/blogs/local-cover-file?name=${encodeURIComponent(name)}`,
      };
    });
}

async function uploadLocalCoverFile(filename, token) {
  const safeName = path.basename(String(filename || ""));
  const fullPath = path.join(BLOG_COVERS_DIR, safeName);
  if (!safeName || !fullPath.startsWith(BLOG_COVERS_DIR) || !fs.existsSync(fullPath)) {
    throw new Error(`Local cover file not found: ${safeName}`);
  }
  const ext = path.extname(safeName).toLowerCase();
  const mimeType = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  const fileBuffer = fs.readFileSync(fullPath);
  return uploadBlogMediaToSaleor({
    fileBuffer,
    filename: safeName,
    mimeType,
    folder: "blogs",
    token,
  });
}

async function publishBlogPostToSaleor({
  title,
  slug,
  excerpt,
  contentHtml,
  seoTitle,
  seoDescription,
  authorId,
  primaryCategoryId,
  featuredImage,
  featuredImageAlt,
  recommendedBooks,
  faqs,
  publishNow,
  scheduledAt,
  token,
}) {
  let resolvedAuthorId = authorId;
  let resolvedCategoryId = primaryCategoryId;
  if (!resolvedAuthorId || !resolvedCategoryId) {
    try {
      const metaDefaults = await saleorGraphQL(
        `query BlogDefaults {
          blogAuthors(first: 20) { edges { node { id displayName } } }
          blogCategories(first: 5) { edges { node { id } } }
        }`,
        {},
        token,
      );
      if (!resolvedAuthorId) {
        const authors = (metaDefaults?.blogAuthors?.edges || []).map(e => e.node);
        const editorial = authors.find(a => /easytopick\s+editorial/i.test(a.displayName || ""));
        resolvedAuthorId = editorial?.id || authors[0]?.id;
      }
      if (!resolvedCategoryId)
        resolvedCategoryId = metaDefaults?.blogCategories?.edges?.[0]?.node?.id;
    } catch {
      // ignore
    }
  }

  const wordCount = contentHtml
    .replace(/<[^>]+>/g, " ")
    .trim()
    .split(/\s+/).length;
  const readingTimeMinutes = Math.max(1, Math.round(wordCount / 200));

  const cleanBooks = Array.isArray(recommendedBooks)
    ? recommendedBooks.map(b => ({
        title: String(b.title || ""),
        subtitle: b.subtitle ? String(b.subtitle) : undefined,
        price: b.price != null && b.price !== "" ? String(b.price) : undefined,
        href: String(b.href || "/"),
        image: b.image ? String(b.image) : undefined,
      }))
    : [];

  const safeFeaturedUrl =
    featuredImage && /^https?:\/\//i.test(featuredImage.trim()) ? featuredImage.trim() : "";

  const input = {
    title: title.trim().slice(0, 200),
    slug: slugify(slug || title) || `blog-${Date.now()}`,
    excerpt: (excerpt || "").trim().slice(0, 300),
    content: contentHtml,
    contentHtml,
    status: publishNow ? "PUBLISHED" : "DRAFT",
    readingTimeMinutes,
    seoTitle: (seoTitle || "").trim().slice(0, 120) || undefined,
    seoDescription: (seoDescription || "").trim().slice(0, 250) || undefined,
    ogTitle: (seoTitle || title).trim().slice(0, 120),
    ogDescription: (seoDescription || excerpt || "").trim().slice(0, 250),
    ...(safeFeaturedUrl ? { featuredImage: safeFeaturedUrl, ogImage: safeFeaturedUrl } : {}),
    ...(featuredImageAlt ? { featuredImageAlt: featuredImageAlt.trim().slice(0, 200) } : {}),
    robotsIndex: true,
    robotsFollow: true,
    ...(resolvedAuthorId ? { authorId: resolvedAuthorId } : {}),
    ...(resolvedCategoryId ? { primaryCategoryId: resolvedCategoryId } : {}),
    ...(cleanBooks.length > 0 ? { recommendedBooks: cleanBooks } : {}),
    ...(Array.isArray(faqs) && faqs.length > 0
      ? {
          faqs: faqs.map((f, idx) => ({
            id: f.id || `faq-${Date.now()}-${idx}`,
            question: String(f.question || "").trim(),
            answer: String(f.answer || "").trim(),
            sortOrder: idx,
          })),
        }
      : {}),
  };

  const CREATE_BLOG_MUTATION = `mutation SeoStudioCreateBlog($input: BlogPostCreateInput!) {
    blogPostCreate(input: $input) {
      post { id title slug status }
      errors { field message code }
    }
  }`;

  let createData;
  let usedMinimalFallback = false;
  try {
    createData = await saleorGraphQL(CREATE_BLOG_MUTATION, { input }, token);
  } catch (firstErr) {
    usedMinimalFallback = true;
    logEvent("warn", "blogPostCreate failed, retrying minimal DRAFT", { error: firstErr.message });
    const minimalInput = {
      title: input.title,
      slug: input.slug,
      excerpt: input.excerpt || input.title,
      content: input.content,
      contentHtml: input.contentHtml,
      status: "DRAFT",
      ...(input.authorId ? { authorId: input.authorId } : {}),
      ...(input.primaryCategoryId ? { primaryCategoryId: input.primaryCategoryId } : {}),
    };
    createData = await saleorGraphQL(CREATE_BLOG_MUTATION, { input: minimalInput }, token);
  }

  if (createData.blogPostCreate.errors?.length) {
    throw new Error(
      createData.blogPostCreate.errors.map(e => `${e.field}: ${e.message}`).join("; "),
    );
  }

  let post = createData.blogPostCreate.post;

  if (usedMinimalFallback && post?.id) {
    try {
      await saleorGraphQL(
        `mutation SeoStudioUpdateBlog($id: ID!, $input: BlogPostUpdateInput!) {
          blogPostUpdate(id: $id, input: $input) {
            post { id featuredImage }
            errors { field message }
          }
        }`,
        {
          id: post.id,
          input: {
            seoTitle: input.seoTitle,
            seoDescription: input.seoDescription,
            ogTitle: input.ogTitle,
            ogDescription: input.ogDescription,
            ...(input.featuredImage
              ? { featuredImage: input.featuredImage, ogImage: input.ogImage }
              : {}),
            ...(input.featuredImageAlt ? { featuredImageAlt: input.featuredImageAlt } : {}),
          },
        },
        token,
      );
    } catch (updErr) {
      logEvent("warn", "Post-create blogPostUpdate warning", { error: updErr.message });
    }
  }

  if (scheduledAt && post?.id) {
    try {
      const schedData = await saleorGraphQL(
        `mutation SeoStudioScheduleBlog($id: ID!, $scheduledAt: String!) {
          blogPostSchedule(id: $id, scheduledAt: $scheduledAt) {
            post { id status scheduledAt }
            errors { field message }
          }
        }`,
        { id: post.id, scheduledAt },
        token,
      );
      if (schedData.blogPostSchedule?.post) {
        post = { ...post, ...schedData.blogPostSchedule.post };
      }
    } catch (err) {
      logEvent("warn", "blogPostSchedule warning", { error: err.message });
    }
  } else if (publishNow && post?.id && post.status !== "PUBLISHED") {
    try {
      const pubData = await saleorGraphQL(
        `mutation SeoStudioPublishBlog($id: ID!) {
          blogPostPublish(id: $id) {
            post { id status publishedAt }
            errors { field message code }
          }
        }`,
        { id: post.id },
        token,
      );
      if (pubData.blogPostPublish?.post) {
        post = { ...post, ...pubData.blogPostPublish.post };
      }
    } catch (err) {
      logEvent("warn", "blogPostPublish warning", { error: err.message });
    }
  }

  return {
    success: true,
    post,
    previewUrl: `${STOREFRONT_CHANNEL_BASE}/blogs/${post.slug}`,
  };
}

async function generateAiBlogCover({ title, keyword }) {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return buildBrandedSvgCover({ title, keyword });
  }

  const promptText = `Create a clean, modern, high-CTR featured blog cover illustration (16:9) for an Indian online bookstore (EasyToPick.in). Topic: "${title}". Focus: "${keyword || title}". Include Indian student study desk / books aesthetic, warm lighting, NO garbled text.`;

  const imageModels = [
    "gemini-3.1-flash-lite-image",
    "gemini-3.1-flash-image",
    "gemini-2.5-flash-image",
  ];

  for (const model of imageModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        geminiKey,
      )}`;
      const res = await httpRequest(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: { responseModalities: ["IMAGE"] },
        }),
        timeoutMs: 25000,
      });
      const data = JSON.parse(res.body);
      if (res.status === 200) {
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const imgPart = parts.find(p => p.inlineData?.data);
        if (imgPart) {
          const mimeType = imgPart.inlineData.mimeType || "image/png";
          const ext = mimeType.includes("jpeg") ? "jpg" : "png";
          return {
            buffer: Buffer.from(imgPart.inlineData.data, "base64"),
            mimeType,
            filename: `${slugify(title || "blog-cover")}.${ext}`,
            model,
          };
        }
      }
    } catch {
      // Fall through to next model or branded cover
    }
  }

  // Free AI Image Fallback: Pollinations.ai (no API key required, real 1200x630 JPEG)
  try {
    const isExamTopic = /neet|jee|cuet|upsc|ssc|rpsc|ras|reet|cet|cbse|rbse|ncert|exam|nta/i.test(
      `${title} ${keyword || ""}`,
    );
    const scene = isExamTopic
      ? "modern editorial illustration of Indian university & competitive exam preparation, neat books, laptop, warm amber and deep indigo accents, clean minimal flat vector style"
      : "editorial lifestyle photography of hardcover and paperback books on a warm wooden study desk, soft daylight, modern Indian bookstore aesthetic, indigo and warm tones";
    const cleanPrompt = `${scene}, inspired by ${title}, ${keyword || ""}, crisp 16:9 blog hero banner, high contrast, ultra clean composition, no text, no watermark`;
    const pollUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
      cleanPrompt,
    )}?width=1200&height=630&nologo=true&seed=${Date.now() % 100000}`;
    const pollRes = await fetch(pollUrl, { signal: AbortSignal.timeout(35000) });
    if (pollRes.ok) {
      const contentType = pollRes.headers.get("content-type") || "image/jpeg";
      if (contentType.startsWith("image/")) {
        const arrBuf = await pollRes.arrayBuffer();
        if (arrBuf.byteLength > 2000) {
          const ext = contentType.includes("png") ? "png" : "jpg";
          return {
            buffer: Buffer.from(arrBuf),
            mimeType: contentType.split(";")[0],
            filename: `${slugify(title || "blog-cover")}.${ext}`,
            model: "pollinations-ai (free)",
          };
        }
      }
    }
  } catch {
    // Fall through to branded SVG cover
  }

  // Final fallback: branded 1200x630 SVG cover
  return buildBrandedSvgCover({ title, keyword });
}

// ---------------------------------------------------------------------------
// Text & Truncation Helpers (Word-safe, no mid-word chopping)
// ---------------------------------------------------------------------------
function smartTruncate(str, maxLen) {
  const clean = String(str || "")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(" ");
  return (lastSpace > Math.floor(maxLen * 0.6) ? sliced.slice(0, lastSpace) : sliced).trim();
}

function escapeHtmlText(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

// ---------------------------------------------------------------------------
// Free Google Books API (No API key required) & Google Trends India RSS
// ---------------------------------------------------------------------------
async function fetchGoogleBookInfo(query) {
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(
    query,
  )}&maxResults=5&langRestrict=en`;
  const res = await httpRequest(url, { timeoutMs: 10000 });
  if (res.status !== 200) return [];
  const data = JSON.parse(res.body);
  return (data.items || []).map(item => {
    const info = item.volumeInfo || {};
    const isbn13 =
      (info.industryIdentifiers || []).find(i => i.type === "ISBN_13")?.identifier || "";
    const isbn10 =
      (info.industryIdentifiers || []).find(i => i.type === "ISBN_10")?.identifier || "";
    return {
      title: info.title || "",
      authors: (info.authors || []).join(", "),
      publisher: info.publisher || "",
      publishedDate: info.publishedDate || "",
      pageCount: info.pageCount || null,
      categories: (info.categories || []).join(", "),
      isbn: isbn13 || isbn10,
      description: info.description || "",
      thumbnail: info.imageLinks?.thumbnail || "",
    };
  });
}

async function fetchIndiaDailyTrendsRss() {
  const url = "https://trends.google.com/trending/rss?geo=IN";
  const res = await httpRequest(url, { timeoutMs: 10000 });
  if (res.status !== 200) return [];

  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/g;
  let match;
  while ((match = itemRegex.exec(res.body)) !== null && items.length < 15) {
    const block = match[1];
    const titleMatch = block.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>|<title>(.*?)<\/title>/);
    const trafficMatch = block.match(/<ht:approx_traffic>(.*?)<\/ht:approx_traffic>/);
    const title = (titleMatch?.[1] || titleMatch?.[2] || "").trim();
    if (title) {
      items.push({
        query: title,
        traffic: trafficMatch?.[1]?.trim() || "Trending",
      });
    }
  }
  return items;
}

// ---------------------------------------------------------------------------
// EditorJS Conversion Helpers for Saleor Product Description
// ---------------------------------------------------------------------------
function toEditorJsDescription(text) {
  const paragraphs = String(text || "")
    .split(/\n{2,}/)
    .map(p => p.trim())
    .filter(Boolean);

  const blocks = paragraphs.map(p => {
    if (p.startsWith("- ") || p.startsWith("* ")) {
      const items = p
        .split(/\n/)
        .map(line => line.replace(/^[-*]\s+/, "").trim())
        .filter(Boolean);
      return {
        type: "list",
        data: { style: "unordered", items },
      };
    }
    return {
      type: "paragraph",
      data: { text: p.replace(/\n/g, "<br>") },
    };
  });

  return JSON.stringify({
    time: Date.now(),
    blocks,
    version: "2.24.3",
  });
}

// ---------------------------------------------------------------------------
// Google Autocomplete (India gl=in)
// ---------------------------------------------------------------------------
async function fetchGoogleAutocomplete(query) {
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&hl=en&gl=in&q=${encodeURIComponent(
    query,
  )}`;
  const res = await httpRequest(url, { timeoutMs: 8000 });
  if (res.status !== 200) return [];
  try {
    const data = JSON.parse(res.body);
    return Array.isArray(data[1]) ? data[1] : [];
  } catch {
    return [];
  }
}

async function getExpandedAutocomplete(baseQuery) {
  const clean = baseQuery.trim();
  const variants = [
    { suffix: "", category: "general" },
    { suffix: " price", category: "buyer" },
    { suffix: " latest edition", category: "edition" },
    { suffix: " hindi medium", category: "hindi" },
    { suffix: " vs", category: "comparison" },
    { suffix: "best book for ", prefix: true, category: "exam" },
  ];

  const seen = new Set();
  const results = [];

  await Promise.all(
    variants.map(async v => {
      const q = v.prefix ? `${v.suffix}${clean}` : `${clean}${v.suffix}`;
      try {
        const list = await fetchGoogleAutocomplete(q);
        for (const item of list) {
          const normalized = String(item).trim().toLowerCase();
          if (!normalized || seen.has(normalized)) continue;
          seen.add(normalized);
          results.push({
            keyword: item,
            category: v.category,
            sourceQuery: q,
          });
        }
      } catch {
        // Ignore individual suggestion timeout
      }
    }),
  );

  return results;
}

// ---------------------------------------------------------------------------
// Google Trends (SerpApi if configured, otherwise graceful fallback)
// ---------------------------------------------------------------------------
async function getGoogleTrendsData(query) {
  const trendsExploreUrl = `https://trends.google.com/trends/explore?geo=IN&q=${encodeURIComponent(
    query,
  )}`;

  const serpApiKey = process.env.SERPAPI_KEY;
  if (!serpApiKey) {
    return {
      source: "fallback",
      geo: "IN",
      trendsExploreUrl,
      message:
        "SERPAPI_KEY not set in .env — showing live Google Autocomplete (gl=in) + Google Trends deep-link fallback.",
      risingQueries: [],
      topQueries: [],
    };
  }

  try {
    const url = `https://serpapi.com/search.json?engine=google_trends&q=${encodeURIComponent(
      query,
    )}&geo=IN&data_type=RELATED_QUERIES&api_key=${encodeURIComponent(serpApiKey)}`;

    const res = await httpRequest(url, { timeoutMs: 15000 });
    const data = JSON.parse(res.body);

    const related = data.related_queries || {};
    const rising = (related.rising || []).map(item => ({
      query: item.query,
      value: item.value || item.extracted_value || "Rising",
    }));
    const top = (related.top || []).map(item => ({
      query: item.query,
      value: item.value || item.extracted_value || 100,
    }));

    return {
      source: "serpapi",
      geo: "IN",
      trendsExploreUrl,
      risingQueries: rising,
      topQueries: top,
    };
  } catch (err) {
    return {
      source: "fallback",
      geo: "IN",
      trendsExploreUrl,
      message: `SerpApi error (${err.message}) — using fallback.`,
      risingQueries: [],
      topQueries: [],
    };
  }
}

// ---------------------------------------------------------------------------
// AI Generator (Gemini -> OpenAI -> Smart Local Template Fallback)
// ---------------------------------------------------------------------------
function buildSeoPrompt({ bookTitle, author, edition, category, price, keywords }) {
  return `You are an expert Indian Bookstore SEO Strategist for easytopick.in (online bookstore in India).
Generate high-converting, India-focused SEO content and blog outlines for this book/product.

Book / Keyword: ${bookTitle}
Author: ${author || "N/A"}
Edition: ${edition || "Latest Edition"}
Category: ${category || "Books"}
Price (INR): ${price || "N/A"}
Selected Trending Keywords (India): ${keywords.join(", ") || bookTitle}

Return ONLY valid JSON with this exact structure:
{
  "seoTitle": "50-60 chars title including primary keyword & Buy Online India / EasyToPick",
  "seoDescription": "140-160 chars meta description with price/edition/fast India delivery CTA",
  "examTags": ["tag1", "tag2", "tag3", "tag4", "tag5"],
  "highlights": "3 short paragraphs or bullet lines describing who should read it, key benefits, and why buy from EasyToPick.in",
  "faqs": [
    { "question": "People-also-ask style question 1?", "answer": "Concise, accurate 2-3 sentence answer." },
    { "question": "Question 2?", "answer": "Answer 2." },
    { "question": "Question 3?", "answer": "Answer 3." },
    { "question": "Question 4?", "answer": "Answer 4." }
  ],
  "blogs": [
    {
      "title": "High-CTR blog title for Indian readers",
      "targetKeyword": "primary blog keyword",
      "outline": ["H2: Introduction", "H2: Key Features / Syllabus Coverage", "H2: Comparison & Alternatives", "H2: Where to Buy Online in India"],
      "internalLinks": ["/products/slug", "/categories/books"]
    }
  ]
}
Include 3 to 4 FAQs and 3 blog ideas.`;
}

function buildFallbackGeneration({ bookTitle, author, edition, category, price, keywords, slug }) {
  const cleanTitle = bookTitle.trim();
  const topKeywords =
    keywords.length > 0 ? keywords : [`${cleanTitle} book`, `${cleanTitle} price in India`];
  const priceText = price ? `at ₹${price}` : "at Best Price";
  const editionText = edition || "Latest Edition";

  // Avoid duplicating author/publisher if already present in bookTitle (e.g. "38 Years NEET Physics - PW")
  const cleanAuthor = (author || "").trim();
  const titleLower = cleanTitle.toLowerCase();
  const authorAlreadyInTitle =
    !cleanAuthor ||
    cleanAuthor
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(w => w.length >= 2)
      .some(w => titleLower.includes(w));

  const baseName = authorAlreadyInTitle ? cleanTitle : `${cleanTitle} by ${cleanAuthor}`;

  // Build word-safe SEO title within 60 chars without chopping words
  const titleCandidates = [
    `${baseName} (${editionText}) | Buy Online - EasyToPick`,
    `${baseName} | Buy Online - EasyToPick`,
    `${baseName} | EasyToPick.in`,
    `${cleanTitle} | EasyToPick.in`,
  ];
  const seoTitle =
    titleCandidates.find(c => c.length <= 60) || smartTruncate(`${cleanTitle} - EasyToPick`, 60);

  const descCandidates = [
    `Buy ${baseName} (${editionText}) online in India ${priceText}. 100% original book, fast shipping & COD available on EasyToPick.in.`,
    `Order ${baseName} online in India ${priceText}. Genuine copy, fast pan-India delivery & COD on EasyToPick.in.`,
    `Buy ${cleanTitle} online in India ${priceText}. Fast delivery & COD on EasyToPick.in.`,
  ];
  const seoDescription =
    descCandidates.find(c => c.length <= 160) || smartTruncate(descCandidates[2], 160);

  const examTags = Array.from(
    new Set([
      category || "Books",
      editionText,
      "Original Paperback",
      "India Edition",
      ...topKeywords.slice(0, 4),
    ]),
  ).slice(0, 8);

  const highlights = [
    `${baseName} (${editionText}) is one of the most searched ${category || "study & reading"} books in India. Available on EasyToPick.in with verified quality and fast doorstep delivery across India.`,
    `- Ideal for students, aspirants, and readers looking for ${topKeywords[0] || cleanTitle}`,
    `- Authentic ${editionText} print with clear typography and updated content`,
    `- Safe packaging, pan-India delivery, and easy ordering on easytopick.in`,
  ].join("\n\n");

  const faqs = [
    {
      question: `Is ${cleanTitle} (${editionText}) available for delivery across India on EasyToPick?`,
      answer: `Yes, EasyToPick.in ships ${cleanTitle} across India including metro cities and tier-2/3 towns with secure packaging.`,
    },
    {
      question: `What is the price of ${cleanTitle} in India?`,
      answer: `You can check the latest discounted price ${price ? `(currently ₹${price}) ` : ""}and stock availability directly on the ${cleanTitle} product page on EasyToPick.in.`,
    },
    {
      question: `Who should buy ${baseName}?`,
      answer: `This book is recommended for readers and exam aspirants searching for ${topKeywords.slice(0, 2).join(" and ")}.`,
    },
    {
      question: `Is this an original ${editionText} copy?`,
      answer: `Yes, EasyToPick.in sources books directly from trusted publishers and distributors so you receive genuine editions.`,
    },
  ];

  const productLink = slug ? `/products/${slug}` : `/search?q=${encodeURIComponent(cleanTitle)}`;
  const blogs = [
    {
      title: `${cleanTitle} Book Review & Complete Guide for Indian Readers (2026)`,
      targetKeyword: `${cleanTitle} review`,
      outline: [
        `H2: Why ${cleanTitle} Is Trending in India`,
        `H2: Key Takeaways & Chapter Overview`,
        `H2: Paperback vs Other Editions — Which Should You Buy?`,
        `H2: Where to Buy ${cleanTitle} Online at Best Price`,
      ],
      internalLinks: [productLink, "/blogs", "/categories/books"],
    },
    {
      title: `Top 7 Books Like ${cleanTitle} You Should Read Next`,
      targetKeyword: `books like ${cleanTitle}`,
      outline: [
        `H2: Quick Comparison Table`,
        `H2: Best Picks for Beginners & Exam Aspirants`,
        `H2: Hindi vs English Medium Options`,
        `H2: Order Genuine Copies Online on EasyToPick`,
      ],
      internalLinks: [productLink, "/collections/bestsellers"],
    },
    {
      title: `${cleanTitle} (${editionText}): Price, Syllabus Coverage & Buyer FAQ`,
      targetKeyword: topKeywords[0] || `${cleanTitle} price`,
      outline: [
        `H2: What's New in the ${editionText}`,
        `H2: Who Should Buy This Book?`,
        `H2: Frequently Asked Questions`,
      ],
      internalLinks: [productLink],
    },
  ];

  return {
    source: "template-fallback",
    seoTitle,
    seoDescription,
    examTags,
    highlights,
    faqs,
    blogs,
  };
}

async function callGeminiJson(prompt, responseSchema = null) {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) return null;

  const preferred = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const models = Array.from(new Set([preferred, "gemini-3.5-flash-lite", "gemini-2.5-flash"]));
  let lastError = "Unknown Gemini error";

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model,
      )}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const generationConfig = {
        responseMimeType: "application/json",
        ...(responseSchema ? { responseSchema } : {}),
      };
      const res = await httpRequest(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig,
        }),
        timeoutMs: 30000,
      });

      const parsed = JSON.parse(res.body);
      if (res.status !== 200 || parsed.error) {
        lastError = parsed?.error?.message || `HTTP ${res.status}`;
        continue;
      }

      const rawText = parsed?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return { model, data: JSON.parse(jsonMatch[0]) };
      }
      lastError = "Gemini returned non-JSON output";
    } catch (err) {
      lastError = err.message;
    }
  }

  throw new Error(lastError);
}

async function generateAiKeywordClusters({ bookTitle, category, existingSuggestions = [] }) {
  const prompt = `You are an Indian Bookstore SEO & Search Intent Expert for easytopick.in.
Analyze this book/topic and suggest high-converting Indian search keywords (geo=IN).

Book / Topic: ${bookTitle}
Category: ${category || "Books"}
Sample Google Autocomplete Queries: ${existingSuggestions.slice(0, 12).join(", ") || "N/A"}

Return ONLY valid JSON:
{
  "buyerKeywords": ["5 high-intent buyer keywords with price/buy/edition/original"],
  "hindiHinglishKeywords": ["4 Hindi/Hinglish search queries Indian students type"],
  "examAngles": ["4 exam/audience/syllabus keywords like NEET 2026, UPSC, Class 12, etc."],
  "quickWinQuestions": ["4 People-Also-Ask style questions for FAQs & Blogs"]
}`;

  try {
    const res = await callGeminiJson(prompt);
    if (res) {
      return { source: `gemini:${res.model}`, ...res.data };
    }
  } catch (err) {
    console.warn("Gemini keyword clusters failed:", err.message);
    return {
      source: "fallback",
      aiWarning: err.message,
      buyerKeywords: [
        `${bookTitle} price in india`,
        `buy ${bookTitle} online`,
        `${bookTitle} latest edition`,
      ],
      hindiHinglishKeywords: [`${bookTitle} hindi medium`, `${bookTitle} book kaisi hai`],
      examAngles: [`best book for ${bookTitle}`, `${bookTitle} 2026 edition`],
      quickWinQuestions: [
        `Is ${bookTitle} good for beginners?`,
        `What is the latest edition of ${bookTitle}?`,
      ],
    };
  }

  return {
    source: "fallback",
    buyerKeywords: [
      `${bookTitle} price in india`,
      `buy ${bookTitle} online`,
      `${bookTitle} latest edition`,
    ],
    hindiHinglishKeywords: [`${bookTitle} hindi medium`, `${bookTitle} book kaisi hai`],
    examAngles: [`best book for ${bookTitle}`, `${bookTitle} 2026 edition`],
    quickWinQuestions: [
      `Is ${bookTitle} good for beginners?`,
      `What is the latest edition of ${bookTitle}?`,
    ],
  };
}

async function generateWithAI(payload) {
  const prompt = buildStructuredPdpPrompt(payload);
  const openAiKey = process.env.OPENAI_API_KEY;
  let aiWarning = null;

  if (process.env.GEMINI_API_KEY) {
    try {
      let res = await callGeminiJson(prompt, PDP_RESPONSE_SCHEMA);
      if (res) {
        let validation = validateGeneratedPdp(res.data);
        if (!validation.valid) {
          const retryPrompt = `${prompt}\n\nFIX THESE VALIDATION ERRORS: ${validation.errors.join("; ")}`;
          const retryRes = await callGeminiJson(retryPrompt, PDP_RESPONSE_SCHEMA);
          if (retryRes) {
            res = retryRes;
            validation = validateGeneratedPdp(res.data);
          }
        }
        return { source: `gemini (${res.model})`, validation, ...res.data };
      }
    } catch (err) {
      aiWarning = `Gemini failed: ${err.message}`;
      console.warn(aiWarning);
    }
  }

  if (openAiKey) {
    try {
      const res = await httpRequest("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
        }),
        timeoutMs: 25000,
      });

      const parsed = JSON.parse(res.body);
      const rawText = parsed?.choices?.[0]?.message?.content || "";
      if (rawText) {
        return { source: "openai", ...JSON.parse(rawText) };
      }
    } catch (err) {
      console.warn("OpenAI generation failed, falling back:", err.message);
    }
  }

  const fallback = buildFallbackGeneration(payload);
  return aiWarning ? { ...fallback, aiWarning } : fallback;
}

// ---------------------------------------------------------------------------
// Blog Article Generator (Full HTML + SEO + FAQs)
// ---------------------------------------------------------------------------
function buildFallbackBlogArticle({
  title,
  targetKeyword,
  outline = [],
  bookTitle = "",
  productSlug = "",
}) {
  const cleanTitle = title.trim();
  const kw = targetKeyword || bookTitle || cleanTitle;
  const safeKeyword = escapeHtmlText(kw);
  const safeBookTitle = escapeHtmlText(bookTitle || kw);
  const productHref = escapeHtmlText(
    productSlug
      ? `/products/${encodeURIComponent(productSlug)}`
      : `/search?q=${encodeURIComponent(kw)}`,
  );

  const sections = (
    outline.length > 0
      ? outline
      : [
          `Why ${kw} Matters for Indian Readers & Aspirants`,
          "Key Highlights, Chapters & Edition Details",
          "How to Choose the Right Book & Avoid Fake Copies",
          "Where to Buy Online in India at Best Price",
        ]
  ).map(h =>
    escapeHtmlText(
      String(h)
        .replace(/^H[23]:\s*/i, "")
        .trim(),
    ),
  );

  const contentHtml = [
    `<p>If you are searching for <strong>${safeKeyword}</strong> in India, choosing the right and authentic edition can save both time and money. In this complete guide on <strong>EasyToPick.in</strong>, we cover everything readers and exam aspirants need to know before ordering.</p>`,
    ...sections.map(
      (heading, idx) =>
        `<h2>${heading}</h2>\n<p>${
          idx === sections.length - 1
            ? `You can order the genuine edition of <strong>${safeBookTitle}</strong> directly on <a href="${productHref}">EasyToPick.in</a> with pan-India delivery and Cash on Delivery (COD) support.`
            : `When evaluating <strong>${safeKeyword}</strong>, pay close attention to the latest syllabus updates, binding quality, and publisher authenticity. Indian students and readers consistently prefer verified editions for better clarity and accuracy.`
        }</p>`,
    ),
    `<ul>\n  <li>100% genuine publisher-sourced books</li>\n  <li>Fast doorstep shipping across India</li>\n  <li>Verified pricing &amp; easy checkout on <a href="${productHref}">EasyToPick.in</a></li>\n</ul>`,
  ].join("\n\n");

  const seoTitle = smartTruncate(`${cleanTitle} | EasyToPick Blog`, 60);
  const seoDescription = smartTruncate(
    `Read our complete guide on ${kw}. Compare editions, key takeaways, and order genuine books online in India on EasyToPick.in.`,
    160,
  );
  const excerpt = smartTruncate(
    `Complete Indian buyer & reader guide for ${kw} — covering key highlights, edition tips, and best place to buy online.`,
    180,
  );

  return {
    source: "template-fallback",
    title: cleanTitle,
    slug: slugify(cleanTitle),
    excerpt,
    contentHtml,
    seoTitle,
    seoDescription,
    faqs: [
      {
        question: `Where can I buy ${bookTitle || kw} online in India?`,
        answer: `You can buy genuine copies of ${bookTitle || kw} online on EasyToPick.in with fast pan-India delivery.`,
      },
      {
        question: `Is the latest edition available on EasyToPick.in?`,
        answer: `Yes, EasyToPick.in regularly stocks the latest editions from verified Indian and international publishers.`,
      },
    ],
  };
}

async function generateFullBlogArticle(payload) {
  const prompt = `You are an expert Indian Bookstore Content Writer for easytopick.in.
Write a complete, SEO-optimized, engaging blog article in clean HTML (only <p>, <h2>, <h3>, <ul>, <li>, <strong>, <a> tags) for Indian readers/students.

Blog Title: ${payload.title}
Target Keyword: ${payload.targetKeyword || payload.bookTitle || payload.title}
Related Book: ${payload.bookTitle || "N/A"}
Product Link on easytopick.in: ${payload.productSlug ? `/products/${payload.productSlug}` : "/"}
Outline: ${(payload.outline || []).join(" | ")}

Return ONLY valid JSON:
{
  "title": "SEO-optimized H1 title",
  "slug": "url-friendly-slug",
  "excerpt": "150-180 char summary",
  "contentHtml": "<p>...</p><h2>...</h2>...",
  "seoTitle": "50-60 char SEO title",
  "seoDescription": "140-160 char meta description",
  "faqs": [
    { "question": "Question 1?", "answer": "Concise answer." },
    { "question": "Question 2?", "answer": "Concise answer." }
  ]
}`;

  const openAiKey = process.env.OPENAI_API_KEY;
  let aiWarning = null;

  if (process.env.GEMINI_API_KEY) {
    try {
      const res = await callGeminiJson(prompt, BLOG_RESPONSE_SCHEMA);
      if (res) {
        return { source: `gemini (${res.model})`, ...res.data };
      }
    } catch (err) {
      aiWarning = `Gemini blog failed: ${err.message}`;
      console.warn(aiWarning);
    }
  }

  if (openAiKey) {
    try {
      const res = await httpRequest("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
        }),
        timeoutMs: 30000,
      });
      const parsed = JSON.parse(res.body);
      const rawText = parsed?.choices?.[0]?.message?.content || "";
      if (rawText) return { source: "openai", ...JSON.parse(rawText) };
    } catch (err) {
      console.warn("OpenAI blog generation failed, falling back:", err.message);
    }
  }

  const fallback = buildFallbackBlogArticle(payload);
  return aiWarning ? { ...fallback, aiWarning } : fallback;
}

// ---------------------------------------------------------------------------
// Static File Server
// ---------------------------------------------------------------------------
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function serveStaticFile(reqPath, res) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(reqPath === "/" ? "/index.html" : reqPath);
  } catch {
    decodedPath = "";
  }
  const fullPath = path.resolve(PUBLIC_DIR, `.${decodedPath.replace(/[\\/]+/g, path.sep)}`);
  const relativePath = path.relative(PUBLIC_DIR, fullPath);

  if (
    !decodedPath ||
    relativePath.startsWith("..") ||
    path.isAbsolute(relativePath) ||
    !fs.existsSync(fullPath) ||
    !fs.statSync(fullPath).isFile()
  ) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy":
      "default-src 'self'; object-src 'none'; img-src 'self' data: https:; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  });
  fs.createReadStream(fullPath).pipe(res);
}

// ---------------------------------------------------------------------------
// Bulk Queue Service Initialization
// ---------------------------------------------------------------------------
const bulkQueueService = createBulkQueueService({
  fetchProductsByIds: async (productIds, token) => {
    const data = await saleorGraphQL(
      `query BulkFetchProducts($ids: [ID!]) {
        products(first: 100, filter: { ids: $ids }) {
          edges {
            node {
              id
              name
              slug
              seoTitle
              seoDescription
              description
              metadata { key value }
              category { name }
              attributes { attribute { name slug } values { name } }
              defaultVariant { pricing { price { gross { amount } } } }
            }
          }
        }
      }`,
      { ids: productIds },
      token,
    );
    return (data?.products?.edges || []).map(e => ({
      ...e.node,
      metaMap: Object.fromEntries((e.node.metadata || []).map(item => [item.key, item.value])),
    }));
  },
  generateSeoForProduct: async product => {
    const price = product.defaultVariant?.pricing?.price?.gross?.amount;
    return generateWithAI({
      bookTitle: product.name,
      category: product.category?.name || "Books",
      price: price != null ? String(price) : "",
      slug: product.slug,
      keywords: [product.name],
    });
  },
  publishProduct: async (payload, token) => {
    const snapshot = await fetchProductSnapshot(payload.productId, token);
    if (!snapshot) throw new Error("Product not found in Saleor.");
    if (
      payload.previousMetadata &&
      ((payload.previousMetadata.seoTitle != null &&
        payload.previousMetadata.seoTitle !== snapshot.metadata.seoTitle) ||
        (payload.previousMetadata.seoDescription != null &&
          payload.previousMetadata.seoDescription !== snapshot.metadata.seoDescription))
    ) {
      throw new Error(
        "Product SEO changed after this bulk draft was generated. Refresh the product before publishing.",
      );
    }
    const input = {
      seo: { title: payload.seoTitle || "", description: payload.seoDescription || "" },
      ...(payload.description ? { description: toEditorJsDescription(payload.description) } : {}),
    };
    const updateData = await saleorGraphQL(
      `mutation BulkProductUpdate($id: ID!, $input: ProductInput!) {
        productUpdate(id: $id, input: $input) {
          product { id }
          errors { field message }
        }
      }`,
      { id: payload.productId, input },
      token,
    );
    if (updateData.productUpdate.errors?.length) {
      throw new Error(updateData.productUpdate.errors[0].message);
    }
    const newMetadata = {
      seoTitle: payload.seoTitle || "",
      seoDescription: payload.seoDescription || "",
      seoKeywords: payload.seoKeywords || [],
      examTags: payload.examTags || [],
      faqs: payload.faqs || [],
    };
    const recordPartial = async error =>
      recordChange({
        entityId: payload.productId,
        entityType: "product",
        entityName: snapshot.product.name || payload.productId,
        previousMetadata: snapshot.metadata,
        newMetadata,
        source: "bulk-ai",
        actor: "authenticated Saleor session",
        provenance: payload.provenance || null,
        approvalStatus: "approved",
        publishingStatus: "partial",
        error,
      });
    let metadataResult;
    try {
      metadataResult = await saleorGraphQL(
        `mutation BulkUpdateMetadata($id: ID!, $input: [MetadataInput!]!) {
          updateMetadata(id: $id, input: $input) { errors { field message } }
        }`,
        {
          id: payload.productId,
          input: [
            { key: "seo_keywords", value: JSON.stringify(newMetadata.seoKeywords) },
            { key: "exam_tags", value: JSON.stringify(newMetadata.examTags) },
            { key: "faqs", value: JSON.stringify(newMetadata.faqs) },
          ],
        },
        token,
      );
    } catch (error) {
      await recordPartial(error.message);
      throw error;
    }
    const metadataErrors = metadataResult?.updateMetadata?.errors || [];
    if (metadataErrors.length) {
      const error = metadataErrors.map(item => item.message).join("; ");
      await recordPartial(error);
      throw new Error(`SEO fields changed, but metadata publishing failed: ${error}`);
    }
    await recordChange({
      entityId: payload.productId,
      entityType: "product",
      entityName: snapshot.product.name || payload.productId,
      previousMetadata: snapshot.metadata,
      newMetadata,
      source: "bulk-ai",
      actor: "authenticated Saleor session",
      provenance: payload.provenance || null,
      approvalStatus: "approved",
      publishingStatus: "published",
    });
  },
});

const automationService = createAutomationService({
  fetchProducts: async token => {
    const data = await saleorGraphQL(
      `query AutoFetchProducts { products(first: 50) { edges { node { id name slug seoTitle seoDescription } } } }`,
      {},
      token,
    );
    return (data?.products?.edges || []).map(e => e.node);
  },
  generateSeoForProduct: async p =>
    generateWithAI({ bookTitle: p.name, slug: p.slug, keywords: [p.name] }),
  gscService,
  crawlerService,
});

const bulkBlogQueueService = createBulkBlogQueueService({
  generateBlogArticle: generateFullBlogArticle,
  fetchProductsForLinking: async token => {
    const data = await saleorGraphQL(
      `query BulkBlogProducts { products(first: 60) { edges { node { id name slug } } } }`,
      {},
      token,
    );
    return (data?.products?.edges || []).map(e => e.node);
  },
  publishSingleBlog: async ({ item, publishNow, scheduledAt, token }) => {
    let featuredImage = item.featuredImage || "";
    if (!featuredImage && item.localCoverFilename && token) {
      try {
        const up = await uploadLocalCoverFile(item.localCoverFilename, token);
        featuredImage = up.fileUrl;
      } catch (err) {
        logEvent("warn", "Bulk blog local cover upload skipped", { error: err.message });
      }
    }
    return publishBlogPostToSaleor({
      title: item.title,
      slug: item.slug,
      excerpt: item.excerpt,
      contentHtml: item.contentHtml,
      seoTitle: item.seoTitle,
      seoDescription: item.seoDescription,
      authorId: item.authorId,
      primaryCategoryId: item.categoryId,
      featuredImage,
      featuredImageAlt: `${item.title} - EasyToPick.in`,
      faqs: item.faqs,
      publishNow,
      scheduledAt,
      token,
    });
  },
});

// ---------------------------------------------------------------------------
// Main HTTP Router
// ---------------------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  const corsOrigin = getAllowedCorsOrigin(req.headers.origin, PORT);

  if (req.headers.origin && req.headers.origin !== corsOrigin) {
    return sendJson(res, 403, { error: "Origin is not allowed." }, corsOrigin);
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": corsOrigin,
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Credentials": "true",
    });
    res.end();
    return;
  }

  const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = reqUrl.pathname;

  if (pathname.startsWith("/api/")) {
    const clientIp = req.socket?.remoteAddress || "local";
    const rl = checkRateLimit(clientIp, 180, 60000);
    if (!rl.allowed) {
      return sendJson(
        res,
        429,
        { error: "Rate limit exceeded. Please wait a moment." },
        corsOrigin,
      );
    }
  }

  try {
    // 1. Health & Env Config Status
    if (pathname === "/api/health" && req.method === "GET") {
      return sendJson(res, 200, {
        ok: true,
        saleorApiUrl: SALEOR_API_URL,
        storefrontUrl: STOREFRONT_URL,
        storefrontChannelBase: STOREFRONT_CHANNEL_BASE,
        hasStaffEnvCredentials: Boolean(
          process.env.SALEOR_STAFF_EMAIL && process.env.SALEOR_STAFF_PASSWORD,
        ),
        hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
        geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
        hasOpenAiKey: Boolean(process.env.OPENAI_API_KEY),
        hasSerpApiKey: Boolean(process.env.SERPAPI_KEY),
        hasStorefrontSearchAnalytics: Boolean(process.env.STOREFRONT_SEARCH_ANALYTICS_URL),
      });
    }

    if (pathname === "/api/auth/session" && req.method === "GET") {
      const sessionCookie = String(req.headers.cookie || "")
        .split(";")
        .map(value => value.trim())
        .find(value => value.startsWith(`${SESSION_COOKIE}=`));
      const sessionId = sessionCookie?.slice(SESSION_COOKIE.length + 1);
      const session = sessionId ? AUTH_SESSIONS.get(sessionId) : null;
      let authenticated = false;
      if (session && Date.now() <= session.expiresAt) {
        try {
          authenticated = Boolean(await getAuthenticatedToken(req));
        } catch {
          clearAuthSession(req, res);
        }
      }
      if (sessionId && !authenticated) AUTH_SESSIONS.delete(sessionId);
      return sendJson(res, 200, { authenticated, user: authenticated ? session.user : null });
    }

    if (pathname === "/api/auth/logout" && req.method === "POST") {
      clearAuthSession(req, res);
      return sendJson(res, 200, { ok: true });
    }

    // 2. Saleor Login (tokenCreate)
    if (pathname === "/api/auth/login" && req.method === "POST") {
      const body = await readJsonBody(req);
      const email = body.useEnv ? process.env.SALEOR_STAFF_EMAIL : body.email;
      const password = body.useEnv ? process.env.SALEOR_STAFF_PASSWORD : body.password;

      if (!email || !password) {
        return sendJson(res, 400, { error: "Email and password are required." });
      }

      const data = await saleorGraphQL(
        `mutation TokenCreate($email: String!, $password: String!) {
          tokenCreate(email: $email, password: $password) {
            token
            refreshToken
            user { id email firstName lastName }
            errors { field message code }
          }
        }`,
        { email, password },
      );

      const result = data.tokenCreate;
      if (result.errors?.length) {
        return sendJson(res, 401, { error: result.errors.map(e => e.message).join("; ") });
      }

      createAuthSession(result.token, result.user, result.refreshToken, req, res);
      return sendJson(res, 200, { authenticated: true, user: result.user });
    }

    if (pathname === "/api/auth/token" && req.method === "POST") {
      const body = await readJsonBody(req);
      const token = String(body.token || "")
        .replace(/^Bearer\s+/i, "")
        .trim();
      if (!token || token.length > 12000)
        return sendJson(res, 400, { error: "A valid Saleor JWT token is required." });
      const data = await saleorGraphQL(
        `query SeoStudioCurrentUser { me { id email firstName lastName } }`,
        {},
        `Bearer ${token}`,
      );
      if (!data?.me?.id)
        return sendJson(res, 401, { error: "Saleor did not return an authenticated user." });
      createAuthSession(token, data.me, "", req, res);
      return sendJson(res, 200, { authenticated: true, user: data.me });
    }

    // 3. Fetch Saleor Products
    if (pathname === "/api/products" && req.method === "GET") {
      const token = await getAuthenticatedToken(req);
      const search = reqUrl.searchParams.get("search") || "";
      const first = Math.min(parseInt(reqUrl.searchParams.get("first") || "50", 10), 100);

      const data = await saleorGraphQL(
        `query SeoStudioProducts($first: Int!, $search: String) {
          products(first: $first, filter: { search: $search }) {
            edges {
              node {
                id
                name
                slug
                seoTitle
                seoDescription
                description
                updatedAt
                category { id name slug }
                thumbnail { url }
                media { id url alt }
                metadata { key value }
                attributes {
                  attribute { name slug }
                  values { name }
                }
                defaultVariant {
                  pricing {
                    price { gross { amount currency } }
                  }
                }
              }
            }
          }
        }`,
        { first, search: search || null },
        token,
      );

      const products = (data?.products?.edges || []).map(({ node }) => {
        const metaMap = Object.fromEntries((node.metadata || []).map(m => [m.key, m.value]));
        return {
          ...node,
          metaMap,
        };
      });

      return sendJson(res, 200, { products });
    }

    // 4. Publish SEO & Metadata to Saleor Product
    if (pathname === "/api/products/publish" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const { productId, seoTitle, seoDescription, description, seoKeywords, examTags, faqs } =
        body;

      if (!productId) {
        return sendJson(res, 400, { error: "productId is required." });
      }
      const snapshot = await fetchProductSnapshot(productId, token);
      if (!snapshot) return sendJson(res, 404, { error: "Product not found in Saleor." });

      const input = {
        seo: {
          title: seoTitle || "",
          description: seoDescription || "",
        },
      };

      if (description && description.trim()) {
        input.description = toEditorJsDescription(description);
      }

      const updateData = await saleorGraphQL(
        `mutation SeoStudioProductUpdate($id: ID!, $input: ProductInput!) {
          productUpdate(id: $id, input: $input) {
            product { id name slug seoTitle seoDescription updatedAt }
            errors { field message code }
          }
        }`,
        { id: productId, input },
        token,
      );

      if (updateData.productUpdate.errors?.length) {
        return sendJson(res, 400, {
          error: updateData.productUpdate.errors.map(e => `${e.field}: ${e.message}`).join("; "),
        });
      }

      const metadataInput = [
        { key: "seo_keywords", value: JSON.stringify(seoKeywords || []) },
        { key: "exam_tags", value: JSON.stringify(examTags || []) },
        { key: "faqs", value: JSON.stringify(faqs || []) },
      ];
      const newMetadata = { seoTitle, seoDescription, description, seoKeywords, examTags, faqs };
      const recordPartialPublish = error =>
        recordChange({
          entityId: productId,
          entityType: "product",
          entityName: snapshot.product.name || productId,
          previousMetadata: snapshot.metadata,
          newMetadata,
          actor: "authenticated Saleor session",
          provenance: body.provenance || null,
          source: body.source || "pdp-studio",
          approvalStatus: "approved",
          publishingStatus: "partial",
          error,
        });
      let metaDataRes;
      try {
        metaDataRes = await saleorGraphQL(
          `mutation SeoStudioUpdateMetadata($id: ID!, $input: [MetadataInput!]!) {
            updateMetadata(id: $id, input: $input) { item { metadata { key value } } errors { field message code } }
          }`,
          { id: productId, input: metadataInput },
          token,
        );
      } catch (error) {
        await recordPartialPublish(error.message);
        return sendJson(res, 502, {
          error: `SEO fields changed, but metadata publishing failed: ${error.message}`,
        });
      }
      const metadataErrors = metaDataRes?.updateMetadata?.errors || [];
      if (metadataErrors.length) {
        const failureMessage = metadataErrors.map(e => `${e.field}: ${e.message}`).join("; ");
        await recordPartialPublish(failureMessage);
        return sendJson(res, 400, {
          error: `SEO fields changed, but metadata publishing failed: ${failureMessage}`,
        });
      }

      // Record history snapshot before/after publishing
      await recordChange({
        entityId: productId,
        entityType: "product",
        entityName: snapshot.product.name || productId,
        previousMetadata: snapshot.metadata,
        newMetadata,
        actor: "authenticated Saleor session",
        provenance: body.provenance || null,
        source: body.source || "pdp-studio",
        approvalStatus: "approved",
        publishingStatus: "published",
      });

      return sendJson(res, 200, {
        success: true,
        product: updateData.productUpdate.product,
      });
    }

    // 5. Google Autocomplete (gl=in)
    if (pathname === "/api/keywords/autocomplete" && req.method === "GET") {
      const q = reqUrl.searchParams.get("q") || "";
      if (!q.trim()) return sendJson(res, 400, { error: "Query 'q' is required." });
      const suggestions = await getExpandedAutocomplete(q);
      return sendJson(res, 200, { query: q, suggestions });
    }

    // 6. Google Trends (geo=IN)
    if (pathname === "/api/trends" && req.method === "GET") {
      const q = reqUrl.searchParams.get("q") || "";
      if (!q.trim()) return sendJson(res, 400, { error: "Query 'q' is required." });
      const trends = await getGoogleTrendsData(q);
      return sendJson(res, 200, trends);
    }

    // 7. Storefront Search Insights
    if (pathname === "/api/storefront/searches" && req.method === "GET") {
      const analyticsUrl = process.env.STOREFRONT_SEARCH_ANALYTICS_URL;
      if (!analyticsUrl) {
        return sendJson(res, 200, {
          available: false,
          message: "STOREFRONT_SEARCH_ANALYTICS_URL not configured in .env.",
          topSearches: [],
          zeroResultSearches: [],
        });
      }
      const upstream = await httpRequest(analyticsUrl, { timeoutMs: 8000 });
      const data = JSON.parse(upstream.body);
      return sendJson(res, 200, { available: true, ...data });
    }

    // 8. AI SEO & Blog Generator
    if (pathname === "/api/ai/generate" && req.method === "POST") {
      const body = await readJsonBody(req);
      if (!body.bookTitle) {
        return sendJson(res, 400, { error: "bookTitle is required." });
      }
      const generated = await generateWithAI({
        bookTitle: body.bookTitle,
        author: body.author || "",
        edition: body.edition || "",
        category: body.category || "",
        price: body.price || "",
        isbn: body.isbn || "",
        pages: body.pages || "",
        publisher: body.publisher || "",
        language: body.language || "",
        intent: body.intent || "transactional",
        slug: body.slug || "",
        keywords: Array.isArray(body.keywords) ? body.keywords : [],
        competitors: Array.isArray(body.competitors) ? body.competitors : [],
      });
      const validation = validateGeneratedPdp(generated);
      const inputFieldsProvided = [
        "bookTitle",
        "author",
        "edition",
        "category",
        "price",
        "isbn",
        "pages",
        "publisher",
        "language",
        "keywords",
      ].filter(field =>
        Array.isArray(body[field])
          ? body[field].length > 0
          : String(body[field] || "").trim().length > 0,
      );
      const fieldSources = Object.fromEntries(
        Object.entries(body.fieldSources || {})
          .filter(
            ([field, source]) =>
              [
                "bookTitle",
                "author",
                "edition",
                "isbn",
                "publisher",
                "price",
                "description",
              ].includes(field) && typeof source === "string",
          )
          .map(([field, source]) => [field, source.slice(0, 120)]),
      );
      return sendJson(res, 200, {
        ...generated,
        validation,
        provenance: {
          provider: generated.source || "unknown",
          promptVersion: "pdp-india-v2",
          generatedAt: new Date().toISOString(),
          inputFieldsProvided,
          fieldSources,
          inputDataWasIndependentlyVerified: false,
        },
      });
    }

    // 8b. AI Keyword Clusters (Gemini)
    if (pathname === "/api/ai/keywords" && req.method === "POST") {
      const body = await readJsonBody(req);
      if (!body.bookTitle) return sendJson(res, 400, { error: "bookTitle is required." });
      const clusters = await generateAiKeywordClusters(body);
      return sendJson(res, 200, clusters);
    }

    // 9. Free Google Books Enrich
    if (pathname === "/api/books/enrich" && req.method === "GET") {
      const q = reqUrl.searchParams.get("q") || "";
      if (!q.trim()) return sendJson(res, 400, { error: "Query 'q' is required." });
      const books = await fetchGoogleBookInfo(q);
      return sendJson(res, 200, { books });
    }

    // 10. Free Google Trends Daily India RSS (geo=IN)
    if (pathname === "/api/trends/daily-india" && req.method === "GET") {
      const items = await fetchIndiaDailyTrendsRss();
      return sendJson(res, 200, { geo: "IN", items });
    }

    // 11. Blog Studio: Fetch Categories, Authors & Recent Posts from Saleor
    if (pathname === "/api/blogs/meta" && req.method === "GET") {
      const token = await getAuthenticatedToken(req);
      const data = await saleorGraphQL(
        `query SeoStudioBlogMeta {
          blogCategories(first: 50) {
            edges { node { id name slug } }
          }
          blogAuthors(first: 30) {
            edges { node { id displayName slug } }
          }
          blogPosts(first: 15) {
            edges {
              node {
                id
                title
                slug
                status
                publishedAt
                primaryCategory { id name }
              }
            }
          }
        }`,
        {},
        token,
      );

      return sendJson(res, 200, {
        categories: (data?.blogCategories?.edges || []).map(e => e.node),
        authors: (data?.blogAuthors?.edges || []).map(e => e.node),
        posts: (data?.blogPosts?.edges || []).map(e => e.node),
      });
    }

    // 12. Blog Studio: Generate Full Blog Article HTML
    if (pathname === "/api/ai/generate-blog" && req.method === "POST") {
      const body = await readJsonBody(req);
      if (!body.title) return sendJson(res, 400, { error: "title is required." });
      const article = await generateFullBlogArticle(body);
      return sendJson(res, 200, {
        ...article,
        provenance: {
          provider: article.source || "unknown",
          promptVersion: "blog-india-v1",
          generatedAt: new Date().toISOString(),
          inputFieldsProvided: [
            "title",
            "targetKeyword",
            "bookTitle",
            "productSlug",
            "outline",
          ].filter(field =>
            Array.isArray(body[field])
              ? body[field].length > 0
              : String(body[field] || "").trim().length > 0,
          ),
          inputDataWasIndependentlyVerified: false,
        },
      });
    }

    // 13. Blog Studio: Upload Featured Image to Saleor
    if (pathname === "/api/blogs/upload-image" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const { dataUrl, filename = "blog-cover.png" } = body;
      if (!dataUrl || !String(dataUrl).includes("base64,")) {
        return sendJson(res, 400, { error: "Valid base64 dataUrl is required." }, corsOrigin);
      }
      const [header, b64] = String(dataUrl).split("base64,");
      const mimeMatch = header.match(/data:([^;]+);/i);
      const mimeType = mimeMatch ? mimeMatch[1] : "image/png";
      const fileBuffer = Buffer.from(b64, "base64");
      const uploaded = await uploadBlogMediaToSaleor({
        fileBuffer,
        filename,
        mimeType,
        folder: "blogs",
        token,
      });
      return sendJson(res, 200, { success: true, ...uploaded }, corsOrigin);
    }

    // 13b. Blog Studio: Generate AI Featured Image (Preview first; upload only when autoUpload=true)
    if (pathname === "/api/blogs/generate-image" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const { title, targetKeyword, autoUpload = false } = body;
      if (!title) return sendJson(res, 400, { error: "title is required." }, corsOrigin);

      const generated = await generateAiBlogCover({ title, keyword: targetKeyword });
      let uploaded = null;
      let uploadWarning = null;
      if (autoUpload && token) {
        try {
          uploaded = await uploadBlogMediaToSaleor({
            fileBuffer: generated.buffer,
            filename: generated.filename,
            mimeType: generated.mimeType,
            folder: "blogs",
            token,
          });
        } catch (err) {
          uploadWarning = err.message;
        }
      }

      return sendJson(
        res,
        200,
        {
          success: true,
          model: generated.model,
          filename: generated.filename,
          fileUrl: uploaded?.fileUrl || null,
          storageKey: uploaded?.storageKey || null,
          uploadWarning,
          dataUrl: `data:${generated.mimeType};base64,${generated.buffer.toString("base64")}`,
        },
        corsOrigin,
      );
    }

    // 13b-2. Local Antigravity Blog Covers & Blog Drafts Bridge
    if (pathname === "/api/blogs/local-drafts" && req.method === "GET") {
      return sendJson(res, 200, { drafts: listLocalBlogDrafts() }, corsOrigin);
    }

    if (pathname === "/api/blogs/local-covers" && req.method === "GET") {
      return sendJson(res, 200, { covers: listLocalCoverFiles() }, corsOrigin);
    }

    if (pathname === "/api/blogs/local-cover-file" && req.method === "GET") {
      const name = path.basename(reqUrl.searchParams.get("name") || "");
      const fullPath = path.join(BLOG_COVERS_DIR, name);
      if (!name || !fullPath.startsWith(BLOG_COVERS_DIR) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        return res.end("Not found");
      }
      const ext = path.extname(name).toLowerCase();
      const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
      res.writeHead(200, { "Content-Type": mime });
      return fs.createReadStream(fullPath).pipe(res);
    }

    if (pathname === "/api/blogs/upload-local-cover" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const uploaded = await uploadLocalCoverFile(body.filename, token);
      return sendJson(res, 200, { success: true, ...uploaded }, corsOrigin);
    }

    // 13b-3. Bulk Blog Generator & Schedule Queue
    if (pathname === "/api/blogs/bulk/start" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const resData = await bulkBlogQueueService.startJob({
        topics: body.topics || [],
        categoryId: body.categoryId || "",
        authorId: body.authorId || "",
        localCovers: body.localCovers || [],
        token,
      });
      return sendJson(res, 200, resData, corsOrigin);
    }

    if (pathname.startsWith("/api/blogs/bulk/status/") && req.method === "GET") {
      const jobId = pathname.split("/").pop();
      const job = bulkBlogQueueService.getJob(jobId);
      if (!job) return sendJson(res, 404, { error: "Bulk blog job not found" }, corsOrigin);
      return sendJson(res, 200, job, corsOrigin);
    }

    if (pathname === "/api/blogs/bulk/approve" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const resData = await bulkBlogQueueService.approveAndPublish({
        jobId: body.jobId,
        items: body.items || [],
        mode: body.mode || "DRAFT",
        token,
      });
      return sendJson(res, 200, resData, corsOrigin);
    }

    // 13c. Blog Studio: Create & Optionally Publish Blog Post in Saleor
    if (pathname === "/api/blogs/publish" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      if (!body.title || !body.contentHtml) {
        return sendJson(res, 400, { error: "title and contentHtml are required." }, corsOrigin);
      }
      const result = await publishBlogPostToSaleor({ ...body, token });
      return sendJson(res, 200, result, corsOrigin);
    }

    // 14. Google Search Console (GSC) Endpoints
    if (pathname === "/api/gsc/status" && req.method === "GET") {
      return sendJson(res, 200, gscService.getStatus());
    }

    if (pathname === "/api/gsc/pages" && req.method === "GET") {
      const days = parseInt(reqUrl.searchParams.get("days") || "28", 10);
      return sendJson(res, 200, await gscService.getPages(days));
    }

    if (pathname === "/api/gsc/queries" && req.method === "GET") {
      const page = reqUrl.searchParams.get("page") || "";
      const days = parseInt(reqUrl.searchParams.get("days") || "28", 10);
      if (!page) return sendJson(res, 400, { error: "Query param 'page' is required." });
      return sendJson(res, 200, await gscService.getQueriesForPage(page, days));
    }

    if (pathname === "/api/gsc/quick-wins" && req.method === "GET") {
      const days = parseInt(reqUrl.searchParams.get("days") || "28", 10);
      return sendJson(res, 200, await gscService.getQuickWins(days));
    }

    if (pathname === "/api/gsc/low-ctr" && req.method === "GET") {
      const days = parseInt(reqUrl.searchParams.get("days") || "28", 10);
      return sendJson(res, 200, await gscService.getLowCtr(days));
    }

    if (pathname === "/api/gsc/compare" && req.method === "GET") {
      const page = reqUrl.searchParams.get("page") || "";
      const publishedAt = reqUrl.searchParams.get("publishedAt") || "";
      return sendJson(res, 200, await gscService.compareBeforeAfter(page, publishedAt));
    }

    if (pathname === "/api/gsc/inspect" && req.method === "GET") {
      const slug = reqUrl.searchParams.get("slug") || "";
      const rawUrl = reqUrl.searchParams.get("url") || "";
      const force = reqUrl.searchParams.get("refresh") === "1";
      const targetUrl = rawUrl || (slug ? `${STOREFRONT_CHANNEL_BASE}/products/${slug}` : "");
      if (!targetUrl)
        return sendJson(res, 400, { error: "Query param 'slug' or 'url' is required." });
      assertSafeExternalUrl(targetUrl);
      return sendJson(res, 200, await gscService.inspectUrl(targetUrl, force));
    }

    if (pathname === "/api/gsc/bulk-inspect" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const forceRefresh = Boolean(body.refresh);
      let urls = Array.isArray(body.urls) ? body.urls.filter(Boolean) : [];

      if (urls.length === 0) {
        const sitemapUrls = await gscService.fetchSitemapUrls(30);
        urls.push(...sitemapUrls);

        if (token) {
          try {
            const catData = await saleorGraphQL(
              `query BulkInspectCatalog {
                products(first: 25) { edges { node { slug } } }
                blogPosts(first: 15) { edges { node { slug status } } }
              }`,
              {},
              token,
            );
            for (const e of catData?.products?.edges || []) {
              if (e.node?.slug) urls.push(`${STOREFRONT_CHANNEL_BASE}/products/${e.node.slug}`);
            }
            for (const e of catData?.blogPosts?.edges || []) {
              if (e.node?.slug && e.node.status === "PUBLISHED") {
                urls.push(`${STOREFRONT_CHANNEL_BASE}/blogs/${e.node.slug}`);
              }
            }
          } catch {
            // ignore catalog fallback error
          }
        }
      }

      const safeUrls = [];
      for (const u of urls) {
        try {
          safeUrls.push(assertSafeExternalUrl(u));
        } catch {
          // skip unsafe URL
        }
      }
      return sendJson(res, 200, await gscService.bulkInspectUrls({ urls: safeUrls, forceRefresh }), corsOrigin);
    }

    if (pathname === "/api/gsc/bulk-index" && req.method === "POST") {
      const body = await readJsonBody(req);
      const rawUrls = Array.isArray(body.urls) ? body.urls : [];
      const urls = rawUrls
        .map(u => {
          try {
            return assertSafeExternalUrl(u);
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .slice(0, 50);

      if (urls.length === 0) {
        return sendJson(res, 400, { error: "Provide at least 1 valid URL to submit." }, corsOrigin);
      }

      const results = { submittedCount: urls.length, indexnowStorefront: null, indexnowDirect: null, revalidate: null };

      try {
        const idxRes = await httpRequest(`${STOREFRONT_URL}/api/indexnow`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(process.env.INDEXNOW_KEY ? { "x-indexnow-key": process.env.INDEXNOW_KEY } : {}),
          },
          body: JSON.stringify({ urls }),
          timeoutMs: 10000,
        });
        results.indexnowStorefront = { ok: idxRes.status >= 200 && idxRes.status < 300, status: idxRes.status };
      } catch (err) {
        results.indexnowStorefront = { ok: false, error: err.message };
      }

      if (process.env.INDEXNOW_KEY) {
        try {
          const host = new URL(STOREFRONT_URL).hostname;
          const directRes = await httpRequest("https://api.indexnow.org/indexnow", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              host,
              key: process.env.INDEXNOW_KEY,
              keyLocation: `${STOREFRONT_URL}/${process.env.INDEXNOW_KEY}.txt`,
              urlList: urls,
            }),
            timeoutMs: 10000,
          });
          results.indexnowDirect = { ok: directRes.status >= 200 && directRes.status < 300, status: directRes.status };
        } catch (err) {
          results.indexnowDirect = { ok: false, error: err.message };
        }
      }

      try {
        const paths = urls.map(u => {
          try {
            return new URL(u).pathname;
          } catch {
            return "/";
          }
        });
        const revRes = await httpRequest(`${STOREFRONT_URL}/api/revalidate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(process.env.REVALIDATE_SECRET ? { "x-revalidate-secret": process.env.REVALIDATE_SECRET } : {}),
          },
          body: JSON.stringify({ paths }),
          timeoutMs: 10000,
        });
        results.revalidate = { ok: revRes.status >= 200 && revRes.status < 300, status: revRes.status };
      } catch (err) {
        results.revalidate = { ok: false, error: err.message };
      }

      return sendJson(res, 200, results, corsOrigin);
    }

    // 14f. Technical SEO Crawler
    if (pathname === "/api/crawler/run" && req.method === "POST") {
      const body = await readJsonBody(req);
      if ([...CRAWL_JOBS.values()].some(job => job.status === "running")) {
        return sendJson(res, 409, { error: "A technical crawl is already running." });
      }
      for (const [jobId, oldJob] of CRAWL_JOBS) {
        if (oldJob.status !== "running" && Date.now() - oldJob.finishedAtMs > 60 * 60 * 1000)
          CRAWL_JOBS.delete(jobId);
      }
      while (CRAWL_JOBS.size >= 25) {
        const oldestCompleted = [...CRAWL_JOBS].find(([, oldJob]) => oldJob.status !== "running");
        if (!oldestCompleted) break;
        CRAWL_JOBS.delete(oldestCompleted[0]);
      }
      const jobId = `crawl_job_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const job = {
        jobId,
        status: "running",
        createdAt: new Date().toISOString(),
        progress: {
          visited: 0,
          limit: Math.min(50, Math.max(1, Number.parseInt(body.maxPages, 10) || 20)),
          currentUrl: "Preparing crawler",
        },
      };
      CRAWL_JOBS.set(jobId, job);
      crawlerService
        .runAudit({
          urls: Array.isArray(body.urls) ? body.urls : [],
          maxPages: body.maxPages,
          onProgress: progress => {
            job.progress = progress;
          },
        })
        .then(report => {
          job.status = "completed";
          job.report = report;
          job.finishedAt = new Date().toISOString();
          job.finishedAtMs = Date.now();
        })
        .catch(error => {
          job.status = "failed";
          job.error = error.message;
          job.finishedAt = new Date().toISOString();
          job.finishedAtMs = Date.now();
        });
      return sendJson(res, 202, { jobId, status: job.status, progress: job.progress });
    }

    if (pathname.startsWith("/api/crawler/jobs/") && req.method === "GET") {
      const jobId = decodeURIComponent(pathname.slice("/api/crawler/jobs/".length));
      const job = CRAWL_JOBS.get(jobId);
      if (!job) return sendJson(res, 404, { error: "Crawl job not found or server restarted." });
      const { finishedAtMs, ...response } = job;
      return sendJson(res, 200, response);
    }

    if (pathname === "/api/crawler/report" && req.method === "GET") {
      return sendJson(res, 200, { report: crawlerService.getLatestReport() });
    }

    if (pathname === "/api/crawler/resolve" && req.method === "POST") {
      const body = await readJsonBody(req);
      const item = await crawlerService.resolveIssue(body.issueId, body.resolved !== false);
      if (!item) return sendJson(res, 404, { error: "Issue not found" });
      return sendJson(res, 200, { ok: true, item });
    }

    // 14g. Keyword Rank Tracker & India Exam Radar + Opportunities
    if (pathname === "/api/trends/exams" && req.method === "GET") {
      return sendJson(res, 200, { hubs: INDIA_EXAM_HUBS });
    }

    if (pathname === "/api/trends/opportunities" && req.method === "GET") {
      const q = reqUrl.searchParams.get("q") || "";
      const token = await getAuthenticatedToken(req);
      if (!q.trim()) return sendJson(res, 400, { error: "Query 'q' is required." });
      let products = [];
      let categories = [];
      if (token) {
        const data = await saleorGraphQL(
          `query OppCatalog {
            products(first: 60) { edges { node { id name slug seoTitle seoDescription category { name } } } }
            categories(first: 30) { edges { node { id name slug } } }
          }`,
          {},
          token,
        );
        products = (data?.products?.edges || []).map(e => e.node);
        categories = (data?.categories?.edges || []).map(e => e.node);
      }
      return sendJson(res, 200, findBookOpportunities({ keyword: q, products, categories }));
    }

    if (pathname === "/api/rankings" && req.method === "GET") {
      return sendJson(res, 200, listTrackedKeywords());
    }

    if (pathname === "/api/rankings" && req.method === "POST") {
      const body = await readJsonBody(req);
      const item = await addTrackedKeyword(body);
      return sendJson(res, 200, { item });
    }

    if (pathname.startsWith("/api/rankings/") && req.method === "DELETE") {
      const id = pathname.split("/").pop();
      return sendJson(res, 200, await removeTrackedKeyword(id));
    }

    if (pathname.startsWith("/api/rankings/check/") && req.method === "POST") {
      const id = pathname.split("/").pop();
      const host = new URL(STOREFRONT_URL).hostname;
      return sendJson(res, 200, await refreshKeywordRank(id, host));
    }

    // 14h. Competitor Domains & Gap Analysis
    if (pathname === "/api/competitors/domains" && req.method === "GET") {
      return sendJson(res, 200, listCompetitorDomains());
    }

    if (pathname === "/api/competitors/domains" && req.method === "POST") {
      const body = await readJsonBody(req);
      return sendJson(res, 200, await addCompetitorDomain(body.domain));
    }

    if (pathname.startsWith("/api/competitors/domains/") && req.method === "DELETE") {
      const domain = decodeURIComponent(pathname.split("/").pop());
      return sendJson(res, 200, await removeCompetitorDomain(domain));
    }

    if (pathname === "/api/competitors/gap" && req.method === "POST") {
      const body = await readJsonBody(req);
      return sendJson(res, 200, analyzeCompetitorGap(body));
    }

    // 14i. Topic Clusters
    if (pathname === "/api/linking/clusters" && req.method === "GET") {
      const token = await getAuthenticatedToken(req);
      const data = await saleorGraphQL(
        `query ClusterScan {
          products(first: 60) { edges { node { id name slug category { name slug } } } }
          blogPosts(first: 30) { edges { node { id title slug primaryCategory { name } } } }
        }`,
        {},
        token,
      );
      const products = (data?.products?.edges || []).map(e => e.node);
      const blogs = (data?.blogPosts?.edges || []).map(e => e.node);
      return sendJson(res, 200, { clusters: buildTopicClusters({ products, blogs }) });
    }

    // 14j. Analytics & Revenue Attribution
    if (pathname === "/api/analytics/overview" && req.method === "GET") {
      const token = await getAuthenticatedToken(req);
      const days = Math.min(
        365,
        Math.max(1, parseInt(reqUrl.searchParams.get("days") || "28", 10) || 28),
      );
      return sendJson(
        res,
        200,
        await getAnalyticsOverview({ saleorGraphQL, token, gscService, rootDir: ROOT_DIR, days }),
      );
    }

    // 14k. Automation Center
    if (pathname === "/api/automation/status" && req.method === "GET") {
      return sendJson(res, 200, automationService.getStatus());
    }

    if (pathname === "/api/automation/toggle" && req.method === "POST") {
      const body = await readJsonBody(req);
      const rule = await automationService.toggleRule(body.ruleId, body.enabled);
      if (!rule) return sendJson(res, 404, { error: "Rule not found" });
      return sendJson(res, 200, { rule });
    }

    if (pathname === "/api/automation/run" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      return sendJson(res, 200, await automationService.runRule(body.ruleId, token));
    }

    // 14l. History, Approvals & 1-Click Rollback
    if (pathname === "/api/approvals" && req.method === "GET") {
      const status = reqUrl.searchParams.get("status") || "all";
      return sendJson(res, 200, { items: listApprovals(status) });
    }

    if (pathname === "/api/approvals/action" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const entry = getApprovalById(body.id);
      if (!entry) return sendJson(res, 404, { error: "Change record not found." });

      if (body.action === "reject") {
        const updated = await updateApprovalStatus(entry.id, { approvalStatus: "rejected" });
        return sendJson(res, 200, { item: updated });
      }

      if (body.action === "approve") {
        if (entry.entityType === "product" && entry.newMetadata) {
          const approveResult = await saleorGraphQL(
            `mutation ApproveProd($id: ID!, $input: ProductInput!) {
              productUpdate(id: $id, input: $input) { errors { field message } }
            }`,
            {
              id: entry.entityId,
              input: {
                seo: {
                  title: entry.newMetadata.seoTitle || "",
                  description: entry.newMetadata.seoDescription || "",
                },
              },
            },
            token,
          );
          if (approveResult?.productUpdate?.errors?.length) {
            return sendJson(res, 400, {
              error: approveResult.productUpdate.errors.map(error => error.message).join("; "),
            });
          }
        }
        const updated = await updateApprovalStatus(entry.id, {
          approvalStatus: "approved",
          publishingStatus: "published",
          actor: "authenticated Saleor session",
        });
        return sendJson(res, 200, { item: updated });
      }

      return sendJson(res, 400, { error: "Unknown action" });
    }

    if (pathname.startsWith("/api/approvals/rollback/") && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const id = pathname.split("/").pop();
      const entry = getApprovalById(id);
      if (!entry) return sendJson(res, 404, { error: "Change record not found." });
      if (
        entry.entityType !== "product" ||
        !entry.previousMetadata ||
        !Object.hasOwn(entry.previousMetadata, "seoTitle") ||
        !Object.hasOwn(entry.previousMetadata, "seoDescription")
      ) {
        return sendJson(res, 409, {
          error:
            "This change does not have a complete product snapshot and cannot be rolled back safely.",
        });
      }
      const currentData = await saleorGraphQL(
        `query RollbackCurrentProduct($id: ID!) {
          products(first: 1, filter: { ids: [$id] }) { edges { node { id seoTitle seoDescription metadata { key value } } } }
        }`,
        { id: entry.entityId },
        token,
      );
      const current = currentData?.products?.edges?.[0]?.node;
      if (!current) return sendJson(res, 404, { error: "Product no longer exists in Saleor." });
      const expected = entry.newMetadata || {};
      const currentMeta = Object.fromEntries(
        (current.metadata || []).map(item => [item.key, item.value]),
      );
      const previous = entry.previousMetadata;
      const seoMatchesExpected =
        (expected.seoTitle == null || current.seoTitle === expected.seoTitle) &&
        (expected.seoDescription == null || current.seoDescription === expected.seoDescription);
      const seoAlreadyRestored =
        current.seoTitle === previous.seoTitle &&
        current.seoDescription === previous.seoDescription;
      if (!seoMatchesExpected && !seoAlreadyRestored) {
        return sendJson(res, 409, {
          error:
            "Product SEO has changed since this history entry. Refresh the history before rolling back.",
        });
      }
      if (entry.publishingStatus === "published") {
        const expectedMeta = {
          seo_keywords: expected.seoKeywords,
          exam_tags: expected.examTags,
          faqs: expected.faqs,
        };
        const changedKeys = Object.entries(expectedMeta)
          .filter(([key, value]) => value != null && currentMeta[key] !== JSON.stringify(value))
          .map(([key]) => key);
        if (changedKeys.length) {
          return sendJson(res, 409, {
            error: `Product metadata changed after this history entry (${changedKeys.join(", ")}). Refresh the history before rolling back.`,
          });
        }
      }
      try {
        if (!seoAlreadyRestored) {
          const productInput = {
            seo: { title: previous.seoTitle || "", description: previous.seoDescription || "" },
          };
          if (Object.hasOwn(previous, "description"))
            productInput.description = previous.description || "";
          const rollbackProduct = await saleorGraphQL(
            `mutation RollbackProd($id: ID!, $input: ProductInput!) {
              productUpdate(id: $id, input: $input) { errors { field message } }
            }`,
            { id: entry.entityId, input: productInput },
            token,
          );
          if (rollbackProduct?.productUpdate?.errors?.length)
            throw new Error(
              rollbackProduct.productUpdate.errors.map(error => error.message).join("; "),
            );
        }

        const previousMetadataInput = ["seo_keywords", "exam_tags", "faqs"]
          .filter(key => Object.hasOwn(previous, key))
          .map(key => ({ key, value: String(previous[key] ?? "") }));
        if (previousMetadataInput.length) {
          const rollbackMetadata = await saleorGraphQL(
            `mutation RollbackProductMetadata($id: ID!, $input: [MetadataInput!]!) {
              updateMetadata(id: $id, input: $input) { errors { field message } }
            }`,
            { id: entry.entityId, input: previousMetadataInput },
            token,
          );
          if (rollbackMetadata?.updateMetadata?.errors?.length)
            throw new Error(
              rollbackMetadata.updateMetadata.errors.map(error => error.message).join("; "),
            );
        }
      } catch (error) {
        const updated = await updateApprovalStatus(entry.id, {
          publishingStatus: "partial",
          rollbackError: error.message,
        });
        return sendJson(res, 502, {
          error: `Rollback was only partially applied and can be retried: ${error.message}`,
          item: updated,
        });
      }
      const updated = await updateApprovalStatus(entry.id, {
        approvalStatus: "rolled_back",
        publishingStatus: "rolled_back",
        actor: "authenticated Saleor session",
      });
      return sendJson(res, 200, { ok: true, item: updated });
    }

    // 14m. AI SEO Growth Agent
    if (pathname === "/api/agent/analyze" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      let products = [];
      if (token) {
        const pData = await saleorGraphQL(
          `query AgentProducts { products(first: 50) { edges { node { id name slug seoTitle seoDescription media { id alt } } } } }`,
          {},
          token,
        );
        products = (pData?.products?.edges || []).map(e => e.node);
      }
      let gscPages = [];
      try {
        const g = await gscService.getPages(28);
        if (g.connected) gscPages = g.pages || [];
      } catch {
        // ignore
      }
      const report = await generateAgentDailyReport({
        products,
        gscPages,
        crawlerReport: crawlerService.getLatestReport(),
        trackedKeywords: listTrackedKeywords().keywords,
        callGeminiJson: process.env.GEMINI_API_KEY ? callGeminiJson : null,
      });
      return sendJson(res, 200, report);
    }

    // 14. Google OAuth2 ("Sign in with Google" for GSC + GA4)
    if (pathname === "/api/google/oauth/status" && req.method === "GET") {
      return sendJson(res, 200, getGoogleOAuthStatus(), corsOrigin);
    }

    if (pathname === "/api/google/oauth/start" && req.method === "GET") {
      const redirectUri = `http://${req.headers.host || `localhost:${PORT}`}/api/google/oauth/callback`;
      const authUrl = getOAuthConsentUrl(redirectUri);
      res.writeHead(302, { Location: authUrl });
      return res.end();
    }

    if (pathname === "/api/google/oauth/callback" && req.method === "GET") {
      const code = reqUrl.searchParams.get("code") || "";
      const state = reqUrl.searchParams.get("state") || "";
      const errParam = reqUrl.searchParams.get("error") || "";
      if (errParam || !code) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(`<h3>Google Sign-In failed: ${errParam || "Missing code"}</h3>`);
      }
      const redirectUri = `http://${req.headers.host || `localhost:${PORT}`}/api/google/oauth/callback`;
      const host = new URL(STOREFRONT_URL).hostname;
      const saved = await exchangeOAuthCode({ code, state, redirectUri, storefrontHost: host });
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(`<!DOCTYPE html><html><body style="font-family:sans-serif;padding:24px;text-align:center">
        <h2>Connected Google Account: ${saved.email || "Success"}</h2>
        <p>GSC Site: <b>${saved.gscSiteUrl || "Not found"}</b> | GA4 Property: <b>${saved.ga4PropertyId || "Not found"}</b></p>
        <p>You can close this window now.</p>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: "GOOGLE_OAUTH_CONNECTED", data: ${JSON.stringify(saved)} }, "*");
            setTimeout(() => window.close(), 1200);
          } else {
            setTimeout(() => { window.location.href = "/"; }, 1200);
          }
        </script>
      </body></html>`);
    }

    if (pathname === "/api/google/oauth/disconnect" && req.method === "POST") {
      return sendJson(res, 200, await disconnectGoogleOAuth(), corsOrigin);
    }

    // 14n. Settings & Backups
    if (pathname === "/api/settings" && req.method === "GET") {
      const googleOAuth = getGoogleOAuthStatus();
      return sendJson(res, 200, {
        saleorApiUrl: SALEOR_API_URL,
        storefrontUrl: STOREFRONT_URL,
        geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
        hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
        hasSerpApiKey: Boolean(process.env.SERPAPI_KEY),
        gscConnected: gscService.getStatus().connected,
        ga4Configured: Boolean(process.env.GA4_PROPERTY_ID || googleOAuth.ga4PropertyId),
        googleOAuth,
        backups: listDataBackups(),
      });
    }

    if (pathname === "/api/settings/backup" && req.method === "POST") {
      return sendJson(res, 200, await createDataBackup());
    }

    if (pathname.startsWith("/api/settings/backup/") && req.method === "POST") {
      const backupId = decodeURIComponent(pathname.slice("/api/settings/backup/".length));
      return sendJson(res, 200, await restoreDataBackup(backupId));
    }

    // 14b. Phase 3: ISBN Dual-Source Verify & Competitor SERP Benchmark
    if (pathname === "/api/books/verify" && req.method === "GET") {
      const isbn = reqUrl.searchParams.get("isbn") || "";
      return sendJson(res, 200, await verifyBookByIsbn(isbn));
    }

    if (pathname === "/api/competitors/serp" && req.method === "GET") {
      const q = reqUrl.searchParams.get("q") || "";
      return sendJson(res, 200, await fetchCompetitorSerp(q));
    }

    // 14c. Phase 2: Bulk Optimizer & Approval Queue
    if (pathname === "/api/bulk/start" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const result = await bulkQueueService.startJob({
        productIds: body.productIds || [],
        mode: body.mode || "missing_only",
        token,
      });
      return sendJson(res, 200, result);
    }

    if (pathname.startsWith("/api/bulk/status/") && req.method === "GET") {
      const jobId = pathname.split("/").pop();
      const job = bulkQueueService.getStatus(jobId);
      if (!job) return sendJson(res, 404, { error: "Job not found" });
      return sendJson(res, 200, job);
    }

    if (pathname.startsWith("/api/bulk/results/") && req.method === "GET") {
      const jobId = pathname.split("/").pop();
      const data = bulkQueueService.getResults(jobId);
      if (!data) return sendJson(res, 404, { error: "Job not found" });
      return sendJson(res, 200, data);
    }

    if (pathname.startsWith("/api/bulk/cancel/") && req.method === "POST") {
      const jobId = pathname.split("/").pop();
      return sendJson(res, 200, bulkQueueService.cancelJob(jobId));
    }

    if (pathname === "/api/bulk/approve" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const resData = await bulkQueueService.approveAndPublish({
        jobId: body.jobId,
        items: body.items || [],
        token,
      });
      return sendJson(res, 200, resData);
    }

    // 14d. Phase 4: Categories & Exam Hubs SEO
    if (pathname === "/api/categories" && req.method === "GET") {
      const token = await getAuthenticatedToken(req);
      const data = await saleorGraphQL(
        `query SeoStudioCategories {
          categories(first: 50) {
            edges {
              node {
                id
                name
                slug
                seoTitle
                seoDescription
                description
                products(first: 8) {
                  edges { node { id name slug } }
                }
              }
            }
          }
        }`,
        {},
        token,
      );
      return sendJson(res, 200, {
        categories: (data?.categories?.edges || []).map(e => ({
          ...e.node,
          topProducts: (e.node.products?.edges || []).map(p => p.node),
        })),
      });
    }

    if (pathname === "/api/categories/generate" && req.method === "POST") {
      const body = await readJsonBody(req);
      const { name = "", examType = "", topProducts = [] } = body;
      const productLinks = topProducts.map(p => `${p.name} (/products/${p.slug})`).join(", ");
      const prompt = `You are an Indian Bookstore Category SEO Expert for easytopick.in.
Generate SEO for this category/exam hub:
Category: ${name}
Exam Focus: ${examType || name}
Top Books in Category: ${productLinks || "N/A"}

Return ONLY valid JSON:
{
  "seoTitle": "50-60 chars category title ending with | EasyToPick",
  "seoDescription": "140-160 chars meta description with India delivery CTA",
  "intro": "150-250 word category intro + how to choose the right book guide",
  "faqs": [
    { "question": "Q1?", "answer": "A1" },
    { "question": "Q2?", "answer": "A2" },
    { "question": "Q3?", "answer": "A3" },
    { "question": "Q4?", "answer": "A4" },
    { "question": "Q5?", "answer": "A5" }
  ]
}`;
      try {
        const resAi = await callGeminiJson(prompt);
        if (resAi) return sendJson(res, 200, { source: `gemini (${resAi.model})`, ...resAi.data });
      } catch {
        // fallback below
      }
      return sendJson(res, 200, {
        source: "template-fallback",
        seoTitle: smartTruncate(`${name} Books Online India | EasyToPick`, 60),
        seoDescription: smartTruncate(
          `Buy latest ${name} books online in India at best price. 100% genuine editions with fast delivery & COD on EasyToPick.in.`,
          160,
        ),
        intro: `Explore curated ${name} books on EasyToPick.in. Compare latest editions, Hindi & English medium guides, and top-rated study material before ordering online.`,
        faqs: [
          {
            question: `Which are the best ${name} books available on EasyToPick.in?`,
            answer: `EasyToPick.in stocks top-selling ${name} books from leading Indian publishers with fast pan-India delivery.`,
          },
          {
            question: `Are ${name} books available in Hindi and English medium?`,
            answer: `Yes, you can find both Hindi and English medium editions where published.`,
          },
        ],
      });
    }

    if (pathname === "/api/categories/publish" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const { categoryId, seoTitle, seoDescription, description } = body;
      if (!categoryId) return sendJson(res, 400, { error: "categoryId is required." });

      const input = {
        seo: { title: seoTitle || "", description: seoDescription || "" },
        ...(description ? { description: toEditorJsDescription(description) } : {}),
      };

      const data = await saleorGraphQL(
        `mutation SeoStudioCategoryUpdate($id: ID!, $input: CategoryInput!) {
          categoryUpdate(id: $id, input: $input) {
            category { id name slug seoTitle seoDescription }
            errors { field message code }
          }
        }`,
        { id: categoryId, input },
        token,
      );
      if (data.categoryUpdate.errors?.length) {
        return sendJson(res, 400, {
          error: data.categoryUpdate.errors.map(e => `${e.field}: ${e.message}`).join("; "),
        });
      }
      return sendJson(res, 200, { success: true, category: data.categoryUpdate.category });
    }

    // 14e. Phase 4: Internal Linking, Content Quality & Image SEO
    if (pathname === "/api/linking/scan" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const prodData = await saleorGraphQL(
        `query LinkScanProducts { products(first: 50) { edges { node { id name slug category { name } } } } }`,
        {},
        token,
      );
      const products = (prodData?.products?.edges || []).map(e => e.node);
      const suggestions = scanBlogForInternalLinks({ blogHtml: body.blogHtml || "", products });
      return sendJson(res, 200, { suggestions });
    }

    if (pathname === "/api/linking/apply" && req.method === "POST") {
      const body = await readJsonBody(req);
      const result = applyInternalLinksToHtml({
        blogHtml: body.blogHtml || "",
        suggestions: Array.isArray(body.suggestions) ? body.suggestions : [],
      });
      return sendJson(res, 200, result);
    }

    if (pathname === "/api/linking/orphans" && req.method === "GET") {
      const token = await getAuthenticatedToken(req);
      const data = await saleorGraphQL(
        `query OrphanScan {
          products(first: 50) { edges { node { id name slug category { name } } } }
          blogPosts(first: 30) { edges { node { id title slug contentHtml excerpt } } }
        }`,
        {},
        token,
      );
      const products = (data?.products?.edges || []).map(e => e.node);
      const blogs = (data?.blogPosts?.edges || []).map(e => e.node);
      const orphans = detectOrphanPages({ products, blogs });
      const sampleProduct = products[0]
        ? suggestRelatedForProduct({ product: products[0], allProducts: products, allBlogs: blogs })
        : { relatedBlogs: [], relatedProducts: [] };
      return sendJson(res, 200, { ...orphans, sampleRelated: sampleProduct });
    }

    if (pathname === "/api/quality/check" && req.method === "POST") {
      const body = await readJsonBody(req);
      return sendJson(res, 200, analyzeContentQuality(body));
    }

    if (pathname === "/api/images/audit" && req.method === "GET") {
      const token = await getAuthenticatedToken(req);
      const prodData = await saleorGraphQL(
        `query ImageAuditProducts {
          products(first: 40) {
            edges {
              node {
                id
                name
                media { id url alt }
                attributes { attribute { name slug } values { name } }
              }
            }
          }
        }`,
        {},
        token,
      );
      const products = (prodData?.products?.edges || []).map(e => e.node);
      const issues = await auditProductImages(products);
      return sendJson(res, 200, { issues });
    }

    if (pathname === "/api/images/publish-alt" && req.method === "POST") {
      const token = await getAuthenticatedToken(req);
      const body = await readJsonBody(req);
      const items = Array.isArray(body.items) ? body.items : [];
      const updated = [];
      const errors = [];

      for (const item of items) {
        try {
          const resData = await saleorGraphQL(
            `mutation SeoStudioUpdateMediaAlt($id: ID!, $input: ProductMediaUpdateInput!) {
              productMediaUpdate(id: $id, input: $input) {
                media { id alt }
                errors { field message code }
              }
            }`,
            { id: item.mediaId, input: { alt: item.alt } },
            token,
          );
          if (resData.productMediaUpdate.errors?.length) {
            errors.push({
              mediaId: item.mediaId,
              error: resData.productMediaUpdate.errors[0].message,
            });
          } else {
            updated.push(item.mediaId);
          }
        } catch (err) {
          errors.push({ mediaId: item.mediaId, error: err.message });
        }
      }
      return sendJson(res, 200, { updatedCount: updated.length, updated, errors });
    }

    // 15. Storefront Sync (Revalidate + IndexNow)
    if (pathname === "/api/storefront/sync" && req.method === "POST") {
      const body = await readJsonBody(req);
      const slug = body.slug || "";
      const productUrl = slug ? `${STOREFRONT_CHANNEL_BASE}/products/${slug}` : STOREFRONT_CHANNEL_BASE;
      const syncResults = { revalidate: null, indexnow: null, productUrl };

      try {
        const revPath = slug
          ? `${STOREFRONT_CHANNEL ? `/${STOREFRONT_CHANNEL}` : ""}/products/${slug}`
          : "/";
        const revRes = await httpRequest(`${STOREFRONT_URL}/api/revalidate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(process.env.REVALIDATE_SECRET
              ? { "x-revalidate-secret": process.env.REVALIDATE_SECRET }
              : {}),
          },
          body: JSON.stringify({ path: revPath, slug }),
          timeoutMs: 8000,
        });
        syncResults.revalidate = {
          ok: revRes.status >= 200 && revRes.status < 300,
          status: revRes.status,
        };
      } catch (err) {
        syncResults.revalidate = { ok: false, error: err.message };
      }

      try {
        const idxRes = await httpRequest(`${STOREFRONT_URL}/api/indexnow`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(process.env.INDEXNOW_KEY ? { "x-indexnow-key": process.env.INDEXNOW_KEY } : {}),
          },
          body: JSON.stringify({ urls: [productUrl] }),
          timeoutMs: 8000,
        });
        syncResults.indexnow = {
          ok: idxRes.status >= 200 && idxRes.status < 300,
          status: idxRes.status,
        };
      } catch (err) {
        syncResults.indexnow = { ok: false, error: err.message };
      }

      return sendJson(res, 200, syncResults);
    }

    if (pathname.startsWith("/api/")) {
      return sendJson(
        res,
        404,
        { error: `API route not found: ${req.method} ${pathname}` },
        corsOrigin,
      );
    }

    // Static files fallback
    return serveStaticFile(pathname, res);
  } catch (err) {
    logEvent("error", "Unhandled API error", { pathname, error: err.message });
    return sendJson(res, 500, { error: err.message || "Internal Server Error" }, corsOrigin);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n🚀 SEO & Trend Studio running at http://${HOST}:${PORT}`);
  console.log(`   Saleor API:     ${SALEOR_API_URL}`);
  console.log(`   Storefront URL: ${STOREFRONT_URL}\n`);
});
