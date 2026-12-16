/**
 * Google Search Console (GSC) Tab & Quick Win Finder Controller
 */

import { api } from "./api.js";
import { escapeHtml } from "./trends.js";

export function createGscTabController({ $, state, showToast, onOptimizeProduct }) {
  let loadedOnce = false;
  let allPages = [];
  let activeFilter = "all";
  let sortKey = "impressions";
  let sortDir = "desc";
  let selectedPageRow = null;

  function renderSvgTrendChart(container, before = [], after = []) {
    const combined = [
      ...before.map(d => ({ ...d, phase: "before" })),
      ...after.map(d => ({ ...d, phase: "after" })),
    ];

    if (combined.length < 2) {
      container.innerHTML = `<span class="muted-text">Not enough daily GSC points for chart yet.</span>`;
      return;
    }

    const width = 460;
    const height = 130;
    const pad = 18;
    const maxClicks = Math.max(1, ...combined.map(d => d.clicks || 0));

    const toPoints = (arr, offset) =>
      arr
        .map((d, i) => {
          const x = pad + ((offset + i) / Math.max(1, combined.length - 1)) * (width - pad * 2);
          const y = height - pad - ((d.clicks || 0) / maxClicks) * (height - pad * 2);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");

    const beforePts = toPoints(before, 0);
    const afterPts = toPoints(after, before.length);

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" class="gsc-svg-chart" aria-label="Before vs After Clicks">
        <line x1="${pad}" y1="${height - pad}" x2="${width - pad}" y2="${height - pad}" stroke="#cbd5e1" stroke-width="1" />
        ${beforePts ? `<polyline fill="none" stroke="#64748b" stroke-width="2" points="${beforePts}" />` : ""}
        ${afterPts ? `<polyline fill="none" stroke="#15803d" stroke-width="2.5" points="${afterPts}" />` : ""}
      </svg>
      <div class="chart-legend">
        <span class="legend-before">● Before (14d)</span>
        <span class="legend-after">● After (14d)</span>
        <span class="muted-text">Max ${maxClicks} clicks/day</span>
      </div>
    `;
  }

  function renderSummary(pages) {
    const totalClicks = pages.reduce((acc, p) => acc + (p.clicks || 0), 0);
    const totalImp = pages.reduce((acc, p) => acc + (p.impressions || 0), 0);
    const avgCtr = totalImp > 0 ? ((totalClicks / totalImp) * 100).toFixed(2) : "0.00";
    const avgPos =
      pages.length > 0
        ? (pages.reduce((acc, p) => acc + (p.position || 0), 0) / pages.length).toFixed(1)
        : "0.0";

    $("gscStatClicks").textContent = totalClicks.toLocaleString("en-IN");
    $("gscStatImpressions").textContent = totalImp.toLocaleString("en-IN");
    $("gscStatCtr").textContent = `${avgCtr}%`;
    $("gscStatPosition").textContent = avgPos;
  }

  function renderTable() {
    const tbody = $("gscTableBody");
    const search = ($("gscSearchInput").value || "").trim().toLowerCase();

    let rows = allPages.filter(p => {
      if (activeFilter === "quick-wins" && !p.isQuickWin) return false;
      if (activeFilter === "low-ctr" && !p.isLowCtr) return false;
      if (search && !p.page.toLowerCase().includes(search)) return false;
      return true;
    });

    rows = rows.sort((a, b) => {
      const diff = (a[sortKey] || 0) - (b[sortKey] || 0);
      return sortDir === "asc" ? diff : -diff;
    });

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No GSC pages match this filter.</td></tr>`;
      return;
    }

    tbody.innerHTML = "";
    rows.slice(0, 100).forEach(row => {
      const tr = document.createElement("tr");
      if (selectedPageRow?.page === row.page) tr.classList.add("active");

      const badges = [];
      if (row.isQuickWin) badges.push(`<span class="pill pill-ok">Quick Win</span>`);
      if (row.isLowCtr) badges.push(`<span class="pill pill-warn">Low CTR</span>`);

      tr.innerHTML = `
        <td class="gsc-url-cell" title="${escapeHtml(row.page)}">${escapeHtml(
        row.slug ? `/products/${row.slug}` : row.page,
      )}</td>
        <td>${row.clicks}</td>
        <td>${row.impressions}</td>
        <td>${(row.ctr * 100).toFixed(2)}%</td>
        <td>${row.position}</td>
        <td>${badges.join(" ") || "—"}</td>
      `;
      tr.addEventListener("click", () => selectGscRow(row));
      tbody.appendChild(tr);
    });
  }

  async function selectGscRow(row) {
    selectedPageRow = row;
    renderTable();

    $("gscDetailTitle").textContent = row.slug ? `/products/${row.slug}` : row.page;
    $("gscQueriesContainer").innerHTML = `<span class="muted-text">Loading top queries...</span>`;
    $("gscChartContainer").innerHTML = `<span class="muted-text">Loading 14d comparison...</span>`;

    try {
      const [qRes, cmpRes] = await Promise.all([
        api.gscQueries(row.page, 28),
        api.gscCompare(row.page, ""),
      ]);

      const queries = qRes.queries || [];
      const qWrap = $("gscQueriesContainer");
      qWrap.innerHTML = "";
      if (queries.length === 0) {
        qWrap.innerHTML = `<span class="muted-text">No query breakdown available.</span>`;
      } else {
        const chips = document.createElement("div");
        chips.className = "chip-container";
        queries.slice(0, 12).forEach(q => {
          const span = document.createElement("span");
          span.className = "kw-chip";
          span.innerHTML = `<span>${escapeHtml(q.query)}</span><span class="kw-tag">Pos ${q.position} • ${q.impressions} imp</span>`;
          chips.appendChild(span);
        });
        qWrap.appendChild(chips);
      }

      renderSvgTrendChart($("gscChartContainer"), cmpRes.before || [], cmpRes.after || []);

      const optBtn = $("btnGscOptimizeProduct");
      optBtn.disabled = false;
      optBtn.onclick = () => {
        const topQueries = queries.slice(0, 8).map(q => q.query);
        onOptimizeProduct({ slug: row.slug, page: row.page, queries: topQueries });
      };
    } catch (err) {
      showToast(`GSC detail error: ${err.message}`, "error");
    }
  }

  async function loadGscData() {
    try {
      const status = await api.gscStatus();
      loadedOnce = true;

      if (!status.connected) {
        $("gscSetupGuide").classList.remove("hidden");
        $("gscDashboard").classList.add("hidden");
        $("gscSetupReason").textContent = status.reason || "GSC not connected yet.";
        const stepsEl = $("gscSetupSteps");
        stepsEl.innerHTML = "";
        (status.setupGuide || []).forEach(s => {
          const li = document.createElement("li");
          li.textContent = s;
          stepsEl.appendChild(li);
        });
        return;
      }

      $("gscSetupGuide").classList.add("hidden");
      $("gscDashboard").classList.remove("hidden");

      const days = parseInt($("gscDaysSelect").value || "28", 10);
      const data = await api.gscPages(days);
      allPages = data.pages || [];
      renderSummary(allPages);
      renderTable();
    } catch (err) {
      showToast(`GSC load failed: ${err.message}`, "error");
    }
  }

  function init() {
    $("btnRefreshGsc").addEventListener("click", loadGscData);
    $("gscDaysSelect").addEventListener("change", loadGscData);
    $("gscSearchInput").addEventListener("input", renderTable);

    $("gscFilterPills").addEventListener("click", e => {
      const btn = e.target.closest(".filter-pill");
      if (!btn) return;
      document.querySelectorAll("#gscFilterPills .filter-pill").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      activeFilter = btn.dataset.gscfilter;
      renderTable();
    });

    document.querySelectorAll(".gsc-table th[data-sort]").forEach(th => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (sortKey === key) {
          sortDir = sortDir === "desc" ? "asc" : "desc";
        } else {
          sortKey = key;
          sortDir = "desc";
        }
        renderTable();
      });
    });
  }

  return {
    init,
    loadIfNeeded: () => {
      if (!loadedOnce) loadGscData();
    },
  };
}
