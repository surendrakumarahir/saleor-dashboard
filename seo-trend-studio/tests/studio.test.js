import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCompetitorGap, parseDuckDuckGoSerpHtml } from "../lib/competitor.js";
import { extractPageSeoSignals } from "../lib/crawler.js";
import { extractSlugFromUrl } from "../lib/gsc.js";
import { verifyBookByIsbn } from "../lib/isbn.js";
import {
  applyInternalLinksToHtml,
  detectOrphanPages,
  scanBlogForInternalLinks,
} from "../lib/linker.js";
import {
  buildStructuredPdpPrompt,
  detectLanguageMode,
  validateGeneratedPdp,
} from "../lib/prompts.js";
import { analyzeContentQuality, jaccardSimilarity } from "../lib/quality.js";
import { findBookOpportunities } from "../lib/rankTracker.js";
import { assertSafeExternalUrl } from "../lib/security.js";

test("quality.js: jaccardSimilarity & analyzeContentQuality", () => {
  // Arrange
  const textA = "Atomic Habits by James Clear is a practical guide to building good habits.";
  const textB = "Atomic Habits by James Clear is a practical guide to breaking bad habits.";

  // Act
  const sim = jaccardSimilarity(textA, textB);
  const analysis = analyzeContentQuality({
    description: `${textA} Ye kitab padhni chahiye sabhi students ko.`,
    referenceText: textB,
    targetKeyword: "atomic habits",
    isPdp: true,
  });

  // Assert
  assert.ok(sim > 0.5 && sim < 1);
  assert.equal(analysis.languageMix, "Hinglish + English");
  assert.ok(analysis.wordCount > 10);
  assert.ok(analysis.warnings.some(w => w.includes("200+")));
});

test("prompts.js: detectLanguageMode, competitor context & validateGeneratedPdp", () => {
  // Arrange
  const mode = detectLanguageMode({ bookTitle: "Samanya Hindi Vigyan" });
  const prompt = buildStructuredPdpPrompt({
    bookTitle: "38 Years NEET Physics",
    price: "499",
    competitors: [{ domain: "amazon.in", title: "38 Years NEET Physics Book", priceInr: 520 }],
  });

  // Act
  const validResult = validateGeneratedPdp({
    seoTitle: "38 Years NEET Physics PYQ Book | Buy Online | EasyToPick",
    seoDescription:
      "Buy 38 Years NEET Physics PYQ Book online in India at ₹499. 100% genuine latest edition with fast pan-India delivery & COD on EasyToPick.in.",
    highlights: "Good book.",
    faqs: [
      { question: "Q1?", answer: "A1" },
      { question: "Q2?", answer: "A2" },
      { question: "Q3?", answer: "A3" },
    ],
  });
  const invalidResult = validateGeneratedPdp({
    seoTitle: "Short",
    seoDescription: "Too short",
    highlights: "Contains guaranteed rank 1 claim",
    faqs: [],
  });

  // Assert
  assert.equal(mode, "Hinglish / Hindi-friendly");
  assert.ok(prompt.includes("COMPETITOR SERP TITLES IN INDIA"));
  assert.equal(validResult.valid, true);
  assert.equal(invalidResult.valid, false);
  assert.ok(invalidResult.errors.some(e => e.includes("banned phrase")));
});

test("linker.js: scanBlogForInternalLinks, applyInternalLinksToHtml & detectOrphanPages", () => {
  // Arrange
  const products = [
    { id: "1", name: "Atomic Habits", slug: "atomic-habits" },
    { id: "2", name: "Rich Dad Poor Dad", slug: "rich-dad-poor-dad" },
  ];
  const blogHtml = `<h2>Top Self Help Books</h2><p>Students love Atomic Habits for daily routine. Already linked <a href="/products/rich-dad-poor-dad">Rich Dad Poor Dad</a>.</p>`;

  // Act
  const suggestions = scanBlogForInternalLinks({ blogHtml, products });
  const applied = applyInternalLinksToHtml({ blogHtml, suggestions });
  const orphans = detectOrphanPages({
    products,
    blogs: [{ id: "b1", title: "Guide", slug: "guide", contentHtml: applied.updatedHtml }],
  });

  // Assert
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].slug, "atomic-habits");
  assert.equal(applied.appliedCount, 1);
  assert.ok(applied.updatedHtml.includes('<a href="/products/atomic-habits">Atomic Habits</a>'));
  assert.equal(orphans.orphanProducts.length, 0);
});

