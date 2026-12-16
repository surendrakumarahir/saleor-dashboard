/**
 * Phase 4A: Category & Exam Hub Landing Page SEO Controller
 */

import { api } from "./api.js";
import { escapeHtml } from "./trends.js";

export function createCategoryTabController({ $, showToast }) {
  let categories = [];
  let selectedCat = null;
  let loadedOnce = false;

  async function loadCategories() {
    const listEl = $("catList");
    listEl.innerHTML = `<div class="empty-state">Loading categories from Saleor...</div>`;
    try {
      const data = await api.getCategories();
      categories = data.categories || [];
      loadedOnce = true;
      renderList();
    } catch (err) {
      listEl.innerHTML = `<div class="empty-state">Connect Saleor first: ${escapeHtml(err.message)}</div>`;
    }
  }

  function renderList() {
    const listEl = $("catList");
    listEl.innerHTML = "";
    if (categories.length === 0) {
      listEl.innerHTML = `<div class="empty-state">No categories found.</div>`;
      return;
    }
    categories.forEach(cat => {
      const item = document.createElement("div");
      item.className = `product-item${selectedCat?.id === cat.id ? " active" : ""}`;
      item.innerHTML = `
        <div class="product-info">
          <div class="product-name">${escapeHtml(cat.name)}</div>
          <div class="product-sub">/${escapeHtml(cat.slug)} • ${(cat.topProducts || []).length} books</div>
        </div>
        <span class="score-badge ${cat.seoTitle ? "score-high" : "score-low"}">${
        cat.seoTitle ? "SEO OK" : "No SEO"
      }</span>
      `;
      item.addEventListener("click", () => {
        selectedCat = cat;
        renderList();
        $("catSelectedTitle").textContent = cat.name;
        $("catSeoTitle").value = cat.seoTitle || "";
        $("catSeoDesc").value = cat.seoDescription || "";
        $("catIntro").value = "";
        $("catInternalLinks").textContent = (cat.topProducts || [])
          .map(p => `${p.name} (/products/${p.slug})`)
          .join(" • ") || "No products yet";
      });
      listEl.appendChild(item);
    });
  }

  async function generateCategorySeo() {
    if (!selectedCat) {
      showToast("Select a category first.", "error");
      return;
    }
    const btn = $("btnCatGenerate");
    btn.disabled = true;
    try {
      const res = await api.generateCategorySeo({
        name: selectedCat.name,
        examType: $("catExamTemplate").value,
        topProducts: selectedCat.topProducts || [],
      });
      $("catSeoTitle").value = res.seoTitle || "";
      $("catSeoDesc").value = res.seoDescription || "";
      $("catIntro").value = res.intro || "";

      const faqsEl = $("catFaqsPreview");
      faqsEl.innerHTML = "";
      (res.faqs || []).forEach(f => {
        const div = document.createElement("div");
        div.className = "faq-item";
        div.innerHTML = `<strong>${escapeHtml(f.question)}</strong><div class="muted-text">${escapeHtml(
          f.answer,
        )}</div>`;
        faqsEl.appendChild(div);
      });
      showToast(`Generated category SEO (${res.source})`, "success");
    } catch (err) {
      showToast(`Category generation failed: ${err.message}`, "error");
    } finally {
      btn.disabled = false;
    }
  }

  async function publishCategory() {
    if (!selectedCat) {
      showToast("Select a category first.", "error");
      return;
    }
    const btn = $("btnCatPublish");
    btn.disabled = true;
    try {
      await api.publishCategory({
        categoryId: selectedCat.id,
        seoTitle: $("catSeoTitle").value.trim(),
        seoDescription: $("catSeoDesc").value.trim(),
        description: $("catIntro").value.trim(),
      });
      showToast(`Published category "${selectedCat.name}" to Saleor!`, "success");
      await loadCategories();
    } catch (err) {
      showToast(`Category publish failed: ${err.message}`, "error");
    } finally {
      btn.disabled = false;
    }
  }

  function init() {
    $("btnCatRefresh").addEventListener("click", loadCategories);
    $("btnCatGenerate").addEventListener("click", generateCategorySeo);
    $("btnCatPublish").addEventListener("click", publishCategory);
  }

  return {
    init,
    loadIfNeeded: () => {
      if (!loadedOnce) loadCategories();
    },
  };
}
