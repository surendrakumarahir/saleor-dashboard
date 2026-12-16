/**
 * Trends, Google Autocomplete (gl=in) & Storefront Search Insights Renderer
 */

export function renderSelectedKeywords(container, countEl, selectedKeywords, onToggle) {
  countEl.textContent = String(selectedKeywords.length);
  container.innerHTML = "";

  if (selectedKeywords.length === 0) {
    container.classList.add("empty-chips");
    container.textContent = "Click any suggestion chip below to select keywords for AI generation.";
    return;
  }

  container.classList.remove("empty-chips");
  selectedKeywords.forEach(kw => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "kw-chip selected";
    btn.innerHTML = `<span>${escapeHtml(kw)}</span><span class="kw-tag">✕</span>`;
    btn.addEventListener("click", () => onToggle(kw));
    container.appendChild(btn);
  });
}

export function renderAutocompleteChips(
  container,
  suggestions,
  activeCategory,
  selectedKeywords,
  onToggle,
) {
  container.innerHTML = "";

  const filtered =
    activeCategory === "all"
      ? suggestions
      : suggestions.filter(item => item.category === activeCategory);

  if (filtered.length === 0) {
    container.innerHTML = `<span class="muted-text">No suggestions in this category.</span>`;
    return;
  }

  const selectedSet = new Set(selectedKeywords.map(k => k.toLowerCase()));

  filtered.forEach(item => {
    const isSelected = selectedSet.has(item.keyword.toLowerCase());
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `kw-chip${isSelected ? " selected" : ""}`;
    btn.innerHTML = `<span>${escapeHtml(item.keyword)}</span><span class="kw-tag">${escapeHtml(
      item.category,
    )}</span>`;
    btn.addEventListener("click", () => onToggle(item.keyword));
    container.appendChild(btn);
  });
}

export function renderTrendsData(container, badgeEl, trendsData, selectedKeywords, onToggle) {
  container.innerHTML = "";
  const isSerp = trendsData.source === "serpapi";
  badgeEl.textContent = isSerp ? "SerpApi Live (IN)" : "Fallback Mode (IN)";
  badgeEl.className = `pill ${isSerp ? "pill-ok" : "pill-warn"}`;

  if (trendsData.message) {
    const note = document.createElement("div");
    note.className = "trends-note";
    note.textContent = trendsData.message;
    container.appendChild(note);
  }

  const renderGroup = (title, items) => {
    if (!items || items.length === 0) return;
    const heading = document.createElement("div");
    heading.className = "field-label";
    heading.textContent = title;
    container.appendChild(heading);

    const wrap = document.createElement("div");
    wrap.className = "chip-container";
    const selectedSet = new Set(selectedKeywords.map(k => k.toLowerCase()));

    items.slice(0, 12).forEach(item => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isSelected = selectedSet.has(item.query.toLowerCase());
      btn.className = `kw-chip${isSelected ? " selected" : ""}`;
      btn.innerHTML = `<span>${escapeHtml(item.query)}</span><span class="kw-tag">${escapeHtml(
        String(item.value),
      )}</span>`;
      btn.addEventListener("click", () => onToggle(item.query));
      wrap.appendChild(btn);
    });

    container.appendChild(wrap);
  };

  renderGroup("Rising Queries (India)", trendsData.risingQueries);
  renderGroup("Top Queries (India)", trendsData.topQueries);

  if (
    (!trendsData.risingQueries || trendsData.risingQueries.length === 0) &&
    (!trendsData.topQueries || trendsData.topQueries.length === 0)
  ) {
    const linkBtn = document.createElement("a");
    linkBtn.className = "btn btn-secondary btn-sm";
    linkBtn.href = trendsData.trendsExploreUrl;
    linkBtn.target = "_blank";
    linkBtn.rel = "noopener noreferrer";
    linkBtn.textContent = "Inspect Live Chart on Google Trends (India) ↗";
    container.appendChild(linkBtn);
  }
}

export function renderStorefrontSearches(container, data, onSelectQuery) {
  container.innerHTML = "";
  if (!data.available) {
    container.innerHTML = `<div class="trends-note">${escapeHtml(
      data.message || "Storefront search analytics endpoint not connected.",
    )}</div>`;
    return;
  }

  const renderList = (label, list) => {
    if (!Array.isArray(list) || list.length === 0) return;
    const title = document.createElement("div");
    title.className = "field-label";
    title.textContent = label;
    container.appendChild(title);

    const wrap = document.createElement("div");
    wrap.className = "chip-container";
    list.slice(0, 10).forEach(entry => {
      const term = typeof entry === "string" ? entry : entry.query || entry.term;
      if (!term) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "kw-chip";
      btn.textContent = term;
      btn.addEventListener("click", () => onSelectQuery(term));
      wrap.appendChild(btn);
    });
    container.appendChild(wrap);
  };

  renderList("Top Storefront Searches", data.topSearches);
  renderList("0-Result Searches (Content Gaps)", data.zeroResultSearches);
}

export function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
