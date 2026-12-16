/**
 * Editable FAQs, Blog Outlines & Google SERP Snippet Preview Renderer
 */

import { escapeHtml } from "./trends.js";

export function renderFaqList(container, faqs, onChange) {
  container.innerHTML = "";
  if (!faqs || faqs.length === 0) {
    container.innerHTML = `<span class="muted-text">No FAQs yet. Generate with AI or click + Add FAQ.</span>`;
    return;
  }

  faqs.forEach((faq, index) => {
    const item = document.createElement("div");
    item.className = "faq-item";

    const head = document.createElement("div");
    head.className = "faq-item-head";
    head.innerHTML = `<span class="field-label">FAQ #${index + 1}</span>`;

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-ghost btn-xs";
    delBtn.textContent = "Remove";
    delBtn.addEventListener("click", () => {
      const next = faqs.filter((_, i) => i !== index);
      onChange(next);
    });
    head.appendChild(delBtn);

    const qInput = document.createElement("input");
    qInput.type = "text";
    qInput.placeholder = "Question...";
    qInput.value = faq.question || "";
    qInput.addEventListener("input", e => {
      faqs[index].question = e.target.value;
      onChange(faqs, { skipRender: true });
    });

    const aInput = document.createElement("textarea");
    aInput.rows = 2;
    aInput.placeholder = "Answer...";
    aInput.value = faq.answer || "";
    aInput.addEventListener("input", e => {
      faqs[index].answer = e.target.value;
      onChange(faqs, { skipRender: true });
    });

    item.appendChild(head);
    item.appendChild(qInput);
    item.appendChild(aInput);
    container.appendChild(item);
  });
}

export function buildFaqJsonLd(faqs) {
  const valid = (faqs || []).filter(f => f.question?.trim() && f.answer?.trim());
  return JSON.stringify(
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: valid.map(f => ({
        "@type": "Question",
        name: f.question.trim(),
        acceptedAnswer: {
          "@type": "Answer",
          text: f.answer.trim(),
        },
      })),
    },
    null,
    2,
  );
}

export function buildBookProductJsonLd({
  bookTitle,
  author,
  publisher,
  edition,
  isbn,
  pages,
  language,
  price,
  slug,
  categoryName = "Books",
  seoDescription,
  thumbnailUrl,
  faqs = [],
  ratingValue = null,
  reviewCount = null,
  storefrontUrl = "https://easytopick.in",
}) {
  const cleanUrl = `${storefrontUrl}/products/${slug || "book"}`;
  const nextYear = new Date();
  nextYear.setFullYear(nextYear.getFullYear() + 1);

  const bookProduct = {
    "@context": "https://schema.org",
    "@type": ["Book", "Product"],
    name: bookTitle || "Book",
    description: seoDescription || "",
    url: cleanUrl,
    ...(thumbnailUrl ? { image: thumbnailUrl } : {}),
    ...(isbn ? { isbn } : {}),
    ...(pages ? { numberOfPages: Number(pages) } : {}),
    ...(language ? { inLanguage: language } : {}),
    ...(edition ? { bookEdition: edition, bookFormat: "https://schema.org/Paperback" } : {}),
    ...(author ? { author: { "@type": "Person", name: author } } : {}),
    ...(publisher ? { publisher: { "@type": "Organization", name: publisher } } : {}),
    ...(ratingValue && reviewCount
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: String(ratingValue),
            reviewCount: String(reviewCount),
          },
        }
      : {}),
    offers: {
      "@type": "Offer",
      priceCurrency: "INR",
      price: price || "0",
      priceValidUntil: nextYear.toISOString().slice(0, 10),
      itemCondition: "https://schema.org/NewCondition",
      availability: "https://schema.org/InStock",
      url: cleanUrl,
    },
  };

  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: storefrontUrl },
      { "@type": "ListItem", position: 2, name: categoryName, item: `${storefrontUrl}/categories` },
      { "@type": "ListItem", position: 3, name: bookTitle || "Book", item: cleanUrl },
    ],
  };

  const orgWebsite = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", name: "EasyToPick.in", url: storefrontUrl },
      {
        "@type": "WebSite",
        name: "EasyToPick.in",
        url: storefrontUrl,
        potentialAction: {
          "@type": "SearchAction",
          target: `${storefrontUrl}/search?q={search_term_string}`,
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };

  const graph = [bookProduct, breadcrumb, orgWebsite];
  if (Array.isArray(faqs) && faqs.length > 0) {
    graph.push(JSON.parse(buildFaqJsonLd(faqs)));
  }

  return JSON.stringify(graph, null, 2);
}

export function validateJsonLdSuite({ bookTitle, price, seoDescription, isbn }) {
  const warnings = [];
  if (!bookTitle?.trim()) warnings.push("Missing book name");
  if (!price?.trim()) warnings.push("Missing INR price");
  if (!seoDescription?.trim()) warnings.push("Missing description");
  if (!isbn?.trim()) warnings.push("ISBN not set (recommended for Book rich results)");
  return warnings;
}

export function renderBlogIdeas(container, blogs, onCopy, onOpenInStudio) {
  container.innerHTML = "";
  if (!blogs || blogs.length === 0) {
    container.innerHTML = `<span class="muted-text">Click "Generate SEO &amp; Blogs" to get high-traffic blog outlines.</span>`;
    return;
  }

  blogs.forEach(blog => {
    const card = document.createElement("div");
    card.className = "blog-item";

    const head = document.createElement("div");
    head.className = "blog-item-head";

    const titleEl = document.createElement("div");
    titleEl.className = "blog-title";
    titleEl.textContent = blog.title || "Untitled Blog Idea";

    const actionsWrap = document.createElement("div");
    actionsWrap.className = "card-actions";

    if (onOpenInStudio) {
      const studioBtn = document.createElement("button");
      studioBtn.type = "button";
      studioBtn.className = "btn btn-primary btn-xs";
      studioBtn.textContent = "Write & Publish →";
      studioBtn.addEventListener("click", () => onOpenInStudio(blog));
      actionsWrap.appendChild(studioBtn);
    }

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-ghost btn-xs";
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", () => {
      const text = [
        `Title: ${blog.title}`,
        `Target Keyword: ${blog.targetKeyword || ""}`,
        "",
        "Outline:",
        ...(blog.outline || []).map(h => `- ${h}`),
        "",
        `Internal Links: ${(blog.internalLinks || []).join(", ")}`,
      ].join("\n");
      onCopy(text, "Blog outline copied!");
    });
    actionsWrap.appendChild(copyBtn);

    head.appendChild(titleEl);
    head.appendChild(actionsWrap);
    card.appendChild(head);

    if (blog.targetKeyword) {
      const kwEl = document.createElement("div");
      kwEl.className = "muted-text";
      kwEl.innerHTML = `Target Keyword: <strong>${escapeHtml(blog.targetKeyword)}</strong>`;
      card.appendChild(kwEl);
    }

    if (Array.isArray(blog.outline) && blog.outline.length > 0) {
      const ul = document.createElement("ul");
      ul.className = "blog-outline";
      blog.outline.forEach(h => {
        const li = document.createElement("li");
        li.textContent = h;
        ul.appendChild(li);
      });
      card.appendChild(ul);
    }

    if (Array.isArray(blog.internalLinks) && blog.internalLinks.length > 0) {
      const linksEl = document.createElement("div");
      linksEl.className = "muted-text";
      linksEl.textContent = `Internal Links: ${blog.internalLinks.join(" • ")}`;
      card.appendChild(linksEl);
    }

    container.appendChild(card);
  });
}
