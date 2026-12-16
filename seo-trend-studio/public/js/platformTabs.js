/**
 * Platform Tabs Controller: Overview, Rank Tracker, India Exam Radar, Competitors,
 * Technical Crawler, Analytics & Revenue, Automation, Approvals/Rollback, Agent & Settings
 */

import { api } from "./api.js";
import { scoreProduct } from "./audit.js";
import { escapeHtml } from "./trends.js";

export function createPlatformTabsController({ $, state, showToast, onOpenPdpWithKeyword }) {
  // -------------------------------------------------------------------------
  // 1. Overview Dashboard + AI SEO Agent
  // -------------------------------------------------------------------------
  function renderOverview() {
    const prods = state.products || [];
    const avgScore =
      prods.length > 0
        ? Math.round(prods.reduce((acc, p) => acc + scoreProduct(p), 0) / prods.length)
        : 0;
    const missingMeta = prods.filter(p => !p.seoTitle?.trim() || !p.seoDescription?.trim()).length;

    $("ovTotalProducts").textContent = String(prods.length);
    $("ovAvgScore").textContent = `${avgScore}/100`;
    $("ovMissingMeta").textContent = String(missingMeta);
  }

  async function runAiAgent() {
    const btn = $("btnRunAgent");
    const box = $("agentReportBox");
    btn.disabled = true;
    btn.textContent = "Analyzing...";
    box.innerHTML = `<span class="muted-text">AI SEO Agent is analyzing catalog, GSC & crawler data...</span>`;
    try {
      const res = await api.runAgentAnalysis();
      box.innerHTML = `
        <div class="info-banner" style="margin-bottom: 10px">
          <div><strong>Summary (${escapeHtml(res.source)}):</strong> ${escapeHtml(res.executiveSummary)}</div>
        </div>
        <div class="faq-list">
          ${(res.priorities || [])
            .map(
              p => `
            <div class="faq-item">
              <div class="faq-item-head">
                <strong>[${escapeHtml(p.priority)}] ${escapeHtml(p.area)}</strong>
              </div>
              <div>${escapeHtml(p.action)}</div>
              <div class="muted-text">Impact: ${escapeHtml(p.impact)}</div>
            </div>`,
            )
            .join("")}
        </div>
      `;
      $("btnGoogleDisconnect")?.classList.toggle("hidden", !s.googleOAuth?.connected);
    } catch (err) {
      box.innerHTML = `<span class="muted-text">${escapeHtml(err.message)}</span>`;
    } finally {
      btn.disabled = false;
      btn.textContent = "🤖 Run Daily SEO Agent";
    }
  }

  // -------------------------------------------------------------------------
  // 2. Keyword Rank Tracker
  // -------------------------------------------------------------------------
  async function loadRankings() {
    try {
      const data = await api.getRankings();
      $("rkTotal").textContent = String(data.summary?.total || 0);
      $("rkTop3").textContent = String(data.summary?.top3 || 0);
      $("rkTop10").textContent = String(data.summary?.top10 || 0);
      $("rkDrops").textContent = String(data.summary?.drops || 0);
      $("rkProviderNote").textContent = data.serpProviderConfigured
        ? "SerpApi Connected (India gl=in)"
        : "Configure SERPAPI_KEY in .env for live rank checks (never simulated).";

      const tbody = $("rkTableBody");
      tbody.innerHTML = "";
      if (!data.keywords || data.keywords.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-state">Add target keywords above to track rankings.</td></tr>`;
        return;
      }

      data.keywords.forEach(k => {
        const tr = document.createElement("tr");
        const deltaBadge =
          k.delta > 0
            ? `<span class="pill pill-ok">+${k.delta}</span>`
            : k.delta < 0
              ? `<span class="pill pill-warn">${k.delta}</span>`
              : "—";
        tr.innerHTML = `
          <td><strong>${escapeHtml(k.keyword)}</strong><div class="muted-text">${escapeHtml(k.examCategory || "")}</div></td>
          <td>${escapeHtml(k.targetUrl || "—")}</td>
          <td><strong>${k.currentPosition ?? "Not in Top 50"}</strong></td>
          <td>${deltaBadge}</td>
          <td class="muted-text">${k.lastCheckedAt ? new Date(k.lastCheckedAt).toLocaleDateString("en-IN") : "Never"}</td>
          <td>
            <div class="header-actions">
              <button class="btn btn-secondary btn-xs btn-rk-check" type="button">Check</button>
              <button class="btn btn-ghost btn-xs btn-rk-del" type="button">✕</button>
            </div>
          </td>
        `;
        tr.querySelector(".btn-rk-check").addEventListener("click", async () => {
          try {
            const res = await api.checkRankingKeyword(k.id);
            if (!res.configured) showToast(res.error, "error");
            else {
              showToast(`Checked "${k.keyword}"!`, "success");
              loadRankings();
            }
          } catch (err) {
            showToast(err.message, "error");
          }
        });
        tr.querySelector(".btn-rk-del").addEventListener("click", async () => {
          await api.deleteRankingKeyword(k.id);
          loadRankings();
        });
        tbody.appendChild(tr);
      });
    } catch (err) {
      showToast(`Rankings load failed: ${err.message}`, "error");
    }
  }

  // -------------------------------------------------------------------------
  // 3. India Trend Radar & Book Opportunity Finder
  // -------------------------------------------------------------------------
  async function loadExamHubs() {
    try {
      const res = await api.getExamHubs();
      const wrap = $("examHubsGrid");
      wrap.innerHTML = "";
      (res.hubs || []).forEach(hub => {
        const card = document.createElement("div");
        card.className = "card";
        card.innerHTML = `
          <div class="card-header"><h3>${escapeHtml(hub.name)}</h3></div>
          <div class="chip-container">
            ${hub.queries
              .map(q => `<button type="button" class="kw-chip">${escapeHtml(q)}</button>`)
              .join("")}
          </div>
        `;
        card.querySelectorAll(".kw-chip").forEach(btn => {
          btn.addEventListener("click", () => {
            $("oppKeywordInput").value = btn.textContent;
            runOpportunityFinder(btn.textContent);
          });
        });
        wrap.appendChild(card);
      });
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function runOpportunityFinder(q) {
    const query = (q || $("oppKeywordInput").value || "").trim();
    if (!query) return;
    const box = $("oppResultsBox");
    box.innerHTML = `<span class="muted-text">Scanning EasyToPick catalog for "${escapeHtml(query)}"...</span>`;
    try {
      const res = await api.getBookOpportunities(query);
      box.innerHTML = `
        <div class="card">
          <div class="card-header">
            <h3>Opportunity Report: ${escapeHtml(res.keyword)}</h3>
            <button class="btn btn-primary btn-xs" id="btnOppOpenPdp" type="button">Explore in PDP Studio →</button>
          </div>
          <p class="muted-text">Matching Products: <strong>${res.matchingProducts.length}</strong> • Matching Categories: <strong>${res.matchingCategories.length}</strong></p>
          <div class="chip-container" style="margin-bottom: 8px">
            ${res.matchingProducts.map(p => `<span class="pill pill-ok">${escapeHtml(p.name)}</span>`).join("") || `<span class="pill pill-warn">No matching books in catalog (New Product Opportunity)</span>`}
          </div>
          <div class="field-label">Recommended SEO Actions</div>
          <ul class="blog-outline">${res.actions.map(a => `<li>${escapeHtml(a)}</li>`).join("")}</ul>
          <div class="field-label">Suggested Blog Topics</div>
          <ul class="blog-outline">${res.suggestedBlogTopics.map(b => `<li>${escapeHtml(b)}</li>`).join("")}</ul>
        </div>
      `;
      $("btnOppOpenPdp").addEventListener("click", () => onOpenPdpWithKeyword(res.keyword));
    } catch (err) {
      box.innerHTML = `<span class="muted-text">${escapeHtml(err.message)}</span>`;
    }
  }

  // -------------------------------------------------------------------------
  // 4. Competitor Analysis
  // -------------------------------------------------------------------------
  async function loadCompetitors() {
    try {
      const res = await api.getCompetitorDomains();
      const wrap = $("compDomainsList");
      wrap.innerHTML = "";
      (res.domains || []).forEach(d => {
        const chip = document.createElement("span");
        chip.className = "kw-chip";
        chip.innerHTML = `<span>${escapeHtml(d)}</span><span class="kw-tag">✕</span>`;
        chip.addEventListener("click", async () => {
          await api.removeCompetitorDomain(d);
          loadCompetitors();
        });
        wrap.appendChild(chip);
      });
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function runCompetitorGap() {
    const q = $("compQueryInput").value.trim();
    if (!q) return showToast("Enter a book or keyword to compare.", "error");
    const box = $("compGapResults");
    box.innerHTML = `<span class="muted-text">Fetching India SERP & computing keyword gap...</span>`;
    try {
      const serp = await api.getCompetitorSerp(q);
      const gap = await api.competitorGap({
        query: q,
        competitors: serp.competitors || [],
        ourTitle: $("editSeoTitle")?.value || "",
        ourDesc: $("editSeoDesc")?.value || "",
      });
      box.innerHTML = `
        <div class="muted-text" style="margin-bottom:8px">Source: <strong>${escapeHtml(serp.source)}</strong> • ${escapeHtml(gap.note)}</div>
        <div class="field-label">Terms Competitors Use That You Are Missing:</div>
        <div class="chip-container" style="margin-bottom:10px">
          ${gap.missingTerms.map(t => `<span class="pill pill-warn">${escapeHtml(t)}</span>`).join("") || "None"}
        </div>
        <div class="faq-list">
          ${(serp.competitors || [])
            .map(
              c =>
                `<div class="faq-item"><strong>[${escapeHtml(c.domain)}]</strong> ${escapeHtml(c.title)} ${c.priceInr ? `<span class="pill pill-ok">₹${c.priceInr}</span>` : ""}</div>`,
            )
            .join("")}
        </div>
      `;
      $("btnGoogleDisconnect")?.classList.toggle("hidden", !s.googleOAuth?.connected);
    } catch (err) {
      box.innerHTML = `<span class="muted-text">${escapeHtml(err.message)}</span>`;
    }
  }

  // -------------------------------------------------------------------------
  // 5. Technical SEO Crawler
  // -------------------------------------------------------------------------
  function renderCrawlerReport(report) {
    if (!report) return;
    $("crawlStatsSummary").textContent = `Crawled ${report.pagesCrawled} page(s) • ${
      (report.issues || []).filter(i => !i.resolved).length
    } open issue(s) • robots.txt: ${report.infra?.robotsOk ? "OK" : "Missing"} • sitemap.xml: ${
      report.infra?.sitemapOk ? `OK (${report.infra.sitemapUrlsCount} URLs)` : "Missing"
    }`;

    const sevFilter = $("crawlSeverityFilter").value;
    const issues = (report.issues || []).filter(
      i => sevFilter === "all" || i.severity === sevFilter,
    );

    const tbody = $("crawlIssuesBody");
    tbody.innerHTML = "";
    if (issues.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No issues match this filter.</td></tr>`;
      return;
    }

    issues.forEach(iss => {
      const tr = document.createElement("tr");
      const sevClass =
        iss.severity === "critical"
          ? "pill-warn"
          : iss.severity === "warning"
            ? "pill-warn"
            : "pill-neutral";
      tr.innerHTML = `
        <td><span class="pill ${sevClass}">${escapeHtml(iss.severity)}</span></td>
        <td>${escapeHtml(iss.type)}</td>
        <td class="gsc-url-cell" title="${escapeHtml(iss.url)}">${escapeHtml(iss.url)}</td>
        <td>${escapeHtml(iss.message)}</td>
        <td>
          <button class="btn btn-secondary btn-xs btn-resolve-iss" type="button">
            ${iss.resolved ? "Resolved ✓" : "Mark Resolved"}
          </button>
        </td>
      `;
      tr.querySelector(".btn-resolve-iss").addEventListener("click", async () => {
        await api.crawlerResolve(iss.id, !iss.resolved);
        const latest = await api.crawlerReport();
        renderCrawlerReport(latest.report);
      });
      tbody.appendChild(tr);
    });
  }

  // -------------------------------------------------------------------------
  // 6. Analytics & Revenue Attribution
  // -------------------------------------------------------------------------
  async function loadAnalytics() {
    try {
      const days = Number($("analyticsDays")?.value || 28);
      const res = await api.getAnalyticsOverview(days);
      $("anOrdersCount").textContent = String(res.saleor?.ordersCount || 0);
      $("anTotalRevenue").textContent =
        `₹${(res.saleor?.totalRevenueInr || 0).toLocaleString("en-IN")}`;
      $("anGscClicks").textContent = String(res.gsc?.clicks || 0);
      $("anGa4Status").textContent = res.ga4?.connected
        ? Number(res.ga4.organicSessions || 0).toLocaleString("en-IN")
        : "Not connected";
      $("anOrganicRevenue").textContent = res.ga4?.connected
        ? new Intl.NumberFormat("en-IN", {
            style: "currency",
            currency: res.ga4.currencyCode || "INR",
            maximumFractionDigits: 0,
          }).format(res.ga4.organicRevenue || 0)
        : "—";
      $("anOrganicPurchases").textContent = res.ga4?.connected
        ? Number(res.ga4.ecommercePurchases || 0).toLocaleString("en-IN")
        : "—";
      $("anDateRange").textContent =
        `${res.range?.startDate || ""} to ${res.range?.endDate || ""} • Google Search Console data is typically delayed by about 2 days.`;
      const setup = !res.ga4?.configured
        ? res.ga4?.setupNote
        : res.ga4?.error
          ? `GA4 error: ${res.ga4.error}`
          : "";
      const nonInr = Object.entries(res.saleor?.revenueByCurrency || {})
        .filter(([currency]) => currency !== "INR")
        .map(([currency, amount]) => `${currency} ${amount.toLocaleString("en-IN")}`);
      const salesNote = res.saleor?.truncated
        ? "Saleor order results hit the 5,000-order safety cap."
        : res.saleor?.error
          ? `Saleor error: ${res.saleor.error}`
          : "Saleor gross order value excludes canceled, expired, and returned orders; it is not refund-adjusted accounting revenue.";
      const gscNote = res.gsc?.error ? `GSC error: ${res.gsc.error}` : "";
      $("anAttributionNote").textContent =
        `${res.attributionNote} ${salesNote} ${gscNote} ${setup} ${nonInr.length ? `Other Saleor currencies: ${nonInr.join(", ")}.` : ""}`;

      const tbody = $("anTopProductsBody");
      tbody.innerHTML = "";
      (res.saleor?.topProducts || []).forEach(p => {
        const tr = document.createElement("tr");
        const formattedRevenue = new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency: p.currency || "INR",
          maximumFractionDigits: 0,
        }).format(p.revenue || 0);
        tr.innerHTML = `<td>${escapeHtml(p.name)}</td><td>${Number(p.units || 0).toLocaleString("en-IN")}</td><td>${escapeHtml(formattedRevenue)}</td>`;
        tbody.appendChild(tr);
      });
      if (!tbody.children.length)
        tbody.innerHTML = `<tr><td colspan="3" class="empty-state">No Saleor order data for this date range or account.</td></tr>`;

      const landingBody = $("anLandingPagesBody");
      landingBody.innerHTML = "";
      (res.ga4?.landingPages || []).forEach(page => {
        const tr = document.createElement("tr");
        const revenue = new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency: res.ga4.currencyCode || "INR",
          maximumFractionDigits: 0,
        }).format(page.purchaseRevenue || 0);
        tr.innerHTML = `<td class="gsc-url-cell" title="${escapeHtml(page.landingPage)}">${escapeHtml(page.landingPage)}</td><td>${Number(page.sessions || 0).toLocaleString("en-IN")}</td><td>${Number(page.purchases || 0).toLocaleString("en-IN")}</td><td>${escapeHtml(revenue)}</td>`;
        landingBody.appendChild(tr);
      });
      if (!landingBody.children.length) {
        const message = res.ga4?.error
          ? `GA4 unavailable: ${res.ga4.error}`
          : res.ga4?.configured
            ? "No GA4 organic landing page data for this period."
            : "Connect GA4 to load organic landing page data.";
        landingBody.innerHTML = `<tr><td colspan="4" class="empty-state">${escapeHtml(message)}</td></tr>`;
      }
    } catch (err) {
      showToast(`Analytics failed: ${err.message}`, "error");
    }
  }

  // -------------------------------------------------------------------------
  // 7. Automation Center
  // -------------------------------------------------------------------------
  async function loadAutomation() {
    try {
      const data = await api.getAutomationStatus();
      const wrap = $("autoRulesList");
      wrap.innerHTML = "";
      (data.rules || []).forEach(rule => {
        const div = document.createElement("div");
        div.className = "faq-item";
        div.innerHTML = `
          <div class="faq-item-head">
            <strong>${escapeHtml(rule.name)}</strong>
            <div class="header-actions">
              <label style="font-size:12px"><input type="checkbox" class="auto-toggle" ${rule.enabled ? "checked" : ""} /> Enabled</label>
              <button class="btn btn-primary btn-xs btn-auto-run" type="button">Run Now</button>
            </div>
          </div>
          <div class="muted-text">Trigger: ${escapeHtml(rule.trigger)} → Action: ${escapeHtml(rule.action)}</div>
        `;
        div.querySelector(".auto-toggle").addEventListener("change", async e => {
          await api.toggleAutomationRule(rule.id, e.target.checked);
          showToast("Rule updated", "success");
        });
        div.querySelector(".btn-auto-run").addEventListener("click", async () => {
          try {
            const res = await api.runAutomationRule(rule.id);
            showToast(res.summary, "success");
            loadAutomation();
          } catch (err) {
            showToast(err.message, "error");
          }
        });
        wrap.appendChild(div);
      });

      const hist = $("autoHistoryList");
      hist.innerHTML =
        (data.history || [])
          .slice(0, 12)
          .map(
            h =>
              `<div class="faq-item"><strong>${escapeHtml(h.ruleName)}</strong> (${escapeHtml(
                h.status,
              )})<div class="muted-text">${escapeHtml(h.summary)}</div></div>`,
          )
          .join("") || `<span class="muted-text">No execution history yet.</span>`;
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  // -------------------------------------------------------------------------
  // 8. History, Approvals & 1-Click Rollback
  // -------------------------------------------------------------------------
  async function loadApprovals() {
    try {
      const status = $("appFilterSelect").value;
      const res = await api.getApprovals(status);
      const tbody = $("appHistoryBody");
      tbody.innerHTML = "";
      if (!res.items || res.items.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No change history recorded yet.</td></tr>`;
        return;
      }
      res.items.forEach(item => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td><strong>${escapeHtml(item.entityName || item.entityId)}</strong><div class="muted-text">${escapeHtml(item.source)} · ${escapeHtml(item.actor || "unknown actor")}</div><div class="muted-text">${new Date(item.createdAt).toLocaleString("en-IN")}</div></td>
          <td class="muted-text">${escapeHtml(item.previousMetadata?.seoTitle || "—")}</td>
          <td>${escapeHtml(item.newMetadata?.seoTitle || "—")}</td>
          <td><span class="pill ${item.approvalStatus === "approved" ? "pill-ok" : "pill-warn"}">${escapeHtml(item.approvalStatus)}</span><div class="muted-text">Publish: ${escapeHtml(item.publishingStatus || "draft")}</div>${item.error || item.rollbackError ? `<div class="muted-text">${escapeHtml(item.error || item.rollbackError)}</div>` : ""}</td>
          <td>
            <div class="header-actions">
              ${item.approvalStatus === "pending" ? `<button class="btn btn-primary btn-xs btn-app-ok" type="button">Approve</button><button class="btn btn-ghost btn-xs btn-app-rej" type="button">Reject</button>` : ""}
              ${item.rollbackAvailable ? `<button class="btn btn-secondary btn-xs btn-app-rb" type="button">Rollback</button>` : ""}
            </div>
          </td>
        `;
        tr.querySelector(".btn-app-ok")?.addEventListener("click", async () => {
          await api.approvalAction(item.id, "approve");
          showToast("Approved & published!", "success");
          loadApprovals();
        });
        tr.querySelector(".btn-app-rej")?.addEventListener("click", async () => {
          await api.approvalAction(item.id, "reject");
          loadApprovals();
        });
        tr.querySelector(".btn-app-rb")?.addEventListener("click", async () => {
          const button = tr.querySelector(".btn-app-rb");
          button.disabled = true;
          try {
            const result = await api.rollbackChange(item.id);
            showToast(
              result.item?.publishingStatus === "rolled_back"
                ? "Product snapshot restored."
                : "Rollback applied; check the change record for status.",
              result.item?.publishingStatus === "rolled_back" ? "success" : "info",
            );
            await loadApprovals();
          } catch (err) {
            showToast(err.message, "error");
          } finally {
            button.disabled = false;
          }
        });
        tbody.appendChild(tr);
      });
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  // -------------------------------------------------------------------------
  // 9. Settings & Backups
  // -------------------------------------------------------------------------
  async function loadSettings() {
    try {
      const s = await api.getSettings();
      $("setInfoBox").innerHTML = `
        <div><strong>Saleor API:</strong> ${escapeHtml(s.saleorApiUrl)}</div>
        <div><strong>Storefront:</strong> ${escapeHtml(s.storefrontUrl)}</div>
        <div><strong>Gemini Model:</strong> ${escapeHtml(s.geminiModel)} (${s.hasGeminiKey ? "Configured" : "Not Set"})</div>
        <div><strong>SerpApi:</strong> ${s.hasSerpApiKey ? "Configured" : "Not Set"}</div>
        <div><strong>Google OAuth (Sign in with Google):</strong> ${
          s.googleOAuth?.connected
            ? `Connected (${escapeHtml(s.googleOAuth.email || "Google Account")}) • GSC: ${escapeHtml(
                s.googleOAuth.gscSiteUrl || "Auto",
              )} • GA4: ${escapeHtml(s.googleOAuth.ga4PropertyId || "Auto")}`
            : s.googleOAuth?.oauthClientConfigured
              ? "Ready — Click 'Sign in with Google'"
              : "Add GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET in .env"
        }</div>
        <div><strong>Google Search Console:</strong> ${s.gscConnected ? "Connected" : "Not Connected"}</div>
        <div><strong>GA4 Property:</strong> ${s.ga4Configured ? "Configured" : "Not Set"}</div>
        <div class="muted-text" style="margin-top:6px">Backups (newest first, up to 30 retained):</div>
        <div class="faq-list">${(s.backups || []).map(id => `<div class="faq-item"><code>${escapeHtml(id)}</code><button class="btn btn-secondary btn-xs btn-restore-backup" data-backup-id="${escapeHtml(id)}" type="button">Restore</button></div>`).join("") || "<span class='muted-text'>No backups yet.</span>"}</div>
      `;
      $("btnGoogleDisconnect")?.classList.toggle("hidden", !s.googleOAuth?.connected);
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function openGoogleSignIn() {
    api
      .googleOAuthStatus()
      .then(st => {
        if (!st.oauthClientConfigured) {
          showToast(
            "Add GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET in .env first (redirect URI: http://localhost:9010/api/google/oauth/callback).",
            "error",
          );
          return;
        }
        window.open("/api/google/oauth/start", "google_oauth_popup", "width=520,height=640");
      })
      .catch(err => showToast(err.message, "error"));
  }

  function init() {
    $("btnRunAgent")?.addEventListener("click", runAiAgent);
    $("btnGoogleSignInGsc")?.addEventListener("click", openGoogleSignIn);
    $("btnGoogleSignInSettings")?.addEventListener("click", openGoogleSignIn);
    $("btnGoogleDisconnect")?.addEventListener("click", async () => {
      await api.googleOAuthDisconnect();
      showToast("Disconnected Google account.", "info");
      loadSettings();
    });

    window.addEventListener("message", ev => {
      if (ev.data?.type === "GOOGLE_OAUTH_CONNECTED") {
        showToast(
          `Connected Google (${ev.data.data?.email || "OK"})! GSC & GA4 ready.`,
          "success",
        );
        loadSettings();
        loadAnalytics();
      }
    });

    $("btnRkAdd")?.addEventListener("click", async () => {
      const kw = $("rkInputKw").value.trim();
      if (!kw) return;
      await api.addRankingKeyword({
        keyword: kw,
        targetUrl: $("rkInputUrl").value.trim(),
        examCategory: $("rkInputExam").value.trim(),
      });
      $("rkInputKw").value = "";
      loadRankings();
    });

    $("btnOppRun")?.addEventListener("click", () => runOpportunityFinder());

    $("btnCompAdd")?.addEventListener("click", async () => {
      const d = $("compDomainInput").value.trim();
      if (!d) return;
      try {
        await api.addCompetitorDomain(d);
        $("compDomainInput").value = "";
        loadCompetitors();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    $("btnCompRunGap")?.addEventListener("click", runCompetitorGap);

    $("btnCrawlStart")?.addEventListener("click", async () => {
      const btn = $("btnCrawlStart");
      btn.disabled = true;
      btn.textContent = "Crawling...";
      try {
        const urlsRaw = $("crawlSeedUrls").value.trim();
        const urls = urlsRaw
          ? urlsRaw
              .split(/\n+/)
              .map(u => u.trim())
              .filter(Boolean)
          : [];
        const started = await api.crawlerRun({
          urls,
          maxPages: parseInt($("crawlMaxPages").value || "15", 10),
        });
        let job = started;
        while (job.status === "running") {
          const progress = job.progress || { visited: 0, limit: 0 };
          btn.textContent = `Crawling ${progress.visited}/${progress.limit}...`;
          $("crawlStatsSummary").textContent =
            `Visited ${progress.visited}/${progress.limit} page(s)${progress.currentUrl ? ` • ${progress.currentUrl}` : ""}`;
          await new Promise(resolve => setTimeout(resolve, 800));
          job = await api.crawlerStatus(started.jobId);
        }
        if (job.status !== "completed") throw new Error(job.error || "Technical crawl failed.");
        renderCrawlerReport(job.report);
        showToast(`Crawled ${job.report.pagesCrawled} page(s)!`, "success");
      } catch (err) {
        showToast(`Crawl failed: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "▶ Run Technical Crawl";
      }
    });
    $("crawlSeverityFilter")?.addEventListener("change", async () => {
      const res = await api.crawlerReport();
      renderCrawlerReport(res.report);
    });

    $("btnLoadClusters")?.addEventListener("click", async () => {
      const res = await api.getTopicClusters();
      $("clustersList").innerHTML =
        (res.clusters || [])
          .map(
            c =>
              `<div class="faq-item"><strong>Pillar: ${escapeHtml(c.pillarName)}</strong><div class="muted-text">${c.products.length} books • ${c.supportingBlogs.length} blogs</div></div>`,
          )
          .join("") || `<span class="muted-text">No clusters found.</span>`;
    });

    $("appFilterSelect")?.addEventListener("change", loadApprovals);
    $("btnAppRefresh")?.addEventListener("click", loadApprovals);

    $("btnCreateBackup")?.addEventListener("click", async () => {
      try {
        const res = await api.createBackup();
        showToast(`Backup created (${res.filesCount} files)`, "success");
        loadSettings();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("analyticsDays")?.addEventListener("change", loadAnalytics);
    $("setInfoBox")?.addEventListener("click", async event => {
      const button = event.target.closest(".btn-restore-backup");
      if (!button) return;
      const backupId = button.dataset.backupId;
      if (
        !backupId ||
        !window.confirm(
          `Restore backup ${backupId}? Current SEO Studio JSON data will first be saved as a safety backup.`,
        )
      )
        return;
      button.disabled = true;
      try {
        const result = await api.restoreBackup(backupId);
        showToast(`Backup restored. Safety backup: ${result.safetyBackupId}`, "success");
        await loadSettings();
      } catch (err) {
        showToast(`Restore failed: ${err.message}`, "error");
      } finally {
        button.disabled = false;
      }
    });
  }

  return {
    init,
    renderOverview,
    loadRankings,
    loadExamHubs,
    loadCompetitors,
    loadCrawler: async () => {
      const res = await api.crawlerReport();
      renderCrawlerReport(res.report);
    },
    loadAnalytics,
    loadAutomation,
    loadApprovals,
    loadSettings,
  };
}