test("isbn.js: rejects invalid ISBN lengths", async () => {
  // Arrange & Act & Assert
  await assert.rejects(() => verifyBookByIsbn("12345"), /valid 10 or 13 digit ISBN/);
});

test("competitor.js: parseDuckDuckGoSerpHtml extracts title, domain, and INR price", () => {
  // Arrange
  const mockHtml = `<a class="result__a" href="https://www.amazon.in/dp/B001">Atomic Habits Paperback ₹399</a><a class="result__snippet">Best price in India</a>`;

  // Act
  const parsed = parseDuckDuckGoSerpHtml(mockHtml);

  // Assert
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].domain, "amazon.in");
  assert.equal(parsed[0].priceInr, 399);
});

test("gsc.js: extractSlugFromUrl extracts product slug cleanly", () => {
  // Arrange & Act
  const slug = extractSlugFromUrl("https://easytopick.in/products/atomic-habits-paperback?ref=1", "https://easytopick.in");

  // Assert
  assert.equal(slug, "atomic-habits-paperback");
});

test("security.js: assertSafeExternalUrl blocks SSRF private/localhost URLs and allows easytopick.in", () => {
  assert.throws(() => assertSafeExternalUrl("http://127.0.0.1:8000/graphql/"), /SSRF/);
  assert.throws(() => assertSafeExternalUrl("http://192.168.1.10/admin"), /SSRF/);
  assert.throws(() => assertSafeExternalUrl("http://localhost:9010"), /SSRF/);
  assert.throws(() => assertSafeExternalUrl("https://evil.com/test", ["easytopick.in"]), /allowed crawl domain/);
  assert.equal(
    assertSafeExternalUrl("https://easytopick.in/products/neet-book", ["easytopick.in"]),
    "https://easytopick.in/products/neet-book",
  );
});

test("crawler.js: extractPageSeoSignals detects missing canonical, missing alt, noindex, and invalid JSON-LD", () => {
  const html = `<html><head><title>NEET Book</title><meta name="robots" content="noindex"><script type="application/ld+json">{bad json</script></head><body><h1>One</h1><h1>Two</h1><img src="/a.jpg"><a href="/products/p1">P1</a></body></html>`;
  const signals = extractPageSeoSignals(html, "https://easytopick.in/test", 200, 120, {});

  assert.equal(signals.title, "NEET Book");
  assert.equal(signals.canonical, "");
  assert.equal(signals.h1Count, 2);
  assert.equal(signals.isNoindex, true);
  assert.equal(signals.missingAltCount, 1);
  assert.equal(signals.invalidJsonLdCount, 1);
  assert.equal(signals.internalLinks.length, 1);
});

test("rankTracker.js & competitor.js: findBookOpportunities and analyzeCompetitorGap", () => {
  const opp = findBookOpportunities({
    keyword: "NEET UG 2027 Biology",
    products: [{ id: "1", name: "NCERT Biology Class 12", slug: "ncert-biology", seoTitle: "", seoDescription: "" }],
    categories: [],
  });
  const gap = analyzeCompetitorGap({
    query: "neet biology",
    competitors: [{ title: "NCERT Fingertips Biology Latest Edition", snippet: "MTG Objective" }],
    ourTitle: "Biology Book",
    ourDesc: "Buy online",
  });

  assert.equal(opp.matchingProducts.length, 1);
  assert.equal(opp.missingProductOpportunity, false);
  assert.ok(gap.missingTerms.includes("fingertips") || gap.missingTerms.includes("objective"));
});
