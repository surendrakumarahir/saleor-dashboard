/**
 * Structured Gemini Prompts, Anti-Hallucination Rules, Validation & Retry
 */

export const BANNED_WORDS = [
  "guaranteed rank 1",
  "100% selection guarantee",
  "leaked paper",
  "free pdf download",
  "pirated",
];

export const PDP_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    seoTitle: { type: "STRING" },
    seoDescription: { type: "STRING" },
    examTags: { type: "ARRAY", items: { type: "STRING" } },
    highlights: { type: "STRING" },
    faqs: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          question: { type: "STRING" },
          answer: { type: "STRING" },
        },
        required: ["question", "answer"],
      },
    },
    blogs: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          targetKeyword: { type: "STRING" },
          outline: { type: "ARRAY", items: { type: "STRING" } },
          internalLinks: { type: "ARRAY", items: { type: "STRING" } },
        },
        required: ["title", "targetKeyword", "outline", "internalLinks"],
      },
    },
  },
  required: ["seoTitle", "seoDescription", "examTags", "highlights", "faqs", "blogs"],
};

export const BLOG_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    slug: { type: "STRING" },
    excerpt: { type: "STRING" },
    contentHtml: { type: "STRING" },
    seoTitle: { type: "STRING" },
    seoDescription: { type: "STRING" },
    faqs: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          question: { type: "STRING" },
          answer: { type: "STRING" },
        },
        required: ["question", "answer"],
      },
    },
  },
  required: ["title", "slug", "excerpt", "contentHtml", "seoTitle", "seoDescription", "faqs"],
};

export function detectLanguageMode({ bookTitle = "", language = "", keywords = [] }) {
  const combined = `${bookTitle} ${language} ${keywords.join(" ")}`.toLowerCase();
  if (/hindi|samanya|bhasha|vigyan|bhugol|itihas|madhyam/.test(combined)) {
    return "Hinglish / Hindi-friendly";
  }
  return "Indian English";
}

export function buildStructuredPdpPrompt({
  bookTitle,
  author,
  edition,
  category,
  price,
  isbn,
  pages,
  publisher,
  language,
  keywords = [],
  competitors = [],
  intent = "transactional",
}) {
  const langMode = detectLanguageMode({ bookTitle, language, keywords });
  const intentNote =
    intent === "informational"
      ? "Search Intent: Informational (best book for / syllabus / review)."
      : "Search Intent: Transactional (buy online / price in India / latest edition).";
  const competitorNote =
    Array.isArray(competitors) && competitors.length > 0
      ? `\nCOMPETITOR SERP TITLES IN INDIA (Beat their CTR!):\n${competitors
          .slice(0, 3)
          .map(c => `- [${c.domain}] ${c.title}${c.priceInr ? ` (₹${c.priceInr})` : ""}`)
          .join("\n")}`
      : "";

  return `You are a Senior Indian Bookstore SEO Strategist for easytopick.in.

STRICT ANTI-HALLUCINATION RULE:
Diye gaye verified data ke bahar koi bhi fact (author, edition, ISBN, pages, publisher, awards, syllabus claims, or fake reviews) invent mat karo. Pata na ho to us detail ko skip karo.

VERIFIED BOOK DATA:
- Title: ${bookTitle}
- Author: ${author || "Not specified"}
- Publisher: ${publisher || "Not specified"}
- Edition/Format: ${edition || "Latest Edition"}
- Category: ${category || "Books"}
- Price (INR): ${price || "Not specified"}
- ISBN: ${isbn || "Not specified"}
- Pages: ${pages || "Not specified"}
- Language: ${language || langMode}
- ${intentNote}
- Target Keywords (geo=IN): ${keywords.join(", ") || bookTitle}${competitorNote}

OUTPUT RULES:
1. seoTitle: Strictly 50 to 60 characters. Primary keyword at the start, end with "| EasyToPick". Never chop words.
2. seoDescription: Strictly 140 to 160 characters. Include price/edition (if provided) and clear CTA (fast India delivery / COD).
3. examTags: 4 to 8 relevant tags (e.g., NEET, UPSC, Hindi Medium, Paperback).
4. highlights: Rich E-E-A-T description (150-220 words) including 3 clear sections: "Kisko Padhni Chahiye", "Is Edition Me Kya Khas Hai", and "Kya Shamil Hai". Use ${langMode} tone naturally.
5. faqs: 3 to 5 People-Also-Ask style Q&As grounded ONLY in verified data + EasyToPick shipping/authenticity.
6. blogs: 3 blog ideas with targetKeyword, H2/H3 outline, and internalLinks.

FEW-SHOT STYLE EXAMPLES (India):
- Hindi Medium: "Samanya Hindi Book (Latest Edition) | Buy Online | EasyToPick"
- English Medium: "Atomic Habits by James Clear Paperback | EasyToPick"
- NCERT: "NCERT Class 12 Physics Part 1 & 2 Set | EasyToPick"
- Competitive Exam: "38 Years NEET Physics PYQ Book | Buy Online | EasyToPick"`;
}

export function validateGeneratedPdp(data) {
  const errors = [];
  const titleLen = (data?.seoTitle || "").trim().length;
  const descLen = (data?.seoDescription || "").trim().length;
  const faqsCount = Array.isArray(data?.faqs) ? data.faqs.length : 0;

  if (titleLen < 35 || titleLen > 65) {
    errors.push(`seoTitle length ${titleLen} (expected 50-60 chars)`);
  }
  if (descLen < 110 || descLen > 168) {
    errors.push(`seoDescription length ${descLen} (expected 140-160 chars)`);
  }
  if (faqsCount < 3) {
    errors.push(`faqs count ${faqsCount} (expected >= 3)`);
  }

  const allText = `${data?.seoTitle || ""} ${data?.seoDescription || ""} ${data?.highlights || ""}`.toLowerCase();
  for (const banned of BANNED_WORDS) {
    if (allText.includes(banned)) {
      errors.push(`Contains banned phrase: "${banned}"`);
    }
  }

  return { valid: errors.length === 0, errors };
}
