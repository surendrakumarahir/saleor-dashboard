/**
 * Image SEO Auditor (Missing Alt, File Size via HEAD, Non-descriptive Filenames)
 */

import { requestWithRetry } from "./httpClient.js";

function isNonDescriptiveFilename(url) {
  try {
    const pathname = new URL(url).pathname;
    const base = pathname.split("/").pop() || "";
    return /^(img|image|photo|dsc|pic|whatsapp|screenshot|\d+)[_-]?\d*\.[a-z0-9]+$/i.test(base);
  } catch {
    return false;
  }
}

export function buildAutoAltText({ bookName, author, publisher, edition }) {
  const parts = [bookName || "Book"];
  if (author) parts.push(`by ${author}`);
  const tail = [publisher, edition].filter(Boolean).join(" ");
  if (tail) parts.push(`- ${tail}`);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export async function auditProductImages(products = []) {
  const report = [];
  const altCounts = new Map();

  for (const p of products) {
    for (const m of p.media || []) {
      const a = (m.alt || "").trim().toLowerCase();
      if (a) altCounts.set(a, (altCounts.get(a) || 0) + 1);
    }
  }

  for (const product of products.slice(0, 40)) {
    const mediaList = product.media || [];
    if (mediaList.length === 0) continue;

    let author = "";
    let publisher = "";
    let edition = "";
    for (const attr of product.attributes || []) {
      const slug = (attr.attribute?.slug || "").toLowerCase();
      const val = (attr.values || []).map(v => v.name).join(", ");
      if (!val) continue;
      if (slug.includes("author")) author = val;
      else if (slug.includes("publisher")) publisher = val;
      else if (slug.includes("edition") || slug.includes("binding")) edition = val;
    }

    for (const m of mediaList) {
      const missingAlt = !m.alt || !m.alt.trim();
      const duplicateAlt =
        !missingAlt && (altCounts.get(m.alt.trim().toLowerCase()) || 0) > 1;
      const badFilename = isNonDescriptiveFilename(m.url);
      let sizeKb = null;
      let largeFile = false;
      let brokenImage = false;

      if (m.url && m.url.startsWith("http")) {
        try {
          const headRes = await requestWithRetry(m.url, { method: "HEAD", timeoutMs: 5000 }, 1);
          if (headRes.status >= 400) brokenImage = true;
          const len = parseInt(headRes.headers?.["content-length"] || "0", 10);
          if (len > 0) {
            sizeKb = Math.round(len / 1024);
            largeFile = sizeKb > 250;
          }
        } catch {
          // Ignore HEAD failure
        }
      }

      if (missingAlt || duplicateAlt || badFilename || largeFile || brokenImage) {
        report.push({
          productId: product.id,
          productName: product.name,
          mediaId: m.id,
          url: m.url,
          currentAlt: m.alt || "",
          suggestedAlt: buildAutoAltText({ bookName: product.name, author, publisher, edition }),
          missingAlt,
          duplicateAlt,
          badFilename,
          brokenImage,
          sizeKb,
          largeFile,
        });
      }
    }
  }

  return report;
}
