/**
 * Dual-Source ISBN Enrichment (Google Books + Open Library)
 */

import { requestWithRetry } from "./httpClient.js";

function cleanIsbn(raw) {
  return String(raw || "").replace(/[^0-9Xx]/g, "").toUpperCase();
}

async function fetchGoogleBooksByIsbn(isbn) {
  try {
    const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}`;
    const res = await requestWithRetry(url, { timeoutMs: 12000 }, 2);
    if (res.status !== 200) return null;
    const data = JSON.parse(res.body);
    const info = data.items?.[0]?.volumeInfo;
    if (!info) return null;

    return {
      source: "Google Books",
      title: info.title || "",
      author: (info.authors || []).join(", "),
      publisher: info.publisher || "",
      pages: info.pageCount || null,
      language: info.language || "",
      publishedDate: info.publishedDate || "",
      binding: info.printType || "",
      cover: info.imageLinks?.thumbnail || "",
      description: info.description || "",
    };
  } catch {
    return null;
  }
}

async function fetchOpenLibraryByIsbn(isbn) {
  try {
    const url = `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(
      isbn,
    )}&format=json&jscmd=data`;
    const res = await requestWithRetry(url, { timeoutMs: 12000 }, 2);
    if (res.status !== 200) return null;
    const data = JSON.parse(res.body);
    const info = data[`ISBN:${isbn}`];
    if (!info) return null;

    return {
      source: "Open Library",
      title: info.title || "",
      author: (info.authors || []).map(a => a.name).filter(Boolean).join(", "),
      publisher: (info.publishers || []).map(p => p.name).filter(Boolean).join(", "),
      pages: info.number_of_pages || null,
      language: "",
      publishedDate: info.publish_date || "",
      binding: info.physical_format || "",
      cover: info.cover?.medium || info.cover?.large || "",
      description: "",
    };
  } catch {
    return null;
  }
}

export async function verifyBookByIsbn(rawIsbn) {
  const isbn = cleanIsbn(rawIsbn);
  if (!isbn || (isbn.length !== 10 && isbn.length !== 13)) {
    throw new Error("Please enter a valid 10 or 13 digit ISBN.");
  }

  const [gb, ol] = await Promise.all([
    fetchGoogleBooksByIsbn(isbn),
    fetchOpenLibraryByIsbn(isbn),
  ]);

  const sources = [gb, ol].filter(Boolean);
  if (sources.length === 0) {
    return {
      isbn,
      found: false,
      confidenceScore: 0,
      conflicts: [],
      merged: null,
      sources: [],
    };
  }

  const conflicts = [];
  const mergeField = (field, label) => {
    const v1 = gb?.[field];
    const v2 = ol?.[field];
    if (v1 && v2 && String(v1).toLowerCase() !== String(v2).toLowerCase()) {
      conflicts.push({ field, label, googleBooks: v1, openLibrary: v2 });
    }
    return v1 || v2 || "";
  };

  const merged = {
    isbn,
    title: mergeField("title", "Title"),
    author: mergeField("author", "Author"),
    publisher: mergeField("publisher", "Publisher"),
    pages: mergeField("pages", "Page Count") || null,
    language: mergeField("language", "Language"),
    publishedDate: mergeField("publishedDate", "Published Date"),
    binding: mergeField("binding", "Binding / Format"),
    cover: gb?.cover || ol?.cover || "",
    description: gb?.description || "",
  };

  let confidenceScore = sources.length === 2 ? 90 : 60;
  confidenceScore = Math.max(30, confidenceScore - conflicts.length * 10);

  return {
    isbn,
    found: true,
    confidenceScore,
    conflicts,
    merged,
    sources: sources.map(s => s.source),
  };
}
