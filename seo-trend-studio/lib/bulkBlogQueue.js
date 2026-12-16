/**
 * Persistent Bulk Blog Generator & Approval/Schedule Queue
 */

import crypto from "crypto";
import { scanBlogForInternalLinks, applyInternalLinksToHtml } from "./linker.js";
import { readJsonFile, writeJsonSerialized } from "./storage.js";

const BLOG_JOBS_FILE = "blog-jobs.json";

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function createBulkBlogQueueService({
  generateBlogArticle,
  fetchProductsForLinking,
  publishSingleBlog,
}) {
  function loadJobs() {
    return readJsonFile(BLOG_JOBS_FILE, {});
  }

  async function saveJob(job) {
    const jobs = loadJobs();
    jobs[job.jobId] = job;
    await writeJsonSerialized(BLOG_JOBS_FILE, jobs, 1);
  }

  async function processJob(jobId, topics, { categoryId, authorId, localCovers = [] }, token) {
    const jobs = loadJobs();
    const job = jobs[jobId];
    if (!job) return;

    let products = [];
    if (token) {
      try {
        products = await fetchProductsForLinking(token);
      } catch {
        products = [];
      }
    }

    for (let i = 0; i < topics.length; i++) {
      const { title, targetKeyword } = topics[i];
      try {
        const article = await generateBlogArticle({
          title,
          targetKeyword: targetKeyword || title,
          outline: [],
          bookTitle: targetKeyword || title,
          productSlug: "",
        });

        // Auto-insert internal links to matching EasyToPick books
        let finalHtml = article.contentHtml || "";
        let linkedCount = 0;
        if (products.length > 0 && finalHtml) {
          const suggestions = scanBlogForInternalLinks({ blogHtml: finalHtml, products });
          if (suggestions.length > 0) {
            const applied = applyInternalLinksToHtml({ blogHtml: finalHtml, suggestions });
            finalHtml = applied.updatedHtml;
            linkedCount = applied.appliedCount;
          }
        }

        // Match local cover from blog-covers/ by index if available
        const matchedCover = localCovers[i] || null;
        const wordCount = finalHtml.replace(/<[^>]+>/g, " ").trim().split(/\s+/).length;

        job.results.push({
          itemId: `bitem_${i}_${Date.now().toString().slice(-4)}`,
          title: article.title || title,
          slug: article.slug || "",
          excerpt: article.excerpt || "",
          contentHtml: finalHtml,
          seoTitle: article.seoTitle || "",
          seoDescription: article.seoDescription || "",
          faqs: article.faqs || [],
          categoryId: categoryId || "",
          authorId: authorId || "",
          localCoverFilename: matchedCover,
          linkedBooksCount: linkedCount,
          wordCount,
          source: article.source || "template",
          approved: true,
          published: false,
          publishedUrl: null,
          error: null,
        });

        job.completed += 1;
      } catch (err) {
        job.results.push({
          itemId: `bitem_${i}_${Date.now().toString().slice(-4)}`,
          title,
          approved: false,
          published: false,
          error: err.message,
        });
        job.failed += 1;
      }

      await saveJob(job);
      await sleep(900); // Polite spacing for Gemini rate-limits
    }

    job.status = "completed";
    job.finishedAt = new Date().toISOString();
    await saveJob(job);
  }

  async function startJob({ topics = [], categoryId = "", authorId = "", localCovers = [], token = "" }) {
    const cleanTopics = topics
      .map(t => (typeof t === "string" ? { title: t.trim(), targetKeyword: "" } : t))
      .filter(t => t.title && t.title.length >= 4)
      .slice(0, 20);

    if (cleanTopics.length === 0) {
      throw new Error("Provide at least 1 valid blog topic (max 20 per batch).");
    }

    const jobId = `bjob_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`;
    const job = {
      jobId,
      status: "running",
      total: cleanTopics.length,
      completed: 0,
      failed: 0,
      createdAt: new Date().toISOString(),
      results: [],
    };

    await saveJob(job);

    processJob(jobId, cleanTopics, { categoryId, authorId, localCovers }, token).catch(async err => {
      const latest = loadJobs()[jobId];
      if (latest) {
        latest.status = "failed";
        latest.error = err.message;
        await saveJob(latest);
      }
    });

    return { jobId, total: cleanTopics.length };
  }

  function getJob(jobId) {
    return loadJobs()[jobId] || null;
  }

  async function approveAndPublish({ jobId, items = [], mode = "DRAFT", token = "" }) {
    const published = [];
    const errors = [];

    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      try {
        // Drip schedule: 2 posts per day starting tomorrow 9:00 AM IST if mode === "SCHEDULED"
        let scheduledAt = null;
        if (mode === "SCHEDULED") {
          const dayOffset = Math.floor(idx / 2) + 1;
          const hourOffset = idx % 2 === 0 ? 9 : 17;
          const d = new Date();
          d.setDate(d.getDate() + dayOffset);
          d.setHours(hourOffset, 0, 0, 0);
          scheduledAt = d.toISOString();
        }

        const res = await publishSingleBlog({
          item,
          publishNow: mode === "PUBLISHED",
          scheduledAt,
          token,
        });
        published.push({ itemId: item.itemId, post: res.post, previewUrl: res.previewUrl });
      } catch (err) {
        errors.push({ itemId: item.itemId, title: item.title, error: err.message });
      }
    }

    if (jobId) {
      const jobs = loadJobs();
      const job = jobs[jobId];
      if (job) {
        const pubMap = new Map(published.map(p => [p.itemId, p]));
        job.results = job.results.map(r =>
          pubMap.has(r.itemId)
            ? { ...r, published: true, publishedUrl: pubMap.get(r.itemId).previewUrl }
            : r,
        );
        await saveJob(job);
      }
    }

    return { publishedCount: published.length, published, errors };
  }

  return { startJob, getJob, approveAndPublish };
}
