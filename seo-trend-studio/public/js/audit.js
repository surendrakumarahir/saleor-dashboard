/**
 * SEO Health Score (0-100) & Product Audit Filters
 */

export function extractPlainTextFromEditorJs(raw) {
  if (!raw) return "";
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed?.blocks)) {
      return parsed.blocks
        .map(b => {
          if (b.type === "list" && Array.isArray(b.data?.items)) {
            return b.data.items.join(" ");
          }
          return b.data?.text || "";
        })
        .join("\n")
        .replace(/<[^>]+>/g, " ")
        .trim();
    }
  } catch {
    // Plain text fallback
  }
  return String(raw).replace(/<[^>]+>/g, " ").trim();
}

export function parseJsonMeta(value, fallback = []) {
  if (!value) return fallback;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function calculateSeoScore({
  seoTitle = "",
  seoDescription = "",
  description = "",
  examTags = [],
  faqs = [],
  primaryKeyword = "",
}) {
  const checks = [];
  let score = 0;

  const titleLen = seoTitle.trim().length;
  const titleIdeal = titleLen >= 45 && titleLen <= 65;
  if (titleIdeal) score += 20;
  else if (titleLen > 0) score += 10;
  checks.push({
    label: `SEO Title (${titleLen}/60 chars)`,
    pass: titleIdeal,
  });

  const hasKeywordInTitle =
    primaryKeyword && seoTitle.toLowerCase().includes(primaryKeyword.toLowerCase().split(" ")[0]);
  if (hasKeywordInTitle) score += 10;
  checks.push({
    label: "Keyword in Title",
    pass: Boolean(hasKeywordInTitle),
  });

  const descLen = seoDescription.trim().length;
  const descIdeal = descLen >= 130 && descLen <= 165;
  if (descIdeal) score += 20;
  else if (descLen > 0) score += 10;
  checks.push({
    label: `Meta Desc (${descLen}/160 chars)`,
    pass: descIdeal,
  });

  const hasCtaOrPrice = /₹|price|buy|order|edition|india|delivery/i.test(seoDescription);
  if (hasCtaOrPrice) score += 10;
  checks.push({
    label: "Price / CTA in Meta",
    pass: hasCtaOrPrice,
  });

  const plainDesc = extractPlainTextFromEditorJs(description);
  const descWords = plainDesc ? plainDesc.split(/\s+/).length : 0;
  const goodDesc = descWords >= 120;
  if (goodDesc) score += 15;
  else if (descWords >= 35) score += 10;
  else if (descWords > 0) score += 5;
  checks.push({
    label: `Description (${descWords}/200+ words)`,
    pass: goodDesc,
  });

  const hasTags = Array.isArray(examTags) && examTags.length >= 3;
  if (hasTags) score += 10;
  checks.push({
    label: `Exam/Search Tags (${examTags.length})`,
    pass: hasTags,
  });

  const hasFaqs = Array.isArray(faqs) && faqs.length >= 3;
  if (hasFaqs) score += 15;
  else if (faqs.length > 0) score += 7;
  checks.push({
    label: `FAQs for Schema (${faqs.length})`,
    pass: hasFaqs,
  });

  return { score: Math.min(score, 100), checks };
}

export function scoreProduct(product) {
  const examTags = parseJsonMeta(product.metaMap?.exam_tags, []);
  const faqs = parseJsonMeta(product.metaMap?.faqs, []);
  return calculateSeoScore({
    seoTitle: product.seoTitle || "",
    seoDescription: product.seoDescription || "",
    description: product.description || "",
    examTags,
    faqs,
    primaryKeyword: product.name || "",
  }).score;
}

export function matchesAuditFilter(product, filter) {
  if (filter === "all") return true;
  if (filter === "missing-title") return !product.seoTitle || !product.seoTitle.trim();
  if (filter === "missing-meta") return !product.seoDescription || !product.seoDescription.trim();
  if (filter === "missing-faqs") {
    const faqs = parseJsonMeta(product.metaMap?.faqs, []);
    return faqs.length === 0;
  }
  if (filter === "outdated") {
    if (!product.updatedAt) return false;
    const days = (Date.now() - new Date(product.updatedAt).getTime()) / (1000 * 60 * 60 * 24);
    return days > 90;
  }
  return true;
}
