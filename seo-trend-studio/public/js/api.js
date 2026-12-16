/**
 * API Client for SEO & Trend Studio backend proxy
 */

const TOKEN_STORAGE_KEY = "seo_studio_saleor_token";

export function getSavedToken() {
  return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
}

export function saveToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function request(path, options = {}) {
  const token = getSavedToken();
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  health: () => request("/api/health"),
  login: payload =>
    request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getProducts: (search = "", first = 50) =>
    request(`/api/products?first=${first}&search=${encodeURIComponent(search)}`),
  publishProduct: payload =>
    request("/api/products/publish", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getAutocomplete: q => request(`/api/keywords/autocomplete?q=${encodeURIComponent(q)}`),
  getTrends: q => request(`/api/trends?q=${encodeURIComponent(q)}`),
  getStorefrontSearches: () => request("/api/storefront/searches"),
  generateSeoAndBlogs: payload =>
    request("/api/ai/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  generateAiKeywords: payload =>
    request("/api/ai/keywords", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  syncStorefront: slug =>
    request("/api/storefront/sync", {
      method: "POST",
      body: JSON.stringify({ slug }),
    }),
  enrichBook: q => request(`/api/books/enrich?q=${encodeURIComponent(q)}`),
  getDailyIndiaTrends: () => request("/api/trends/daily-india"),
  getBlogMeta: () => request("/api/blogs/meta"),
  generateFullBlog: payload =>
    request("/api/ai/generate-blog", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  publishBlog: payload =>
    request("/api/blogs/publish", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  uploadBlogImage: (dataUrl, filename) =>
    request("/api/blogs/upload-image", {
      method: "POST",
      body: JSON.stringify({ dataUrl, filename }),
    }),
  generateBlogImage: payload =>
    request("/api/blogs/generate-image", {
      method: "POST",
      body: JSON.stringify({ autoUpload: false, ...payload }),
    }),
  getLocalCovers: () => request("/api/blogs/local-covers"),
  getLocalBlogDrafts: () => request("/api/blogs/local-drafts"),
  uploadLocalCover: filename =>
    request("/api/blogs/upload-local-cover", {
      method: "POST",
      body: JSON.stringify({ filename }),
    }),
  bulkBlogStart: payload =>
    request("/api/blogs/bulk/start", { method: "POST", body: JSON.stringify(payload) }),
  bulkBlogStatus: jobId => request(`/api/blogs/bulk/status/${encodeURIComponent(jobId)}`),
  bulkBlogApprove: payload =>
    request("/api/blogs/bulk/approve", { method: "POST", body: JSON.stringify(payload) }),
  gscStatus: () => request("/api/gsc/status"),
  gscPages: (days = 28) => request(`/api/gsc/pages?days=${days}`),
  gscQueries: (page, days = 28) =>
    request(`/api/gsc/queries?page=${encodeURIComponent(page)}&days=${days}`),
  gscQuickWins: (days = 28) => request(`/api/gsc/quick-wins?days=${days}`),
  gscLowCtr: (days = 28) => request(`/api/gsc/low-ctr?days=${days}`),
  gscCompare: (page, publishedAt = "") =>
    request(
      `/api/gsc/compare?page=${encodeURIComponent(page)}&publishedAt=${encodeURIComponent(
        publishedAt,
      )}`,
    ),
  gscInspect: (slug, refresh = false) =>
    request(`/api/gsc/inspect?slug=${encodeURIComponent(slug)}${refresh ? "&refresh=1" : ""}`),
  verifyIsbn: isbn => request(`/api/books/verify?isbn=${encodeURIComponent(isbn)}`),
  bulkStart: payload =>
    request("/api/bulk/start", { method: "POST", body: JSON.stringify(payload) }),
  bulkStatus: jobId => request(`/api/bulk/status/${encodeURIComponent(jobId)}`),
  bulkResults: jobId => request(`/api/bulk/results/${encodeURIComponent(jobId)}`),
  bulkCancel: jobId => request(`/api/bulk/cancel/${encodeURIComponent(jobId)}`, { method: "POST" }),
  bulkApprove: payload =>
    request("/api/bulk/approve", { method: "POST", body: JSON.stringify(payload) }),
  getCategories: () => request("/api/categories"),
  generateCategorySeo: payload =>
    request("/api/categories/generate", { method: "POST", body: JSON.stringify(payload) }),
  publishCategory: payload =>
    request("/api/categories/publish", { method: "POST", body: JSON.stringify(payload) }),
  linkingScan: blogHtml =>
    request("/api/linking/scan", { method: "POST", body: JSON.stringify({ blogHtml }) }),
  linkingApply: (blogHtml, suggestions) =>
    request("/api/linking/apply", {
      method: "POST",
      body: JSON.stringify({ blogHtml, suggestions }),
    }),
  linkingOrphans: () => request("/api/linking/orphans"),
  getCompetitorSerp: q => request(`/api/competitors/serp?q=${encodeURIComponent(q)}`),
  qualityCheck: payload =>
    request("/api/quality/check", { method: "POST", body: JSON.stringify(payload) }),
  imagesAudit: () => request("/api/images/audit"),
  imagesPublishAlt: items =>
    request("/api/images/publish-alt", { method: "POST", body: JSON.stringify({ items }) }),
  getCompetitorDomains: () => request("/api/competitors/domains"),
  addCompetitorDomain: domain =>
    request("/api/competitors/domains", { method: "POST", body: JSON.stringify({ domain }) }),
  removeCompetitorDomain: domain =>
    request(`/api/competitors/domains/${encodeURIComponent(domain)}`, { method: "DELETE" }),
  competitorGap: payload =>
    request("/api/competitors/gap", { method: "POST", body: JSON.stringify(payload) }),
  crawlerRun: payload =>
    request("/api/crawler/run", { method: "POST", body: JSON.stringify(payload) }),
  crawlerReport: () => request("/api/crawler/report"),
  crawlerResolve: (issueId, resolved = true) =>
    request("/api/crawler/resolve", { method: "POST", body: JSON.stringify({ issueId, resolved }) }),
  getExamHubs: () => request("/api/trends/exams"),
  getBookOpportunities: q => request(`/api/trends/opportunities?q=${encodeURIComponent(q)}`),
  getRankings: () => request("/api/rankings"),
  addRankingKeyword: payload =>
    request("/api/rankings", { method: "POST", body: JSON.stringify(payload) }),
  deleteRankingKeyword: id => request(`/api/rankings/${encodeURIComponent(id)}`, { method: "DELETE" }),
  checkRankingKeyword: id => request(`/api/rankings/check/${encodeURIComponent(id)}`, { method: "POST" }),
  getTopicClusters: () => request("/api/linking/clusters"),
  getAnalyticsOverview: () => request("/api/analytics/overview"),
  getAutomationStatus: () => request("/api/automation/status"),
  toggleAutomationRule: (ruleId, enabled) =>
    request("/api/automation/toggle", { method: "POST", body: JSON.stringify({ ruleId, enabled }) }),
  runAutomationRule: ruleId =>
    request("/api/automation/run", { method: "POST", body: JSON.stringify({ ruleId }) }),
  getApprovals: (status = "all") => request(`/api/approvals?status=${encodeURIComponent(status)}`),
  approvalAction: (id, action) =>
    request("/api/approvals/action", { method: "POST", body: JSON.stringify({ id, action }) }),
  rollbackChange: id =>
    request(`/api/approvals/rollback/${encodeURIComponent(id)}`, { method: "POST" }),
  runAgentAnalysis: () => request("/api/agent/analyze", { method: "POST" }),
  getSettings: () => request("/api/settings"),
  createBackup: () => request("/api/settings/backup", { method: "POST" }),
};
