/**
 * Main Controller for SEO & Trend Studio (easytopick.in)
 */

import { api } from "./api.js";
import {
  calculateSeoScore,
  extractPlainTextFromEditorJs,
  matchesAuditFilter,
  parseJsonMeta,
  scoreProduct,
} from "./audit.js";
import { createBlogStudioController } from "./blogStudio.js";
import { createBulkTabController } from "./bulkTab.js";
import { createCategoryTabController } from "./categoryTab.js";
import {
  buildBookProductJsonLd,
  buildFaqJsonLd,
  renderBlogIdeas,
  renderFaqList,
  validateJsonLdSuite,
} from "./generator.js";
import { createGscTabController } from "./gscTab.js";
import { createPlatformTabsController } from "./platformTabs.js";
import { createToolsTabController } from "./toolsTab.js";
import {
  escapeHtml,
  renderAutocompleteChips,
  renderSelectedKeywords,
  renderStorefrontSearches,
  renderTrendsData,
} from "./trends.js";

const state = {
  health: null,
  products: [],
  selectedProduct: null,
  auditFilter: "all",
  kwCategory: "all",
  autocompleteSuggestions: [],
  trendsData: null,
  selectedKeywords: [],
  competitors: [],
  indexStatusById: {},
  faqs: [],
  blogs: [],
  lastPdpProvenance: null,
  bookInputSources: {},
};

const $ = id => document.getElementById(id);
let blogStudio = null;
let gscTab = null;
let bulkTab = null;
let categoryTab = null;
let toolsTab = null;
let platformTabs = null;

function showToast(message, type = "info") {
  const container = $("toastContainer");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", type === "error" ? "assertive" : "polite");
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

async function copyToClipboard(text, successMsg = "Copied to clipboard!") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg, "success");
  } catch {
    showToast("Could not copy automatically.", "error");
  }
}

// ---------------------------------------------------------------------------
// Health & Auth
// ---------------------------------------------------------------------------
async function loadHealth() {
  try {
    const h = await api.health();
    state.health = h;

    const session = await api.authSession();
    const hasToken = Boolean(session.authenticated);
    const saleorEl = $("statusSaleor");
    saleorEl.textContent = hasToken ? "Saleor: Connected" : "Saleor: Not Connected";
    saleorEl.className = `pill ${hasToken ? "pill-ok" : "pill-warn"}`;
    $("btnLogout").classList.toggle("hidden", !hasToken);

    const aiEl = $("statusAi");
    if (h.hasGeminiKey) {
      aiEl.textContent = `AI: Gemini (${h.geminiModel || "gemini-3.5-flash-lite"})`;
      aiEl.className = "pill pill-ok";
    } else if (h.hasOpenAiKey) {
      aiEl.textContent = "AI: OpenAI";
      aiEl.className = "pill pill-ok";
    } else {
      aiEl.textContent = "AI: Smart Template";
      aiEl.className = "pill pill-warn";
    }

    const trendsEl = $("statusTrends");
    trendsEl.textContent = h.hasSerpApiKey ? "Trends: SerpApi (IN)" : "Trends: Autocomplete (IN)";
    trendsEl.className = `pill ${h.hasSerpApiKey ? "pill-ok" : "pill-neutral"}`;

    if (h.hasStaffEnvCredentials) {
      $("envAuthNotice").classList.remove("hidden");
    }

    if (hasToken) {
      await loadProducts();
    }
  } catch (err) {
    showToast(`Backend health check failed: ${err.message}`, "error");
  }
}

function openAuthModal() {
  $("authModal").classList.remove("hidden");
}

function closeAuthModal() {
  $("authModal").classList.add("hidden");
}

