/**
 * Phase 2: Bulk SEO Optimizer & Approval Queue Controller
 */

import { api } from "./api.js";
import { matchesAuditFilter, scoreProduct } from "./audit.js";
import { escapeHtml } from "./trends.js";

export function createBulkTabController({ $, state, showToast }) {
  const selectedIds = new Set();
  let currentFilter = "all";
  let currentJobId = null;
  let pollTimer = null;
  let latestResults = [];

  function renderSelectList() {
    const listEl = $("bulkProductList");
    const filtered = state.products.filter(p => matchesAuditFilter(p, currentFilter));

    $("bulkSelectedCount").textContent = String(selectedIds.size);
    $("bulkWarningBanner").classList.toggle("hidden", selectedIds.size <= 20);

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="empty-state">No products match this filter. Connect Saleor first.</div>`;
      return;
    }

    listEl.innerHTML = "";
    filtered.slice(0, 100).forEach(p => {
      const checked = selectedIds.has(p.id);
      const score = scoreProduct(p);
      const row = document.createElement("label");
      row.className = "bulk-select-row";
      row.innerHTML = `
        <input type="checkbox" ${checked ? "checked" : ""} />
        <span class="bulk-row-name">${escapeHtml(p.name)}</span>
        <span class="score-badge ${score >= 75 ? "score-high" : score >= 45 ? "score-mid" : "score-low"}">${score}</span>
      `;
      row.querySelector("input").addEventListener("change", e => {
        if (e.target.checked) {
          if (selectedIds.size >= 100) {
            e.target.checked = false;
            showToast("Max 100 products per batch.", "error");
            return;
          }
          selectedIds.add(p.id);
        } else {
          selectedIds.delete(p.id);
        }
        $("bulkSelectedCount").textContent = String(selectedIds.size);
        $("bulkWarningBanner").classList.toggle("hidden", selectedIds.size <= 20);
      });
      listEl.appendChild(row);
    });
  }

  function renderResultsTable() {
    const tbody = $("bulkResultsBody");
    tbody.innerHTML = "";
    if (latestResults.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Start a bulk job to review AI drafts.</td></tr>`;
      return;
    }

    latestResults.forEach((item, idx) => {
      const tr = document.createElement("tr");
      const validClass = item.validation?.valid ? "pill-ok" : "pill-warn";
      const validText = item.validation?.valid
        ? "Valid"
        : (item.validation?.errors || []).join(", ");

      tr.innerHTML = `
        <td>
          <strong>${escapeHtml(item.name)}</strong>
          <div class="muted-text">/${escapeHtml(item.slug)}</div>
          <span class="pill ${validClass}">${escapeHtml(validText)}</span>
        </td>
        <td>
          <div class="muted-text"><strong>Old Title:</strong> ${escapeHtml(item.old?.seoTitle || "—")}</div>
          <div class="muted-text"><strong>Old Meta:</strong> ${escapeHtml(item.old?.seoDescription || "—")}</div>
        </td>
        <td>
          <input class="bulk-edit-title" type="text" value="${escapeHtml(item.draft?.seoTitle || "")}" />
          <textarea class="bulk-edit-desc" rows="2">${escapeHtml(item.draft?.seoDescription || "")}</textarea>
        </td>
        <td>
          <span class="pill ${item.published ? "pill-ok" : item.approved ? "pill-ok" : "pill-neutral"}">
            ${item.published ? "Published" : item.approved ? "Approved" : "Pending"}
          </span>
        </td>
        <td>
          <div class="header-actions">
            <button class="btn btn-primary btn-xs btn-approve-row" type="button">Approve</button>
            <button class="btn btn-ghost btn-xs btn-reject-row" type="button">Reject</button>
          </div>
        </td>
      `;

      tr.querySelector(".bulk-edit-title").addEventListener("input", e => {
        latestResults[idx].draft.seoTitle = e.target.value;
      });
      tr.querySelector(".bulk-edit-desc").addEventListener("input", e => {
        latestResults[idx].draft.seoDescription = e.target.value;
      });
      tr.querySelector(".btn-approve-row").addEventListener("click", () => {
        latestResults[idx].approved = true;
        renderResultsTable();
      });
      tr.querySelector(".btn-reject-row").addEventListener("click", () => {
        latestResults[idx].approved = false;
        renderResultsTable();
      });

      tbody.appendChild(tr);
    });
  }

  async function pollJob() {
    if (!currentJobId) return;
    try {
      const res = await api.bulkResults(currentJobId);
      const { job, results } = res;
      latestResults = results || [];
      const pct = job.total > 0 ? Math.round(((job.completed + job.failed) / job.total) * 100) : 0;
      $("bulkProgressBar").style.width = `${pct}%`;
      $("bulkProgressText").textContent =
        `${job.status.toUpperCase()} • ${job.completed}/${job.total} done (${job.failed} failed)`;
      renderResultsTable();

      if (job.status === "running") {
        pollTimer = setTimeout(pollJob, 1500);
      } else {
        $("btnBulkStart").disabled = false;
        $("btnBulkCancel").disabled = true;
      }
    } catch (err) {
      showToast(`Bulk status error: ${err.message}`, "error");
    }
  }

  async function startBulk() {
    if (selectedIds.size === 0) {
      showToast("Select at least 1 product.", "error");
      return;
    }
    $("btnBulkStart").disabled = true;
    $("btnBulkCancel").disabled = false;
    try {
      const mode = $("bulkModeSelect").value;
      const res = await api.bulkStart({ productIds: Array.from(selectedIds), mode });
      currentJobId = res.jobId;
      $("bulkProgressText").textContent = `Started ${res.total} products...`;
      pollJob();
    } catch (err) {
      $("btnBulkStart").disabled = false;
      $("btnBulkCancel").disabled = true;
      showToast(`Bulk start failed: ${err.message}`, "error");
    }
  }

  async function publishApproved() {
    const approvedItems = latestResults
      .filter(r => r.approved && !r.published)
      .map(r => ({
        productId: r.productId,
        edits: r.draft,
        previousMetadata: r.old,
        provenance: { provider: r.draft?.source || "unknown", validation: r.validation || null },
      }));

    if (approvedItems.length === 0) {
      showToast("Approve at least 1 row first.", "error");
      return;
    }

    const btn = $("btnBulkPublishApproved");
    btn.disabled = true;
    try {
      const res = await api.bulkApprove({ jobId: currentJobId, items: approvedItems });
      showToast(`Published ${res.publishedCount} products to Saleor!`, "success");
      const refreshed = await api.bulkResults(currentJobId);
      latestResults = refreshed.results || [];
      renderResultsTable();
    } catch (err) {
      showToast(`Bulk publish failed: ${err.message}`, "error");
    } finally {
      btn.disabled = false;
    }
  }

  function exportCsv() {
    if (latestResults.length === 0) return;
    const rows = [
      ["Product", "Slug", "Old Title", "New Title", "Old Meta", "New Meta", "Status"].join(","),
      ...latestResults.map(r =>
        [
          r.name,
          r.slug,
          r.old?.seoTitle,
          r.draft?.seoTitle,
          r.old?.seoDescription,
          r.draft?.seoDescription,
          r.published ? "Published" : "Draft",
        ]
          .map(v => `"${String(v || "").replace(/"/g, '""')}"`)
          .join(","),
      ),
    ].join("\n");
    const blob = new Blob([rows], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `easytopick-bulk-seo-${Date.now()}.csv`;
    a.click();
  }

  function init() {
    $("bulkFilterPills").addEventListener("click", e => {
      const btn = e.target.closest(".filter-pill");
      if (!btn) return;
      document
        .querySelectorAll("#bulkFilterPills .filter-pill")
        .forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentFilter = btn.dataset.bulkfilter;
      renderSelectList();
    });

    $("btnBulkSelectAll").addEventListener("click", () => {
      const filtered = state.products
        .filter(p => matchesAuditFilter(p, currentFilter))
        .slice(0, 100);
      filtered.forEach(p => selectedIds.add(p.id));
      renderSelectList();
    });

    $("btnBulkClear").addEventListener("click", () => {
      selectedIds.clear();
      renderSelectList();
    });

    $("btnBulkStart").addEventListener("click", startBulk);
    $("btnBulkCancel").addEventListener("click", async () => {
      if (currentJobId) await api.bulkCancel(currentJobId);
      if (pollTimer) clearTimeout(pollTimer);
      $("btnBulkStart").disabled = false;
      $("btnBulkCancel").disabled = true;
    });

    $("btnBulkApproveValid").addEventListener("click", () => {
      latestResults.forEach(r => {
        if (r.validation?.valid) r.approved = true;
      });
      renderResultsTable();
    });

    $("btnBulkPublishApproved").addEventListener("click", publishApproved);
    $("btnBulkExportCsv").addEventListener("click", exportCsv);
  }

  return {
    init,
    refreshList: renderSelectList,
  };
}
