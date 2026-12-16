/**
 * Internal Linking Engine & Orphan Page Detector
 */

export function scanBlogForInternalLinks({ blogHtml = "", products = [] }) {
  const suggestions = [];
  const lowerHtml = blogHtml.toLowerCase();

  for (const product of products) {
    const name = (product.name || "").trim();
    const slug = (product.slug || "").trim();
    if (!name || !slug || name.length < 4) continue;

    const targetHref = `/products/${slug}`;
    const alreadyLinked = lowerHtml.includes(targetHref.toLowerCase());
    const mentioned = lowerHtml.includes(name.toLowerCase());

    if (mentioned && !alreadyLinked) {
      suggestions.push({
        productId: product.id,
        productName: name,
        slug,
        href: targetHref,
        anchorText: name,
      });
    }
  }

  return suggestions;
}

export function detectOrphanPages({ products = [], blogs = [] }) {
  const linkedProductSlugs = new Set();
  const linkedBlogSlugs = new Set();

  for (const b of blogs) {
    const html = (b.contentHtml || b.content || "").toLowerCase();
    for (const p of products) {
      if (p.slug && html.includes(`/products/${p.slug.toLowerCase()}`)) {
        linkedProductSlugs.add(p.slug);
      }
    }
    for (const other of blogs) {
      if (other.id !== b.id && other.slug && html.includes(`/blogs/${other.slug.toLowerCase()}`)) {
        linkedBlogSlugs.add(other.slug);
      }
    }
  }

  const orphanProducts = products
    .filter(p => p.slug && !linkedProductSlugs.has(p.slug))
    .map(p => ({ id: p.id, name: p.name, slug: p.slug, type: "product" }));

  const orphanBlogs = blogs
    .filter(b => b.slug && !linkedBlogSlugs.has(b.slug))
    .map(b => ({ id: b.id, title: b.title, slug: b.slug, type: "blog" }));

  return {
    orphanProducts,
    orphanBlogs,
    totalOrphans: orphanProducts.length + orphanBlogs.length,
  };
}

export function suggestRelatedForProduct({ product, allProducts = [], allBlogs = [] }) {
  const pName = (product?.name || "").toLowerCase();
  const pCat = (product?.category?.name || "").toLowerCase();

  const relatedBlogs = allBlogs
    .filter(b => {
      const txt = `${b.title || ""} ${b.excerpt || ""}`.toLowerCase();
      return (pName && txt.includes(pName.split(" ")[0])) || (pCat && txt.includes(pCat));
    })
    .slice(0, 5)
    .map(b => ({ title: b.title, href: `/blogs/${b.slug}` }));

  const relatedProducts = allProducts
    .filter(p => p.id !== product?.id && p.category?.name && p.category.name.toLowerCase() === pCat)
    .slice(0, 5)
    .map(p => ({ name: p.name, href: `/products/${p.slug}` }));

  return { relatedBlogs, relatedProducts };
}

export function applyInternalLinksToHtml({ blogHtml = "", suggestions = [] }) {
  let updatedHtml = String(blogHtml || "");
  let appliedCount = 0;

  for (const s of suggestions) {
    const name = (s.anchorText || s.productName || "").trim();
    const href = (s.href || "").trim();
    if (!name || !href) continue;

    // Skip if already linked
    if (updatedHtml.toLowerCase().includes(href.toLowerCase())) continue;

    // Split by HTML tags/anchors/headings so we only link plain text inside paragraphs/lists
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`\\b(${escaped})\\b`, "i");

    let replaced = false;
    let inAnchorOrHeading = false;
    const tokens = updatedHtml.split(/(<[^>]+>)/g);

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.startsWith("<")) {
        if (/^<(a|h[1-6])\b/i.test(tok)) inAnchorOrHeading = true;
        else if (/^<\/(a|h[1-6])>/i.test(tok)) inAnchorOrHeading = false;
        continue;
      }
      if (!inAnchorOrHeading && !replaced && regex.test(tok)) {
        tokens[i] = tok.replace(regex, `<a href="${href}">$1</a>`);
        replaced = true;
        appliedCount++;
      }
    }

    if (replaced) {
      updatedHtml = tokens.join("");
    }
  }

  return { updatedHtml, appliedCount };
}

export function buildTopicClusters({ products = [], blogs = [] }) {
  const clusters = new Map();

  for (const p of products) {
    const cat = p.category?.name || "General Books";
    if (!clusters.has(cat)) {
      clusters.set(cat, {
        pillarName: cat,
        pillarSlug: p.category?.slug || "",
        products: [],
        supportingBlogs: [],
      });
    }
    clusters.get(cat).products.push({ id: p.id, name: p.name, slug: p.slug });
  }

  for (const b of blogs) {
    const cat = b.primaryCategory?.name || "General Books";
    if (!clusters.has(cat)) {
      clusters.set(cat, {
        pillarName: cat,
        pillarSlug: "",
        products: [],
        supportingBlogs: [],
      });
    }
    clusters.get(cat).supportingBlogs.push({ id: b.id, title: b.title, slug: b.slug });
  }

  return [...clusters.values()].slice(0, 20);
}
