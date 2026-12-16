/**
 * Persistent Bulk SEO Optimizer Job Queue & Approval Drafts
 */

import crypto from "crypto";
import { validateGeneratedPdp } from "./prompts.js";
import { readJsonFile, writeJsonAtomic } from "./storage.js";

const JOBS_FILE = "jobs.json";
const DRAFTS_FILE = "drafts.json";

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function createBulkQueueService({
  fetchProductsByIds,
  generateSeoForProduct,
  publishProduct,
}) {
  const activeControllers = new Map();

  function loadJobs() {
    return readJsonFile(JOBS_FILE, {});
  }

  function saveJob(job) {
    const jobs = loadJobs();
    jobs[job.jobId] = job;
    writeJsonAtomic(JOBS_FILE, jobs);
  }

  function loadDrafts() {
    return readJsonFile(DRAFTS_FILE, {});
  }

  function saveDraftsForJob(jobId, items) {
    const drafts = loadDrafts();
    drafts[jobId] = items;
    writeJsonAtomic(DRAFTS_FILE, drafts);
  }

  async function processJob(jobId, products, mode, token) {
    const jobs = loadJobs();
    const job = jobs[jobId];
    if (!job) return;

    const controller = { cancelled: false };
    activeControllers.set(jobId, controller);

    const existingTitles = new Set(
      products.map(p => (p.seoTitle || "").trim().toLowerCase()).filter(Boolean),
    );
    const batchTitles = new Set();
    const results = [];
    let index = 0;

    async function worker() {
      while (index < products.length && !controller.cancelled) {
        const currentIdx = index++;
        const product = products[currentIdx];
        job.items[product.id] = { status: "processing", error: null };
        saveJob(job);

        try {
          let generated = await generateSeoForProduct(product);
          let validation = validateGeneratedPdp(generated);

          // Auto-retry once if validation fails
          if (!validation.valid) {
            await sleep(700);
            generated = await generateSeoForProduct(product);
            validation = validateGeneratedPdp(generated);
          }

          const finalSeoTitle =
            mode === "missing_only" && product.seoTitle?.trim()
              ? product.seoTitle.trim()
              : generated.seoTitle;
          const finalSeoDesc =
            mode === "missing_only" && product.seoDescription?.trim()
              ? product.seoDescription.trim()
              : generated.seoDescription;

          const titleLower = (finalSeoTitle || "").toLowerCase();
          if (
            batchTitles.has(titleLower) ||
            (existingTitles.has(titleLower) && finalSeoTitle !== product.seoTitle)
          ) {
            validation.errors.push("Duplicate SEO Title detected in catalog/batch");
            validation.valid = false;
          }
          if (titleLower) batchTitles.add(titleLower);

          results.push({
            productId: product.id,
            name: product.name,
            slug: product.slug,
            old: {
              seoTitle: product.seoTitle || "",
              seoDescription: product.seoDescription || "",
              description: product.description || "",
              seo_keywords: product.metaMap?.seo_keywords ?? "[]",
              exam_tags: product.metaMap?.exam_tags ?? "[]",
              faqs: product.metaMap?.faqs ?? "[]",
            },
            draft: {
              seoTitle: finalSeoTitle || "",
              seoDescription: finalSeoDesc || "",
              examTags: generated.examTags || [],
              highlights: generated.highlights || "",
              faqs: generated.faqs || [],
              source: generated.source || "template",
            },
            validation,
            approved: false,
            published: false,
          });

          job.items[product.id] = { status: "done", error: null };
          job.completed += 1;
        } catch (err) {
          job.items[product.id] = { status: "failed", error: err.message };
          job.failed += 1;
        }

        saveJob(job);
        saveDraftsForJob(jobId, results);
        await sleep(750); // Polite Gemini rate-limit spacing
      }
    }

    const concurrency = Math.min(2, products.length || 1);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    job.status = controller.cancelled ? "cancelled" : "completed";
    job.finishedAt = new Date().toISOString();
    saveJob(job);
    activeControllers.delete(jobId);
  }

  async function startJob({ productIds = [], mode = "missing_only", token = "" }) {
    if (!Array.isArray(productIds) || productIds.length === 0) {
      throw new Error("Select at least 1 product.");
    }
    if (productIds.length > 100) {
      throw new Error("Maximum 100 products allowed per bulk job.");
    }

    const products = await fetchProductsByIds(productIds, token);
    const jobId = `job_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

    const job = {
      jobId,
      mode,
      status: "running",
      total: products.length,
      completed: 0,
      failed: 0,
      createdAt: new Date().toISOString(),
      items: Object.fromEntries(products.map(p => [p.id, { status: "queued", error: null }])),
    };

    saveJob(job);
    saveDraftsForJob(jobId, []);

    // Run asynchronously in background
    processJob(jobId, products, mode, token).catch(err => {
      const latest = loadJobs()[jobId];
      if (latest) {
        latest.status = "failed";
        latest.error = err.message;
        saveJob(latest);
      }
    });

    return { jobId, total: products.length, mode };
  }

  function getStatus(jobId) {
    const job = loadJobs()[jobId];
    if (!job) return null;
    return job;
  }

  function getResults(jobId) {
    const job = loadJobs()[jobId];
    if (!job) return null;
    const drafts = loadDrafts()[jobId] || [];
    return { job, results: drafts };
  }

  function cancelJob(jobId) {
    const ctrl = activeControllers.get(jobId);
    if (ctrl) ctrl.cancelled = true;
    const jobs = loadJobs();
    if (jobs[jobId]) {
      jobs[jobId].status = "cancelled";
      saveJob(jobs[jobId]);
    }
    return { ok: true, jobId };
  }

  async function approveAndPublish({ jobId, items = [], token = "" }) {
    const published = [];
    const errors = [];

    for (const item of items) {
      try {
        await publishProduct(
          {
            productId: item.productId,
            seoTitle: item.edits?.seoTitle || "",
            seoDescription: item.edits?.seoDescription || "",
            description: item.edits?.highlights || "",
            examTags: item.edits?.examTags || [],
            faqs: item.edits?.faqs || [],
            seoKeywords: item.edits?.examTags || [],
            previousMetadata: item.previousMetadata || {},
            provenance: item.provenance || null,
          },
          token,
        );
        published.push(item.productId);
      } catch (err) {
        errors.push({ productId: item.productId, error: err.message });
      }
    }

    if (jobId) {
      const drafts = loadDrafts();
      if (Array.isArray(drafts[jobId])) {
        const pubSet = new Set(published);
        drafts[jobId] = drafts[jobId].map(d =>
          pubSet.has(d.productId) ? { ...d, approved: true, published: true } : d,
        );
        writeJsonAtomic(DRAFTS_FILE, drafts);
      }
    }

    return { publishedCount: published.length, published, errors };
  }

  return {
    startJob,
    getStatus,
    getResults,
    cancelJob,
    approveAndPublish,
  };
}