async function handleLogin(useEnv = false) {
  const btn = useEnv ? $("btnLoginEnv") : $("btnLoginSubmit");
  btn.disabled = true;
  try {
    const payload = useEnv
      ? { useEnv: true }
      : { email: $("authEmail").value.trim(), password: $("authPassword").value };
    const data = await api.login(payload);
    closeAuthModal();
    showToast(`Logged in as ${data.user?.email || "Staff"}`, "success");
    await loadHealth();
  } catch (err) {
    showToast(`Login failed: ${err.message}`, "error");
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Products & Audit List
// ---------------------------------------------------------------------------
async function loadProducts() {
  const listEl = $("productList");
  listEl.innerHTML = `<div class="empty-state">Loading products from Saleor...</div>`;
  try {
    const search = $("productSearchInput").value.trim();
    const data = await api.getProducts(search, 50);
    state.products = data.products || [];
    renderProductList();
    bulkTab?.refreshList();
    platformTabs?.renderOverview();
  } catch (err) {
    listEl.innerHTML = `<div class="empty-state">Error: ${escapeHtml(err.message)}</div>`;
    showToast(`Failed to load products: ${err.message}`, "error");
  }
}

function renderProductList() {
  const listEl = $("productList");
  const filtered = state.products.filter(p => matchesAuditFilter(p, state.auditFilter));

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-state">No products match this filter.</div>`;
    return;
  }

  listEl.innerHTML = "";
  filtered.forEach(product => {
    const score = scoreProduct(product);
    const scoreClass = score >= 75 ? "score-high" : score >= 45 ? "score-mid" : "score-low";
    const isActive = state.selectedProduct?.id === product.id;

    const idxInfo = state.indexStatusById[product.id];
    const idxBadge =
      idxInfo?.indexed === true
        ? `<span class="pill pill-ok" style="padding:2px 6px;font-size:10px">G:✓</span>`
        : idxInfo?.indexed === false
          ? `<span class="pill pill-warn" style="padding:2px 6px;font-size:10px">G:✗</span>`
          : "";

    const item = document.createElement("div");
    item.className = `product-item${isActive ? " active" : ""}`;
    item.innerHTML = `
      <img class="product-thumb" src="${escapeHtml(product.thumbnail?.url || "")}" alt="" />
      <div class="product-info">
        <div class="product-name">${escapeHtml(product.name)}</div>
        <div class="product-sub">${escapeHtml(product.category?.name || "Uncategorized")} • /${escapeHtml(
          product.slug,
        )}</div>
      </div>
      ${idxBadge}
      <span class="score-badge ${scoreClass}">${score}</span>
    `;
    item.addEventListener("click", () => selectProduct(product));
    listEl.appendChild(item);
  });
}

function getAttributeValue(product, slugHints) {
  for (const attr of product.attributes || []) {
    const slug = (attr.attribute?.slug || "").toLowerCase();
    const name = (attr.attribute?.name || "").toLowerCase();
    if (slugHints.some(h => slug.includes(h) || name.includes(h))) {
      return (attr.values || []).map(v => v.name).join(", ");
    }
  }
  return "";
}

async function selectProduct(product) {
  state.selectedProduct = product;
  state.bookInputSources = {
    bookTitle: "Saleor catalog",
    author: "Saleor catalog",
    edition: "Saleor catalog",
    isbn: "Saleor catalog",
    publisher: "Saleor catalog",
    price: "Saleor catalog pricing",
  };
  renderProductList();

  $("ctxBookTitle").value = product.name || "";
  $("ctxAuthor").value = getAttributeValue(product, ["author", "writer", "publisher"]);
  $("ctxEdition").value = getAttributeValue(product, ["edition", "binding", "format", "language"]);
  $("ctxIsbn").value = getAttributeValue(product, ["isbn"]);
  $("ctxPublisher").value = getAttributeValue(product, ["publisher"]);
  $("isbnVerifyStatus").textContent = "";
  const price = product.defaultVariant?.pricing?.price?.gross?.amount;
  $("ctxPrice").value = price != null ? String(price) : "";

  $("editSeoTitle").value = product.seoTitle || "";
  $("editSeoDesc").value = product.seoDescription || "";
  $("editHighlights").value = extractPlainTextFromEditorJs(product.description);

  const savedTags = parseJsonMeta(product.metaMap?.exam_tags, []);
  $("editExamTags").value = savedTags.join(", ");

  state.faqs = parseJsonMeta(product.metaMap?.faqs, []);
  state.selectedKeywords = parseJsonMeta(product.metaMap?.seo_keywords, []);
  state.blogs = [];

  const storefrontBase = state.health?.storefrontChannelBase || "https://easytopick.in/india";
  $("btnPreviewStorefront").href = `${storefrontBase}/products/${product.slug}`;
  $("activeContextLabel").textContent = `Selected PDP: /india/products/${product.slug}`;

  renderFaqEditor();
  renderSelectedKwTray();
  renderBlogIdeas($("blogIdeasContainer"), state.blogs, copyToClipboard, blog =>
    blogStudio?.openWithIdea(blog),
  );
  updateSerpAndScore();

  await Promise.all([exploreKeyword(product.name), checkProductIndexStatus(product)]);
}

async function checkProductIndexStatus(product, refresh = false) {
  if (!product?.slug) return;
  const badge = $("googleIndexBadge");
  const details = $("googleIndexDetails");
  badge.textContent = "Checking...";
  badge.className = "pill pill-neutral";
  details.textContent = `Checking Google index status for /products/${product.slug}...`;
  $("btnRecheckIndex").disabled = false;
  $("btnPingIndexNow").disabled = false;

  try {
    const res = await api.gscInspect(product.slug, refresh);
    state.indexStatusById[product.id] = res;
    renderProductList();

    $("btnGoogleSiteSearch").href = res.googleSiteSearchUrl;

    if (res.indexed === true) {
      badge.textContent = "Indexed ✅";
      badge.className = "pill pill-ok";
    } else if (res.indexed === false) {
      badge.textContent = "Not Indexed ❌";
      badge.className = "pill pill-warn";
    } else {
      badge.textContent = res.hasNoindex ? "Noindex Blocked ❌" : "Check / Connect GSC";
      badge.className = `pill ${res.hasNoindex ? "pill-warn" : "pill-neutral"}`;
    }

    const crawlNote = res.lastCrawlTime
      ? ` • Last crawled: ${new Date(res.lastCrawlTime).toLocaleDateString("en-IN")}`
      : "";
    details.textContent = `${res.coverageState || "Checked"}${crawlNote}`;
  } catch (err) {
    badge.textContent = "Check Failed";
    badge.className = "pill pill-warn";
    details.textContent = err.message;
  }
}

// ---------------------------------------------------------------------------
// Keyword & Trends Explorer
// ---------------------------------------------------------------------------
async function exploreKeyword(query) {
  const clean = query.trim();
  if (!clean) {
    showToast("Enter a book name or keyword first.", "error");
    return;
  }

  $("activeContextLabel").textContent = `Exploring India trends for: "${clean}"`;
  $("btnGoogleTrendsLink").href =
    `https://trends.google.com/trends/explore?geo=IN&q=${encodeURIComponent(clean)}`;
  $("autocompleteContainer").innerHTML =
    `<span class="muted-text">Fetching India suggestions...</span>`;
  $("trendsContainer").innerHTML =
    `<span class="muted-text">Fetching Google Trends (geo=IN)...</span>`;

  try {
    const [autoRes, trendsRes] = await Promise.all([
      api.getAutocomplete(clean),
      api.getTrends(clean),
    ]);

    state.autocompleteSuggestions = autoRes.suggestions || [];
    state.trendsData = trendsRes;

    renderAutocomplete();
    renderTrends();
  } catch (err) {
    showToast(`Trends lookup failed: ${err.message}`, "error");
  }
}

function toggleKeyword(kw) {
  const idx = state.selectedKeywords.findIndex(k => k.toLowerCase() === kw.toLowerCase());
  if (idx >= 0) {
    state.selectedKeywords.splice(idx, 1);
  } else {
    state.selectedKeywords.push(kw);
  }
  renderSelectedKwTray();
  renderAutocomplete();
  renderTrends();
}

function renderSelectedKwTray() {
  renderSelectedKeywords(
    $("selectedKeywordsTray"),
    $("selectedCount"),
    state.selectedKeywords,
    toggleKeyword,
  );
}

function renderAutocomplete() {
  renderAutocompleteChips(
    $("autocompleteContainer"),
    state.autocompleteSuggestions,
    state.kwCategory,
    state.selectedKeywords,
    toggleKeyword,
  );
}

function renderTrends() {
  if (!state.trendsData) return;
  renderTrendsData(
    $("trendsContainer"),
    $("trendsSourceBadge"),
    state.trendsData,
    state.selectedKeywords,
    toggleKeyword,
  );
}

async function loadStorefrontSearches() {
  $("storefrontSearchesContainer").innerHTML = `<span class="muted-text">Loading...</span>`;
  try {
    const data = await api.getStorefrontSearches();
    renderStorefrontSearches($("storefrontSearchesContainer"), data, term => {
      $("customKeywordInput").value = term;
      $("ctxBookTitle").value = term;
      exploreKeyword(term);
    });
  } catch (err) {
    $("storefrontSearchesContainer").innerHTML = `<span class="muted-text">${escapeHtml(
      err.message,
    )}</span>`;
  }
}

// ---------------------------------------------------------------------------
// AI Generation, SERP Preview & SEO Score
// ---------------------------------------------------------------------------
async function handleGenerateAI() {
  const bookTitle = $("ctxBookTitle").value.trim() || $("customKeywordInput").value.trim();
  if (!bookTitle) {
    showToast("Select a product or enter a Book / Target Title first.", "error");
    return;
  }

  const btn = $("btnGenerateAI");
  btn.disabled = true;
  btn.textContent = "Generating...";

  try {
    const res = await api.generateSeoAndBlogs({
      bookTitle,
      author: $("ctxAuthor").value.trim(),
      edition: $("ctxEdition").value.trim(),
      category: state.selectedProduct?.category?.name || "Books",
      price: $("ctxPrice").value.trim(),
      isbn: $("ctxIsbn").value.trim(),
      publisher: $("ctxPublisher").value.trim(),
      slug: state.selectedProduct?.slug || "",
      keywords: state.selectedKeywords,
      competitors: state.competitors,
      fieldSources: state.bookInputSources,
    });

    $("editSeoTitle").value = res.seoTitle || "";
    $("editSeoDesc").value = res.seoDescription || "";
    $("editExamTags").value = (res.examTags || []).join(", ");
    $("editHighlights").value = res.highlights || "";
    state.faqs = res.faqs || [];
    state.blogs = res.blogs || [];

    const provenance = res.provenance || {};
    state.lastPdpProvenance = provenance;
    const generationInfo = $("aiGenerationInfo");
    generationInfo.classList.remove("hidden");
    const validationErrors = res.validation?.errors || [];
    const inputSources = Object.entries(provenance.fieldSources || {})
      .map(([field, source]) => `${field}: ${source}`)
      .join("; ");
    generationInfo.textContent = `Draft source: ${provenance.provider || res.source || "unknown"} · Prompt ${provenance.promptVersion || "unknown"} · Inputs supplied: ${(provenance.inputFieldsProvided || []).join(", ") || "none"}${inputSources ? ` · Sources: ${inputSources}` : ""}. Inputs and generated claims have not been independently verified.${validationErrors.length ? ` Review: ${validationErrors.join("; ")}` : " Output checks passed."}`;

    renderFaqEditor();
    renderBlogIdeas($("blogIdeasContainer"), state.blogs, copyToClipboard, blog =>
      blogStudio?.openWithIdea(blog),
    );
    updateSerpAndScore();
    if (res.aiWarning) {
      showToast(res.aiWarning, "error");
    } else {
      showToast(`Generated drafts via ${res.source}`, "success");
    }
  } catch (err) {
    showToast(`Generation failed: ${err.message}`, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "✨ Generate SEO & Blogs";
  }
}

function renderFaqEditor() {
  renderFaqList($("faqListContainer"), state.faqs, (nextFaqs, opts = {}) => {
    state.faqs = nextFaqs;
    if (!opts.skipRender) renderFaqEditor();
    updateSerpAndScore();
  });
}

function updateSerpAndScore() {
  const seoTitle = $("editSeoTitle").value;
  const seoDescription = $("editSeoDesc").value;
  const description = $("editHighlights").value;
  const examTags = $("editExamTags")
    .value.split(",")
    .map(t => t.trim())
    .filter(Boolean);

  // Counters
  const tLen = seoTitle.trim().length;
  const tCounter = $("seoTitleCounter");
  tCounter.textContent = `${tLen} chars`;
  tCounter.className = `char-counter ${tLen >= 45 && tLen <= 65 ? "good" : tLen > 0 ? "warn" : ""}`;

  const dLen = seoDescription.trim().length;
  const dCounter = $("seoDescCounter");
  dCounter.textContent = `${dLen} chars`;
  dCounter.className = `char-counter ${dLen >= 130 && dLen <= 165 ? "good" : dLen > 0 ? "warn" : ""}`;

  // SERP Preview
  const storefrontBase = state.health?.storefrontChannelBase || "https://easytopick.in/india";
  const slug =
    state.selectedProduct?.slug ||
    $("ctxBookTitle")
      .value.trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-") ||
    "book-slug";
  $("serpUrl").textContent = `${storefrontBase}/products/${slug}`;
  $("serpTitle").textContent =
    seoTitle.trim() || `${$("ctxBookTitle").value || "Book Title"} | EasyToPick`;
  $("serpDesc").textContent =
    seoDescription.trim() || "Meta description preview will appear here as you type...";

  // Score
  const { score, checks } = calculateSeoScore({
    seoTitle,
    seoDescription,
    description,
    examTags,
    faqs: state.faqs,
    primaryKeyword: $("ctxBookTitle").value.trim(),
  });

  $("seoScoreValue").textContent = String(score);
  const circle = $("seoScoreCircle");
  circle.className = `score-circle ${score >= 75 ? "high" : score >= 45 ? "mid" : "low"}`;

  $("seoScoreSummary").textContent =
    score >= 80
      ? "Great! Ready to publish to easytopick.in."
      : score >= 50
        ? "Decent, but a few SEO fields can be improved."
        : "Needs optimization — use AI Generate or fill missing fields.";

  const list = $("seoChecklist");
  list.innerHTML = "";
  checks.forEach(c => {
    const li = document.createElement("li");
    li.className = c.pass ? "pass" : "fail";
    li.textContent = `${c.pass ? "✓" : "✗"} ${c.label}`;
    list.appendChild(li);
  });
}

// ---------------------------------------------------------------------------
// 1-Click Publish to Saleor & Storefront Sync
// ---------------------------------------------------------------------------
async function handlePublish() {
  if (!state.selectedProduct) {
    showToast("Select a Saleor product on the left panel to publish.", "error");
    return;
  }

  const btn = $("btnPublishSaleor");
  btn.disabled = true;
  btn.textContent = "Publishing...";

  try {
    const examTags = $("editExamTags")
      .value.split(",")
      .map(t => t.trim())
      .filter(Boolean);

    await api.publishProduct({
      productId: state.selectedProduct.id,
      seoTitle: $("editSeoTitle").value.trim(),
      seoDescription: $("editSeoDesc").value.trim(),
      description: $("editHighlights").value.trim(),
      seoKeywords: state.selectedKeywords,
      examTags,
      faqs: state.faqs.filter(f => f.question?.trim() && f.answer?.trim()),
      previousMetadata: {
        seoTitle: state.selectedProduct.seoTitle || "",
        seoDescription: state.selectedProduct.seoDescription || "",
        description: state.selectedProduct.description || "",
        seo_keywords: state.selectedProduct.metaMap?.seo_keywords ?? "[]",
        exam_tags: state.selectedProduct.metaMap?.exam_tags ?? "[]",
        faqs: state.selectedProduct.metaMap?.faqs ?? "[]",
      },
      provenance: state.lastPdpProvenance || null,
    });

    const syncRes = await api.syncStorefront(state.selectedProduct.slug);
    const revOk = syncRes.revalidate?.ok ? "Revalidated" : "Revalidate skipped";
    const idxOk = syncRes.indexnow?.ok ? "IndexNow pinged" : "IndexNow skipped";

    showToast(`Published to Saleor! (${revOk} • ${idxOk})`, "success");
    await loadProducts();
  } catch (err) {
    showToast(`Publish failed: ${err.message}`, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Apply & Publish to easytopick.in";
  }
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------
function initEvents() {
  $("btnOpenAuth").addEventListener("click", openAuthModal);
  $("btnCloseAuth").addEventListener("click", closeAuthModal);
  $("authModalBackdrop").addEventListener("click", closeAuthModal);
  $("btnLoginSubmit").addEventListener("click", () => handleLogin(false));
  $("btnLoginEnv").addEventListener("click", () => handleLogin(true));
  $("btnSaveToken").addEventListener("click", async () => {
    const token = $("authTokenInput").value.trim();
    if (!token) return;
    try {
      await api.useSaleorToken(token);
      $("authTokenInput").value = "";
      closeAuthModal();
      await loadHealth();
    } catch (err) {
      showToast(`Saleor token rejected: ${err.message}`, "error");
    }
  });
  $("btnLogout").addEventListener("click", async () => {
    try {
      await api.logout();
      state.products = [];
      renderProductList();
      await loadHealth();
      showToast("Saleor session ended.", "success");
    } catch (err) {
      showToast(`Logout failed: ${err.message}`, "error");
    }
  });
  [
    ["ctxBookTitle", "bookTitle"],
    ["ctxAuthor", "author"],
    ["ctxEdition", "edition"],
    ["ctxIsbn", "isbn"],
    ["ctxPublisher", "publisher"],
    ["ctxPrice", "price"],
  ].forEach(([id, field]) => {
    $(id).addEventListener("input", () => {
      state.bookInputSources[field] = "Manual input";
    });
  });

  $("btnExploreCustom").addEventListener("click", () => {
    const q = $("customKeywordInput").value.trim();
    if (!q) return;
    state.selectedProduct = null;
    state.bookInputSources = { bookTitle: "Manual input" };
    $("ctxBookTitle").value = q;
    renderProductList();
    exploreKeyword(q);
    updateSerpAndScore();
  });

  $("customKeywordInput").addEventListener("keydown", e => {
    if (e.key === "Enter") $("btnExploreCustom").click();
  });

  $("btnRefreshProducts").addEventListener("click", loadProducts);
  $("productSearchInput").addEventListener("keydown", e => {
    if (e.key === "Enter") loadProducts();
  });

  $("auditFilterPills").addEventListener("click", e => {
    const btn = e.target.closest(".filter-pill");
    if (!btn) return;
    document
      .querySelectorAll("#auditFilterPills .filter-pill")
      .forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.auditFilter = btn.dataset.filter;
    renderProductList();
  });

  $("kwCategoryPills").addEventListener("click", e => {
    const btn = e.target.closest(".filter-pill");
    if (!btn) return;
    document
      .querySelectorAll("#kwCategoryPills .filter-pill")
      .forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.kwCategory = btn.dataset.kwcat;
    renderAutocomplete();
  });

  $("btnSelectTopKw").addEventListener("click", () => {
    state.autocompleteSuggestions.slice(0, 6).forEach(item => {
      if (!state.selectedKeywords.some(k => k.toLowerCase() === item.keyword.toLowerCase())) {
        state.selectedKeywords.push(item.keyword);
      }
    });
    renderSelectedKwTray();
    renderAutocomplete();
  });

  $("btnClearSelectedKw").addEventListener("click", () => {
    state.selectedKeywords = [];
    renderSelectedKwTray();
    renderAutocomplete();
    renderTrends();
  });

  $("btnCopySelectedKw").addEventListener("click", () => {
    if (state.selectedKeywords.length === 0) return;
    copyToClipboard(state.selectedKeywords.join(", "), "Selected keywords copied!");
  });

  $("btnLoadStorefrontSearches").addEventListener("click", loadStorefrontSearches);
  $("btnGenerateAI").addEventListener("click", handleGenerateAI);

  $("btnAddFaq").addEventListener("click", () => {
    state.faqs.push({ question: "", answer: "" });
    renderFaqEditor();
  });

  $("btnCopyFaqSchema").addEventListener("click", () => {
    copyToClipboard(buildFaqJsonLd(state.faqs), "FAQPage JSON-LD copied!");
  });

  $("btnCopyBookSchema").addEventListener("click", () => {
    const jsonLd = buildBookProductJsonLd({
      bookTitle: $("ctxBookTitle").value.trim(),
      author: $("ctxAuthor").value.trim(),
      publisher: $("ctxPublisher").value.trim(),
      edition: $("ctxEdition").value.trim(),
      isbn: $("ctxIsbn").value.trim(),
      price: $("ctxPrice").value.trim(),
      slug: state.selectedProduct?.slug || "",
      categoryName: state.selectedProduct?.category?.name || "Books",
      seoDescription: $("editSeoDesc").value.trim(),
      thumbnailUrl: state.selectedProduct?.thumbnail?.url || "",
      faqs: state.faqs,
      storefrontUrl: state.health?.storefrontUrl || "https://easytopick.in",
    });
    copyToClipboard(jsonLd, "Full JSON-LD Suite copied!");
  });

  $("btnValidateSchema").addEventListener("click", () => {
    const warnings = validateJsonLdSuite({
      bookTitle: $("ctxBookTitle").value.trim(),
      price: $("ctxPrice").value.trim(),
      seoDescription: $("editSeoDesc").value.trim(),
      isbn: $("ctxIsbn").value.trim(),
    });
    if (warnings.length === 0) {
      showToast("JSON-LD Schema valid! All required fields present.", "success");
    } else {
      showToast(`Schema Warnings: ${warnings.join(" • ")}`, "error");
    }
  });

  $("btnVerifyIsbn").addEventListener("click", async () => {
    const isbn = $("ctxIsbn").value.trim();
    if (!isbn) {
      showToast("Enter a 10 or 13 digit ISBN first.", "error");
      return;
    }
    const btn = $("btnVerifyIsbn");
    btn.disabled = true;
    try {
      const res = await api.verifyIsbn(isbn);
      if (!res.found) {
        $("isbnVerifyStatus").textContent =
          "No matching book found on Google Books or Open Library.";
        return;
      }
      const m = res.merged;
      const isbnSource = `ISBN cross-check (${res.sources.join(" + ")}; ${res.confidenceScore}% confidence)`;
      state.bookInputSources = {
        ...state.bookInputSources,
        bookTitle: isbnSource,
        author: isbnSource,
        edition: isbnSource,
        publisher: isbnSource,
      };
      if (m.title && !$("ctxBookTitle").value.trim()) $("ctxBookTitle").value = m.title;
      if (m.author) $("ctxAuthor").value = m.author;
      if (m.binding || m.publishedDate) {
        $("ctxEdition").value = [m.publishedDate?.slice(0, 4), m.binding].filter(Boolean).join(" ");
      }
      if (m.publisher || m.pages) {
        $("ctxPublisher").value = [m.publisher, m.pages ? `${m.pages} pages` : ""]
          .filter(Boolean)
          .join(" • ");
      }
      const conflictNote =
        res.conflicts.length > 0
          ? ` | Conflicts: ${res.conflicts.map(c => c.label).join(", ")}`
          : "";
      $("isbnVerifyStatus").textContent = `Verified (${res.sources.join(" + ")}) • Confidence: ${
        res.confidenceScore
      }%${conflictNote}`;
      updateSerpAndScore();
      showToast(`ISBN verified (${res.confidenceScore}% confidence)`, "success");
    } catch (err) {
      showToast(`ISBN verify failed: ${err.message}`, "error");
    } finally {
      btn.disabled = false;
    }
  });

  // AI Keyword Clusters (Gemini)
  $("btnGenerateAiKeywords").addEventListener("click", async () => {
    const bookTitle = $("ctxBookTitle").value.trim() || $("customKeywordInput").value.trim();
    if (!bookTitle) {
      showToast("Select a product or enter a book keyword first.", "error");
      return;
    }
    const btn = $("btnGenerateAiKeywords");
    const container = $("aiKeywordsContainer");
    btn.disabled = true;
    btn.textContent = "Thinking...";
    container.innerHTML = `<span class="muted-text">Generating India keyword clusters with Gemini...</span>`;
    try {
      const res = await api.generateAiKeywords({
        bookTitle,
        category: state.selectedProduct?.category?.name || "Books",
        existingSuggestions: state.autocompleteSuggestions.map(s => s.keyword),
      });
      container.innerHTML = "";
      const groups = [
        ["High-Intent Buyer Keywords", res.buyerKeywords],
        ["Hindi / Hinglish Queries", res.hindiHinglishKeywords],
        ["Exam & Syllabus Angles", res.examAngles],
        ["Quick-Win Questions (FAQ/Blog)", res.quickWinQuestions],
      ];
      groups.forEach(([label, list]) => {
        if (!Array.isArray(list) || list.length === 0) return;
        const h = document.createElement("div");
        h.className = "field-label";
        h.textContent = label;
        container.appendChild(h);

        const wrap = document.createElement("div");
        wrap.className = "chip-container";
        list.forEach(kw => {
          const chip = document.createElement("button");
          chip.type = "button";
          const isSel = state.selectedKeywords.some(k => k.toLowerCase() === kw.toLowerCase());
          chip.className = `kw-chip${isSel ? " selected" : ""}`;
          chip.textContent = kw;
          chip.addEventListener("click", () => {
            toggleKeyword(kw);
            chip.classList.toggle("selected");
          });
          wrap.appendChild(chip);
        });
        container.appendChild(wrap);
      });
      if (res.aiWarning) showToast(res.aiWarning, "error");
    } catch (err) {
      container.innerHTML = `<span class="muted-text">${escapeHtml(err.message)}</span>`;
      showToast(`AI Keywords failed: ${err.message}`, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "🤖 Get AI Keywords";
    }
  });

  // Real-Time Competitor SERP & Price Benchmark
  $("btnAnalyzeCompetitors").addEventListener("click", async () => {
    const q = $("ctxBookTitle").value.trim() || $("customKeywordInput").value.trim();
    if (!q) {
      showToast("Select a product or enter a book keyword first.", "error");
      return;
    }
    const btn = $("btnAnalyzeCompetitors");
    const container = $("competitorContainer");
    btn.disabled = true;
    btn.textContent = "Scanning...";
    container.innerHTML = `<span class="muted-text">Scanning India SERP competitors...</span>`;
    try {
      const res = await api.getCompetitorSerp(q);
      state.competitors = res.competitors || [];
      container.innerHTML = "";
      if (res.priceRangeInr) {
        const range = document.createElement("div");
        range.className = "pill pill-ok";
        range.textContent = `Market Price Range: ₹${res.priceRangeInr.min} – ₹${res.priceRangeInr.max} (${res.source})`;
        container.appendChild(range);
      }
      if (state.competitors.length === 0) {
        container.innerHTML = `<span class="muted-text">No competitor SERP results returned (${escapeHtml(
          res.source,
        )}).</span>`;
        return;
      }
      state.competitors.forEach(c => {
        const row = document.createElement("div");
        row.className = "faq-item";
        row.innerHTML = `
          <div><strong>[${escapeHtml(c.domain)}]</strong> ${escapeHtml(c.title)}</div>
          <div class="muted-text">${c.priceInr ? `Detected Price: ₹${c.priceInr}` : "Price not in snippet"}</div>
        `;
        container.appendChild(row);
      });
      showToast(`Loaded ${state.competitors.length} competitors for AI benchmark`, "success");
    } catch (err) {
      container.innerHTML = `<span class="muted-text">${escapeHtml(err.message)}</span>`;
    } finally {
      btn.disabled = false;
      btn.textContent = "🔍 Analyze Top SERP";
    }
  });

  ["editSeoTitle", "editSeoDesc", "editExamTags", "editHighlights", "ctxBookTitle"].forEach(id => {
    $(id).addEventListener("input", updateSerpAndScore);
  });

  $("btnPublishSaleor").addEventListener("click", handlePublish);

  $("btnRecheckIndex").addEventListener("click", () => {
    if (state.selectedProduct) checkProductIndexStatus(state.selectedProduct, true);
  });

  $("btnPingIndexNow").addEventListener("click", async () => {
    if (!state.selectedProduct?.slug) return;
    try {
      const res = await api.syncStorefront(state.selectedProduct.slug);
      showToast(
        res.indexnow?.ok
          ? "IndexNow pinged for Google/Bing indexing!"
          : `IndexNow response: ${res.indexnow?.error || res.indexnow?.status || "Not configured"}`,
        res.indexnow?.ok ? "success" : "info",
      );
    } catch (err) {
      showToast(`IndexNow failed: ${err.message}`, "error");
    }
  });

  // Sidebar Navigation & Dark/Light Theme Toggle
  const savedTheme = localStorage.getItem("seo_studio_theme") || "light";
  if (savedTheme === "dark") document.documentElement.setAttribute("data-theme", "dark");

  $("btnThemeToggle").addEventListener("click", () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const next = isDark ? "light" : "dark";
    if (next === "dark") document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    localStorage.setItem("seo_studio_theme", next);
  });

  const ALL_VIEWS = [
    "viewOverview",
    "viewPdpStudio",
    "viewBlogStudio",
    "viewGscStudio",
    "viewBulkStudio",
    "viewCategoryStudio",
    "viewToolsStudio",
    "viewRankings",
    "viewTrendRadar",
    "viewCompetitors",
    "viewCrawler",
    "viewAnalytics",
    "viewAutomation",
    "viewApprovals",
    "viewSettings",
  ];

  function activateView(viewId, navBtn = null) {
    ALL_VIEWS.forEach(id => $(id)?.classList.toggle("hidden", id !== viewId));
    document.querySelectorAll(".sidebar .nav-item").forEach(btn => {
      const match = navBtn ? btn === navBtn : btn.dataset.view === viewId;
      btn.classList.toggle("active", match);
      if (match) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });

    if (viewId === "viewOverview") platformTabs?.renderOverview();
    if (viewId === "viewBlogStudio") blogStudio?.loadBlogMetaIfNeeded();
    if (viewId === "viewGscStudio") gscTab?.loadIfNeeded();
    if (viewId === "viewBulkStudio") bulkTab?.refreshList();
    if (viewId === "viewCategoryStudio") categoryTab?.loadIfNeeded();
    if (viewId === "viewRankings") platformTabs?.loadRankings();
    if (viewId === "viewTrendRadar") platformTabs?.loadExamHubs();
    if (viewId === "viewCompetitors") platformTabs?.loadCompetitors();
    if (viewId === "viewCrawler") platformTabs?.loadCrawler();
    if (viewId === "viewAnalytics") platformTabs?.loadAnalytics();
    if (viewId === "viewAutomation") platformTabs?.loadAutomation();
    if (viewId === "viewApprovals") platformTabs?.loadApprovals();
    if (viewId === "viewSettings") platformTabs?.loadSettings();
  }

  document.querySelectorAll(".sidebar .nav-item").forEach(btn => {
    btn.addEventListener("click", () => activateView(btn.dataset.view, btn));
  });

  // Free Google Books Enrich
  $("btnEnrichBook").addEventListener("click", async () => {
    const q = $("ctxBookTitle").value.trim() || $("customKeywordInput").value.trim();
    if (!q) {
      showToast("Enter a book title first.", "error");
      return;
    }
    const btn = $("btnEnrichBook");
    btn.disabled = true;
    btn.textContent = "Fetching...";
    try {
      const res = await api.enrichBook(q);
      const book = res.books?.[0];
      if (!book) {
        showToast("No matching book found on Google Books.", "error");
        return;
      }
      if (book.authors && !$("ctxAuthor").value.trim()) {
        $("ctxAuthor").value = book.authors;
        state.bookInputSources.author = "Google Books lookup";
      }
      if (book.publishedDate && !$("ctxEdition").value.trim()) {
        $("ctxEdition").value = `${book.publishedDate.slice(0, 4)} Edition`;
        state.bookInputSources.edition = "Google Books lookup";
      }
      if (book.description && !$("editHighlights").value.trim()) {
        $("editHighlights").value = book.description;
        state.bookInputSources.description = "Google Books lookup";
      }
      updateSerpAndScore();
      showToast(`Enriched from Google Books (${book.title})`, "success");
    } catch (err) {
      showToast(`Google Books lookup failed: ${err.message}`, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "📚 Auto-Fill via Google Books (Free)";
    }
  });

  // Free Live India Trends RSS
  $("btnLoadDailyTrends").addEventListener("click", async () => {
    const container = $("dailyTrendsContainer");
    container.innerHTML = `<span class="muted-text">Loading India trends...</span>`;
    try {
      const res = await api.getDailyIndiaTrends();
      container.innerHTML = "";
      if (!res.items || res.items.length === 0) {
        container.innerHTML = `<span class="muted-text">No RSS items returned.</span>`;
        return;
      }
      res.items.forEach(item => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "kw-chip";
        btn.innerHTML = `<span>${escapeHtml(item.query)}</span><span class="kw-tag">${escapeHtml(
          item.traffic,
        )}</span>`;
        btn.addEventListener("click", () => {
          $("customKeywordInput").value = item.query;
          $("ctxBookTitle").value = item.query;
          exploreKeyword(item.query);
        });
        container.appendChild(btn);
      });
    } catch (err) {
      container.innerHTML = `<span class="muted-text">${escapeHtml(err.message)}</span>`;
    }
  });

  // Antigravity IDE Prompt & JSON Bridge
  $("btnOpenPromptBridge").addEventListener("click", () => {
    const bookTitle = $("ctxBookTitle").value.trim() || "Book Title";
    const author = $("ctxAuthor").value.trim() || "N/A";
    const edition = $("ctxEdition").value.trim() || "Latest Edition";
    const price = $("ctxPrice").value.trim() || "N/A";
    const kws = state.selectedKeywords.join(", ") || bookTitle;

    $("bridgePromptText").value = `Generate India-focused SEO & Blog JSON for easytopick.in:
Book: ${bookTitle}
Author/Publisher: ${author}
Edition: ${edition}
Price (INR): ${price}
Target Keywords: ${kws}

Return ONLY valid JSON with keys:
{
  "seoTitle": "50-60 chars",
  "seoDescription": "140-160 chars with CTA",
  "examTags": ["tag1", "tag2", "tag3"],
  "highlights": "3 short paragraphs / bullet points",
  "faqs": [{"question":"...","answer":"..."}],
  "blogs": [{"title":"...","targetKeyword":"...","outline":["H2: ..."],"internalLinks":["/products/..."]}]
}`;
    $("promptBridgeModal").classList.remove("hidden");
  });

  const closeBridge = () => $("promptBridgeModal").classList.add("hidden");
  $("btnClosePromptBridge").addEventListener("click", closeBridge);
  $("promptBridgeBackdrop").addEventListener("click", closeBridge);
  $("btnCopyBridgePrompt").addEventListener("click", () =>
    copyToClipboard($("bridgePromptText").value, "Prompt copied! Paste it in Antigravity chat."),
  );

  $("btnApplyBridgeJson").addEventListener("click", () => {
    try {
      const raw = $("bridgeJsonInput").value.trim();
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) throw new Error("No JSON object found.");
      const data = JSON.parse(match[0]);

      if (data.seoTitle) $("editSeoTitle").value = data.seoTitle;
      if (data.seoDescription) $("editSeoDesc").value = data.seoDescription;
      if (Array.isArray(data.examTags)) $("editExamTags").value = data.examTags.join(", ");
      if (data.highlights) $("editHighlights").value = data.highlights;
      if (Array.isArray(data.faqs)) state.faqs = data.faqs;
      if (Array.isArray(data.blogs)) state.blogs = data.blogs;

      renderFaqEditor();
      renderBlogIdeas($("blogIdeasContainer"), state.blogs, copyToClipboard, blog =>
        blogStudio?.openWithIdea(blog),
      );
      updateSerpAndScore();
      closeBridge();
      showToast("Applied AI JSON to SEO Studio!", "success");
    } catch (err) {
      showToast(`Invalid JSON: ${err.message}`, "error");
    }
  });
}

blogStudio = createBlogStudioController({ $, state, showToast });
blogStudio.init();

gscTab = createGscTabController({
  $,
  state,
  showToast,
  onOptimizeProduct: async ({ slug, page, queries }) => {
    $("tabPdpStudio").click();
    const matched = slug
      ? state.products.find(p => p.slug.toLowerCase() === slug.toLowerCase())
      : null;

    if (matched) {
      await selectProduct(matched);
    } else {
      const fallbackTitle = queries[0] || slug.replace(/-/g, " ") || page;
      $("customKeywordInput").value = fallbackTitle;
      $("ctxBookTitle").value = fallbackTitle;
      await exploreKeyword(fallbackTitle);
    }

    if (Array.isArray(queries) && queries.length > 0) {
      queries.forEach(q => {
        if (!state.selectedKeywords.some(k => k.toLowerCase() === q.toLowerCase())) {
          state.selectedKeywords.push(q);
        }
      });
      renderSelectedKwTray();
      renderAutocomplete();
      showToast(`Loaded ${queries.length} GSC queries into PDP Optimizer!`, "success");
    }
  },
});
gscTab.init();

bulkTab = createBulkTabController({ $, state, showToast });
bulkTab.init();

categoryTab = createCategoryTabController({ $, showToast });
categoryTab.init();

toolsTab = createToolsTabController({ $, showToast });
toolsTab.init();

platformTabs = createPlatformTabsController({
  $,
  state,
  showToast,
  onOpenPdpWithKeyword: async kw => {
    $("tabPdpStudio").click();
    $("customKeywordInput").value = kw;
    $("ctxBookTitle").value = kw;
    await exploreKeyword(kw);
  },
});
platformTabs.init();

initEvents();
loadHealth();
updateSerpAndScore();
