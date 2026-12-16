/**
 * Phase 4B/C/D: Internal Linking, Content Quality Checker & Image SEO Controller
 */

import { api } from "./api.js";
import { escapeHtml } from "./trends.js";

export function createToolsTabController({ $, showToast }) {
  let imageIssues = [];
  let lastLinkSuggestions = [];

  async function runQualityCheck() {
    try {
      const res = await api.qualityCheck({
        description: $("qualDescInput").value,
        referenceText: $("qualRefInput").value,
        targetKeyword: $("qualKeywordInput").value,
        isPdp: true,
      });
      $("qualResults").innerHTML = `
        <div class="chip-container">
          <span class="pill pill-neutral">Words: ${res.wordCount}</span>
          <span class="pill ${res.keywordStuffing ? "pill-warn" : "pill-ok"}">Density: ${
        res.keywordDensity
      }%</span>
          <span class="pill pill-neutral">Readability: ${escapeHtml(res.readability)} (${
        res.avgWordsPerSentence
      } w/s)</span>
          <span class="pill ${res.duplicateScore > 0.45 ? "pill-warn" : "pill-ok"}">Duplicate: ${Math.round(
        res.duplicateScore * 100,
      )}%</span>
          <span class="pill pill-neutral">Mix: ${escapeHtml(res.languageMix)}</span>
        </div>
        ${
          res.warnings.length > 0
            ? `<ul class="blog-outline">${res.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join("")}</ul>`
            : `<div class="muted-text" style="margin-top:6px">No quality warnings!</div>`
        }
      `;
    } catch (err) {
      showToast(`Quality check failed: ${err.message}`, "error");
    }
  }

  async function scanBlogLinks() {
    try {
      const scanHtml = $("linkScanInput").value || $("blogContentHtml")?.value || "";
      const res = await api.linkingScan(scanHtml);
      lastLinkSuggestions = res.suggestions || [];
      $("btnApplyBlogLinks").disabled = lastLinkSuggestions.length === 0;
      const wrap = $("linkScanResults");
      wrap.innerHTML = "";
      if (!res.suggestions || res.suggestions.length === 0) {
        wrap.innerHTML = `<span class="muted-text">No unlinked book mentions found.</span>`;
        return;
      }
      res.suggestions.forEach(s => {
        const div = document.createElement("div");
        div.className = "faq-item";
        div.innerHTML = `
          <div><strong>${escapeHtml(s.productName)}</strong> → <code>${escapeHtml(s.href)}</code></div>
          <div class="muted-text">Suggested HTML: <code>&lt;a href="${escapeHtml(s.href)}"&gt;${escapeHtml(
          s.anchorText,
        )}&lt;/a&gt;</code></div>
        `;
        wrap.appendChild(div);
      });
    } catch (err) {
      showToast(`Link scan failed: ${err.message}`, "error");
    }
  }

  async function scanOrphans() {
    try {
      const res = await api.linkingOrphans();
      $("orphanResults").innerHTML = `
        <div class="muted-text">
          Orphan Products (no blog links): <strong>${res.orphanProducts.length}</strong> •
          Orphan Blogs: <strong>${res.orphanBlogs.length}</strong>
        </div>
        <div class="chip-container" style="margin-top:6px">
          ${res.orphanProducts
            .slice(0, 12)
            .map(p => `<span class="kw-chip">${escapeHtml(p.name)}</span>`)
            .join("")}
        </div>
      `;
    } catch (err) {
      showToast(`Orphan scan failed: ${err.message}`, "error");
    }
  }

  async function auditImages() {
    const tbody = $("imageAuditBody");
    tbody.innerHTML = `<tr><td colspan="4" class="empty-state">Auditing Saleor product images...</td></tr>`;
    try {
      const res = await api.imagesAudit();
      imageIssues = res.issues || [];
      tbody.innerHTML = "";
      if (imageIssues.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-state">All audited images look great!</td></tr>`;
        return;
      }
      imageIssues.forEach((item, idx) => {
        const tr = document.createElement("tr");
        const flags = [
          item.missingAlt ? "Missing Alt" : "",
          item.badFilename ? "Bad Filename" : "",
          item.largeFile ? `Large (${item.sizeKb}KB)` : "",
        ]
          .filter(Boolean)
          .join(", ");
        tr.innerHTML = `
          <td>${escapeHtml(item.productName)}</td>
          <td><span class="pill pill-warn">${escapeHtml(flags)}</span></td>
          <td><input type="text" class="img-alt-input" value="${escapeHtml(item.suggestedAlt)}" /></td>
          <td><input type="checkbox" class="img-alt-check" ${item.missingAlt ? "checked" : ""} /></td>
        `;
        tr.querySelector(".img-alt-input").addEventListener("input", e => {
          imageIssues[idx].suggestedAlt = e.target.value;
        });
        tr.querySelector(".img-alt-check").addEventListener("change", e => {
          imageIssues[idx].selected = e.target.checked;
        });
        item.selected = item.missingAlt;
        tbody.appendChild(tr);
      });
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="4" class="empty-state">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  async function publishImageAlts() {
    const items = imageIssues
      .filter(i => i.selected && i.suggestedAlt?.trim())
      .map(i => ({ mediaId: i.mediaId, alt: i.suggestedAlt.trim() }));
    if (items.length === 0) {
      showToast("Select at least 1 image alt to update.", "error");
      return;
    }
    try {
      const res = await api.imagesPublishAlt(items);
      showToast(`Updated ${res.updatedCount} image alt texts in Saleor!`, "success");
      await auditImages();
    } catch (err) {
      showToast(`Image alt publish failed: ${err.message}`, "error");
    }
  }

  async function applyBlogLinks() {
    const targetInput = $("linkScanInput").value.trim() ? $("linkScanInput") : $("blogContentHtml");
    const html = targetInput?.value || "";
    if (!html || lastLinkSuggestions.length === 0) return;

    try {
      const res = await api.linkingApply(html, lastLinkSuggestions);
      targetInput.value = res.updatedHtml;
      if ($("blogContentHtml") && targetInput === $("blogContentHtml")) {
        $("blogContentPreview").innerHTML = res.updatedHtml;
      }
      $("btnApplyBlogLinks").disabled = true;
      showToast(`Auto-applied ${res.appliedCount} internal link(s) to draft!`, "success");
    } catch (err) {
      showToast(`Auto-apply failed: ${err.message}`, "error");
    }
  }

  function init() {
    $("btnRunQualityCheck").addEventListener("click", runQualityCheck);
    $("btnScanBlogLinks").addEventListener("click", scanBlogLinks);
    $("btnApplyBlogLinks").addEventListener("click", applyBlogLinks);
    $("btnScanOrphans").addEventListener("click", scanOrphans);
    $("btnAuditImages").addEventListener("click", auditImages);
    $("btnPublishImageAlts").addEventListener("click", publishImageAlts);
  }

  return { init };
}
