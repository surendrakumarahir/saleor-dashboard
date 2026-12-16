/**
 * Blog Studio & 1-Click Saleor Publisher Controller
 */

import { api } from "./api.js";
import { escapeHtml } from "./trends.js";

const SAFE_BLOG_TAGS = new Set([
  "A",
  "B",
  "BLOCKQUOTE",
  "BR",
  "CAPTION",
  "DIV",
  "EM",
  "FIGCAPTION",
  "FIGURE",
  "H2",
  "H3",
  "H4",
  "HR",
  "I",
  "IMG",
  "LI",
  "OL",
  "P",
  "SECTION",
  "SMALL",
  "SPAN",
  "STRONG",
  "SUB",
  "SUP",
  "TABLE",
  "TBODY",
  "TD",
  "TH",
  "THEAD",
  "TR",
  "UL",
]);
const SAFE_BLOG_ATTRS = new Set([
  "alt",
  "colspan",
  "height",
  "href",
  "rel",
  "rowspan",
  "src",
  "target",
  "title",
  "width",
]);

function isSafeBlogUrl(value, isImage = false) {
  const url = String(value || "").trim();
  if (!url || url.startsWith("//")) return false;
  if (url.startsWith("/") || (!isImage && url.startsWith("#"))) return true;
  try {
    const parsed = new URL(url, window.location.origin);
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      (!isImage && parsed.protocol === "mailto:")
    );
  } catch {
    return false;
  }
}

function sanitizeBlogHtml(html) {
  const template = document.createElement("template");
  template.innerHTML = String(html || "");
  const sanitizeChildren = parent => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType !== Node.ELEMENT_NODE) {
        if (node.nodeType !== Node.TEXT_NODE) node.remove();
        continue;
      }
      const element = node;
      if (
        ["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "FORM"].includes(
          element.tagName,
        )
      ) {
        element.remove();
        continue;
      }
      if (!SAFE_BLOG_TAGS.has(element.tagName)) {
        sanitizeChildren(element);
        element.replaceWith(...element.childNodes);
        continue;
      }
      for (const attr of [...element.attributes]) {
        const name = attr.name.toLowerCase();
        const safeUrl =
          name === "href"
            ? isSafeBlogUrl(attr.value)
            : name === "src" && element.tagName === "IMG"
              ? isSafeBlogUrl(attr.value, true)
              : true;
        if (!SAFE_BLOG_ATTRS.has(name) || name.startsWith("on") || !safeUrl)
          element.removeAttribute(attr.name);
      }
      if (element.tagName === "A" && element.getAttribute("target") === "_blank")
        element.setAttribute("rel", "noopener noreferrer");
      sanitizeChildren(element);
    }
  };
  sanitizeChildren(template.content);
  return template.innerHTML;
}

export function createBlogStudioController({ $, state, showToast }) {
  let blogMetaLoaded = false;
  let currentOutline = [];
  let generatedBlogFaqs = [];

  async function loadBlogMeta() {
    const listEl = $("recentBlogsList");
    listEl.innerHTML = `<div class="empty-state">Loading blogs from Saleor...</div>`;
    try {
      const data = await api.getBlogMeta();
      blogMetaLoaded = true;

      const catSelect = $("blogCategorySelect");
      catSelect.innerHTML = `<option value="">-- Select Category --</option>`;
      (data.categories || []).forEach((c, idx) => {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = c.name;
        if (idx === 0) opt.selected = true;
        catSelect.appendChild(opt);
      });

      const authSelect = $("blogAuthorSelect");
      authSelect.innerHTML = `<option value="">-- Select Author --</option>`;
      const authors = data.authors || [];
      const defaultAuthor =
        authors.find(a => /easytopick\s+editorial/i.test(a.displayName || "")) || authors[0];
      authors.forEach(a => {
        const opt = document.createElement("option");
        opt.value = a.id;
        opt.textContent = a.displayName;
        if (defaultAuthor && a.id === defaultAuthor.id) opt.selected = true;
        authSelect.appendChild(opt);
      });

      listEl.innerHTML = "";
      if (!data.posts || data.posts.length === 0) {
        listEl.innerHTML = `<div class="empty-state">No blog posts yet.</div>`;
        return;
      }

      data.posts.forEach(p => {
        const item = document.createElement("div");
        item.className = "product-item";
        const isPub = p.status === "PUBLISHED";
        item.innerHTML = `
          <div class="product-info">
            <div class="product-name">${escapeHtml(p.title)}</div>
            <div class="product-sub">${escapeHtml(p.primaryCategory?.name || "General")} • /blogs/${escapeHtml(
              p.slug,
            )}</div>
          </div>
          <span class="score-badge ${isPub ? "score-high" : "score-mid"}">${escapeHtml(p.status)}</span>
        `;
        item.addEventListener("click", () => {
          const url = `${state.health?.storefrontChannelBase || "https://easytopick.in/india"}/blogs/${p.slug}`;
          $("btnPreviewBlog").href = url;
        });
        listEl.appendChild(item);
      });
    } catch (err) {
      listEl.innerHTML = `<div class="empty-state">Connect Saleor first: ${escapeHtml(err.message)}</div>`;
    }
  }

  function openWithIdea(blogIdea) {
    $("tabBlogStudio").click();
    $("blogTopicTitle").value = blogIdea.title || "";
    $("blogTargetKeyword").value = blogIdea.targetKeyword || "";
    $("blogAttachedBook").value = $("ctxBookTitle").value.trim();
    currentOutline = Array.isArray(blogIdea.outline) ? blogIdea.outline : [];
    generateArticle();
  }

  async function generateArticle() {
    const title = $("blogTopicTitle").value.trim();
    if (!title) {
      showToast("Enter a Blog Title / Topic first.", "error");
      return;
    }

    const btn = $("btnGenerateFullBlog");
    btn.disabled = true;
    btn.textContent = "Generating...";

    try {
      const res = await api.generateFullBlog({
        title,
        targetKeyword: $("blogTargetKeyword").value.trim(),
        outline: currentOutline,
        bookTitle: $("blogAttachedBook").value.trim() || $("ctxBookTitle").value.trim(),
        productSlug: state.selectedProduct?.slug || "",
      });

      $("blogTopicTitle").value = res.title || title;
      $("blogSlug").value = res.slug || "";
      $("blogExcerpt").value = res.excerpt || "";
      $("blogSeoTitle").value = res.seoTitle || "";
      $("blogSeoDesc").value = res.seoDescription || "";
      $("blogContentHtml").value = res.contentHtml || "";
      $("blogContentPreview").innerHTML = sanitizeBlogHtml(res.contentHtml || "");
      generatedBlogFaqs = Array.isArray(res.faqs) ? res.faqs : [];

      showToast(
        `Blog draft generated (${res.provenance?.provider || res.source}). Verify factual claims before publishing.`,
        "success",
      );
    } catch (err) {
      showToast(`Blog generation failed: ${err.message}`, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "✨ Generate Full Article";
    }
  }

  async function publishBlog(publishNow) {
    const title = $("blogTopicTitle").value.trim();
    const contentHtml = $("blogContentHtml").value.trim();
    if (!title || !contentHtml) {
      showToast("Blog title and HTML content are required.", "error");
      return;
    }

    const btn = publishNow ? $("btnPublishBlogLive") : $("btnSaveBlogDraft");
    btn.disabled = true;

    try {
      const rawPrice = state.selectedProduct?.defaultVariant?.pricing?.price?.gross?.amount;
      const recommendedBooks = state.selectedProduct
        ? [
            {
              title: state.selectedProduct.name,
              subtitle: state.selectedProduct.category?.name || "Book",
              ...(rawPrice != null ? { price: String(rawPrice) } : {}),
              href: `/products/${state.selectedProduct.slug}`,
              image: state.selectedProduct.thumbnail?.url || "",
            },
          ]
        : [];

      const safeContentHtml = sanitizeBlogHtml(contentHtml);
      $("blogContentHtml").value = safeContentHtml;
      $("blogContentPreview").innerHTML = safeContentHtml;
      const res = await api.publishBlog({
        title,
        slug: $("blogSlug").value.trim(),
        excerpt: $("blogExcerpt").value.trim(),
        contentHtml: safeContentHtml,
        seoTitle: $("blogSeoTitle").value.trim(),
        seoDescription: $("blogSeoDesc").value.trim(),
        featuredImage: $("blogFeaturedImageUrl").value.trim(),
        featuredImageAlt: $("blogFeaturedImageAlt").value.trim(),
        primaryCategoryId: $("blogCategorySelect").value || undefined,
        authorId: $("blogAuthorSelect").value || undefined,
        recommendedBooks,
        faqs: generatedBlogFaqs,
        publishNow,
      });

      if (res.previewUrl) {
        $("btnPreviewBlog").href = res.previewUrl;
      }

      if (publishNow) {
        await api.syncStorefront(res.post?.slug ? `blogs/${res.post.slug}` : "");
      }

      showToast(
        publishNow
          ? "Blog published live to Saleor & easytopick.in!"
          : "Blog saved as Draft in Saleor!",
        "success",
      );
      await loadBlogMeta();
    } catch (err) {
      showToast(`Blog publish failed: ${err.message}`, "error");
    } finally {
      btn.disabled = false;
    }
  }

  function init() {
    $("btnRefreshBlogs").addEventListener("click", loadBlogMeta);
    $("btnGenerateFullBlog").addEventListener("click", generateArticle);
    $("btnSaveBlogDraft").addEventListener("click", () => publishBlog(false));
    $("btnPublishBlogLive").addEventListener("click", () => publishBlog(true));

    $("btnBlogModeCode").addEventListener("click", () => {
      $("btnBlogModeCode").classList.add("active");
      $("btnBlogModePreview").classList.remove("active");
      $("blogContentHtml").classList.remove("hidden");
      $("blogContentPreview").classList.add("hidden");
    });

    $("btnBlogModePreview").addEventListener("click", () => {
      $("btnBlogModePreview").classList.add("active");
      $("btnBlogModeCode").classList.remove("active");
      $("blogContentPreview").innerHTML = sanitizeBlogHtml($("blogContentHtml").value);
      $("blogContentPreview").classList.remove("hidden");
      $("blogContentHtml").classList.add("hidden");
    });

    $("btnBlogAutoLink").addEventListener("click", async () => {
      const html = $("blogContentHtml").value.trim();
      if (!html) {
        showToast("Generate or write blog HTML first.", "error");
        return;
      }
      const btn = $("btnBlogAutoLink");
      btn.disabled = true;
      try {
        const scan = await api.linkingScan(html);
        if (!scan.suggestions || scan.suggestions.length === 0) {
          showToast("No unlinked Saleor book mentions found in this draft.", "info");
          return;
        }
        const applied = await api.linkingApply(html, scan.suggestions);
        $("blogContentHtml").value = applied.updatedHtml;
        $("blogContentPreview").innerHTML = sanitizeBlogHtml(applied.updatedHtml);
        showToast(`Inserted ${applied.appliedCount} internal book link(s)!`, "success");
      } catch (err) {
        showToast(`Auto-link failed: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Featured Image Preview-First & Approval Workflow
    let pendingGeneratedDataUrl = "";
    let pendingGeneratedFilename = "blog-cover.jpg";
    let pendingLocalCoverFilename = "";
    let localCoversCache = [];

    const syncImagePreview = (url, isUploaded = true) => {
      const clean = (url || "").trim();
      if (clean) {
        $("blogImagePreview").src = clean;
        $("blogImagePreviewWrap").classList.remove("hidden");
        const statusEl = $("blogImagePreviewStatus");
        if (isUploaded) {
          statusEl.textContent = "Uploaded & Attached to Blog ✓";
          statusEl.className = "pill pill-ok";
          $("btnBlogApproveUploadImage").classList.add("hidden");
        } else {
          statusEl.textContent = "Preview Ready — Click 'Add & Upload' to save to Saleor";
          statusEl.className = "pill pill-warn";
          $("btnBlogApproveUploadImage").classList.remove("hidden");
        }
      } else {
        $("blogImagePreviewWrap").classList.add("hidden");
      }
    };

    $("blogFeaturedImageUrl").addEventListener("input", e =>
      syncImagePreview(e.target.value, true),
    );

    // Upload Image from PC -> Preview first, or upload directly
    $("btnBlogUploadImage").addEventListener("click", () => $("blogImageFileInput").click());
    $("blogImageFileInput").addEventListener("change", e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        pendingGeneratedDataUrl = reader.result;
        pendingGeneratedFilename = file.name;
        if (!$("blogFeaturedImageAlt").value.trim()) {
          $("blogFeaturedImageAlt").value = $("blogTopicTitle").value.trim() || file.name;
        }
        syncImagePreview(pendingGeneratedDataUrl, false);
        showToast(
          "Image preview loaded! Click 'Add & Upload This Image to Blog' to upload.",
          "info",
        );
        e.target.value = "";
      };
      reader.readAsDataURL(file);
    });

    // Generate AI Featured Cover -> Show Preview First (DO NOT upload yet)
    async function runAiImagePreview() {
      const title = $("blogTopicTitle").value.trim();
      if (!title) {
        showToast("Enter a Blog Title / Topic first.", "error");
        return;
      }
      const btn = $("btnBlogGenImage");
      const regenBtn = $("btnBlogRegenImage");
      btn.disabled = true;
      regenBtn.disabled = true;
      btn.textContent = "Generating Preview...";
      try {
        const res = await api.generateBlogImage({
          title,
          targetKeyword: $("blogTargetKeyword").value.trim(),
          autoUpload: false,
        });
        pendingGeneratedDataUrl = res.dataUrl;
        pendingGeneratedFilename = res.filename || "blog-cover.jpg";
        if (!$("blogFeaturedImageAlt").value.trim()) {
          $("blogFeaturedImageAlt").value = `${title} - EasyToPick.in`;
        }
        syncImagePreview(res.dataUrl, false);
        showToast(`Preview ready (${res.model})! Click 'Add & Upload' if you like it.`, "success");
      } catch (err) {
        showToast(`AI Image failed: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
        regenBtn.disabled = false;
        btn.textContent = "🎨 Generate AI Cover";
      }
    }

    $("btnBlogGenImage").addEventListener("click", runAiImagePreview);
    $("btnBlogRegenImage").addEventListener("click", runAiImagePreview);

    // Convert SVG dataUrl to 1200x630 PNG via HTML5 Canvas (Saleor blocks image/svg+xml uploads)
    function convertDataUrlToPng(dataUrl) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = 1200;
          canvas.height = 630;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, 1200, 630);
          resolve(canvas.toDataURL("image/png"));
        };
        img.onerror = () => reject(new Error("Failed to convert image to PNG"));
        img.src = dataUrl;
      });
    }

    // Approve & Upload Previewed Image to Saleor uploadBlogMedia
    $("btnBlogApproveUploadImage").addEventListener("click", async () => {
      if (!pendingGeneratedDataUrl && !pendingLocalCoverFilename) {
        showToast("Generate or select an image first.", "error");
        return;
      }
      const btn = $("btnBlogApproveUploadImage");
      btn.disabled = true;
      btn.textContent = "Uploading...";
      try {
        let res;
        if (pendingLocalCoverFilename) {
          res = await api.uploadLocalCover(pendingLocalCoverFilename);
        } else {
          let uploadDataUrl = pendingGeneratedDataUrl;
          let uploadName = pendingGeneratedFilename;
          if (uploadDataUrl.startsWith("data:image/svg+xml")) {
            uploadDataUrl = await convertDataUrlToPng(uploadDataUrl);
            uploadName = uploadName.replace(/\.svg$/i, "") + ".png";
          }
          res = await api.uploadBlogImage(uploadDataUrl, uploadName);
        }
        $("blogFeaturedImageUrl").value = res.fileUrl;
        pendingLocalCoverFilename = "";
        syncImagePreview(res.fileUrl, true);
        showToast("Image uploaded to Saleor & attached to blog!", "success");
      } catch (err) {
        showToast(`Upload failed: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "✓ Add & Upload This Image to Blog";
      }
    });

    // Local Antigravity Covers Gallery (seo-trend-studio/blog-covers/)
    async function refreshLocalCovers() {
      const grid = $("localCoversGrid");
      try {
        const data = await api.getLocalCovers();
        localCoversCache = data.covers || [];
        grid.innerHTML = "";
        if (localCoversCache.length === 0) {
          grid.innerHTML = `<span class="muted-text">No images in blog-covers/ yet. Ask Antigravity IDE to generate covers there!</span>`;
          return;
        }
        localCoversCache.forEach(c => {
          const card = document.createElement("button");
          card.type = "button";
          card.className = "kw-chip";
          card.innerHTML = `<img src="${escapeHtml(c.previewUrl)}" alt="" style="width:28px;height:18px;object-fit:cover;border-radius:3px" /><span>${escapeHtml(c.filename)} (${c.sizeKb}KB)</span>`;
          card.addEventListener("click", () => {
            pendingLocalCoverFilename = c.filename;
            pendingGeneratedDataUrl = "";
            if (!$("blogFeaturedImageAlt").value.trim()) {
              $("blogFeaturedImageAlt").value = $("blogTopicTitle").value.trim() || c.filename;
            }
            syncImagePreview(c.previewUrl, false);
            showToast(
              `Selected local cover: ${c.filename}. Click 'Add & Upload' to upload to Saleor.`,
              "info",
            );
          });
          grid.appendChild(card);
        });
      } catch (err) {
        grid.innerHTML = `<span class="muted-text">${escapeHtml(err.message)}</span>`;
      }
    }

    $("btnRefreshLocalCovers").addEventListener("click", refreshLocalCovers);

    // Antigravity Local Blog Drafts Loader (seo-trend-studio/blog-drafts/)
    async function refreshLocalDrafts() {
      const wrap = $("localDraftsList");
      try {
        const res = await api.getLocalBlogDrafts();
        const drafts = res.drafts || [];
        wrap.innerHTML = "";
        if (drafts.length === 0) {
          wrap.innerHTML = `<span class="muted-text">No drafts in blog-drafts/ yet. Ask Antigravity IDE to write a blog!</span>`;
          return;
        }
        drafts.forEach(d => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "kw-chip";
          btn.innerHTML = `<span>📄 ${escapeHtml(d.title || d.filename)}</span>`;
          btn.addEventListener("click", async () => {
            $("blogTopicTitle").value = d.title || "";
            $("blogTargetKeyword").value = d.targetKeyword || "";
            $("blogSlug").value = d.slug || "";
            $("blogExcerpt").value = d.excerpt || "";
            $("blogSeoTitle").value = d.seoTitle || "";
            $("blogSeoDesc").value = d.seoDescription || "";
            $("blogContentHtml").value = d.contentHtml || "";
            $("blogContentPreview").innerHTML = sanitizeBlogHtml(d.contentHtml || "");
            generatedBlogFaqs = Array.isArray(d.faqs) ? d.faqs : [];

            await refreshLocalCovers();
            if (d.localCoverFilename) {
              const matched = localCoversCache.find(c => c.filename === d.localCoverFilename);
              if (matched) {
                pendingLocalCoverFilename = matched.filename;
                pendingGeneratedDataUrl = "";
                $("blogFeaturedImageAlt").value = `${d.title} - EasyToPick.in`;
                syncImagePreview(matched.previewUrl, false);
              }
            }
            showToast(
              `Loaded "${d.title}"! Click 'Add & Upload' on cover, then Publish.`,
              "success",
            );
          });
          wrap.appendChild(btn);
        });
      } catch (err) {
        wrap.innerHTML = `<span class="muted-text">${escapeHtml(err.message)}</span>`;
      }
    }

    $("btnRefreshLocalDrafts").addEventListener("click", refreshLocalDrafts);
    $("btnCopyAgCoverPrompt").addEventListener("click", async () => {
      const title = $("blogTopicTitle").value.trim() || "RBSE 12th Model Paper 2027";
      const kw = $("blogTargetKeyword").value.trim() || title;
      const brief = `Antigravity IDE, please generate a high-CTR 16:9 Indian EdTech blog thumbnail / hero banner (deep navy-indigo & saffron-yellow accents, bold crisp English headline + subject/exam badges + 3D book/paper booklets + subtle EasyToPick.in badge, zero gibberish) for "${title}" (keyword: "${kw}") and save it inside seo-trend-studio/blog-covers/`;
      try {
        await navigator.clipboard.writeText(brief);
        showToast("Prompt copied! Paste it in Antigravity chat.", "success");
      } catch {
        showToast("Could not copy prompt.", "error");
      }
    });

    // Single vs Bulk Blog Mode Toggle
    $("btnBlogModeSingle").addEventListener("click", () => {
      $("btnBlogModeSingle").classList.add("active");
      $("btnBlogModeBulk").classList.remove("active");
      $("blogSingleEditorWrap").classList.remove("hidden");
      $("blogBulkQueueWrap").classList.add("hidden");
    });

    $("btnBlogModeBulk").addEventListener("click", () => {
      $("btnBlogModeBulk").classList.add("active");
      $("btnBlogModeSingle").classList.remove("active");
      $("blogBulkQueueWrap").classList.remove("hidden");
      $("blogSingleEditorWrap").classList.add("hidden");
      refreshLocalCovers();
    });

    // Bulk Blog Generator & Drip Schedule Queue
    let currentBulkBlogJobId = null;
    let bulkBlogResults = [];

    function renderBulkBlogTable() {
      const tbody = $("bulkBlogTableBody");
      tbody.innerHTML = "";
      if (bulkBlogResults.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No drafts generated yet.</td></tr>`;
        return;
      }
      bulkBlogResults.forEach((item, idx) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td><input type="checkbox" class="bulk-blog-chk" ${item.approved && !item.published ? "checked" : ""} ${item.published || item.error ? "disabled" : ""} /></td>
          <td><strong>${escapeHtml(item.title)}</strong><div class="muted-text">/${escapeHtml(item.slug || "")}</div></td>
          <td>${item.wordCount || 0} words • ${item.linkedBooksCount || 0} links</td>
          <td>${escapeHtml(item.localCoverFilename || "None")}</td>
          <td><span class="pill ${item.published ? "pill-ok" : item.error ? "pill-warn" : "pill-neutral"}">${item.published ? "Done ✓" : item.error ? "Error" : "Draft"}</span></td>
        `;
        tr.querySelector(".bulk-blog-chk")?.addEventListener("change", e => {
          bulkBlogResults[idx].approved = e.target.checked;
        });
        tbody.appendChild(tr);
      });
    }

    async function pollBulkBlogJob() {
      if (!currentBulkBlogJobId) return;
      const job = await api.bulkBlogStatus(currentBulkBlogJobId);
      bulkBlogResults = job.results || [];
      $("bulkBlogProgressText").textContent =
        `${job.status.toUpperCase()} • ${job.completed}/${job.total} generated (${job.failed} failed)`;
      renderBulkBlogTable();
      if (job.status === "running") {
        setTimeout(pollBulkBlogJob, 1500);
      } else {
        $("btnBulkBlogStart").disabled = false;
      }
    }

    $("btnBulkBlogStart").addEventListener("click", async () => {
      const rawLines = $("bulkBlogTopicsInput")
        .value.split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean);
      if (rawLines.length === 0) {
        showToast("Enter at least 1 topic line first.", "error");
        return;
      }
      const topics = rawLines.map(line => {
        const [t, k] = line.split("|").map(s => s.trim());
        return { title: t, targetKeyword: k || t };
      });
      const btn = $("btnBulkBlogStart");
      btn.disabled = true;
      try {
        await refreshLocalCovers();
        const res = await api.bulkBlogStart({
          topics,
          categoryId: $("blogCategorySelect").value || "",
          authorId: $("blogAuthorSelect").value || "",
          localCovers: localCoversCache.map(c => c.filename),
        });
        currentBulkBlogJobId = res.jobId;
        $("bulkBlogProgressText").textContent = `Started ${res.total} blog(s)...`;
        pollBulkBlogJob();
      } catch (err) {
        btn.disabled = false;
        showToast(`Bulk blog start failed: ${err.message}`, "error");
      }
    });

    $("btnBulkBlogApprove").addEventListener("click", async () => {
      const selected = bulkBlogResults.filter(r => r.approved && !r.published && !r.error);
      if (selected.length === 0) {
        showToast("Select at least 1 generated draft.", "error");
        return;
      }
      const btn = $("btnBulkBlogApprove");
      btn.disabled = true;
      try {
        const mode = $("bulkBlogPublishMode").value;
        const res = await api.bulkBlogApprove({
          jobId: currentBulkBlogJobId,
          items: selected,
          mode,
        });
        showToast(`Processed ${res.publishedCount} blog(s) (${mode})!`, "success");
        await pollBulkBlogJob();
        await loadBlogMeta();
      } catch (err) {
        showToast(`Bulk blog publish failed: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Autosave Blog Draft to localStorage
    const BLOG_AUTOSAVE_KEY = "seo_studio_blog_autosave";
    const autosaveFields = [
      "blogTopicTitle",
      "blogTargetKeyword",
      "blogSlug",
      "blogExcerpt",
      "blogSeoTitle",
      "blogSeoDesc",
      "blogContentHtml",
      "blogFeaturedImageUrl",
      "blogFeaturedImageAlt",
    ];
    try {
      const saved = JSON.parse(localStorage.getItem(BLOG_AUTOSAVE_KEY) || "null");
      if (saved) {
        autosaveFields.forEach(id => {
          if (saved[id] && !$(id).value) $(id).value = saved[id];
        });
        if (saved.blogFeaturedImageUrl) syncImagePreview(saved.blogFeaturedImageUrl);
      }
    } catch {
      // ignore
    }
    autosaveFields.forEach(id => {
      $(id).addEventListener("input", () => {
        const snapshot = Object.fromEntries(autosaveFields.map(k => [k, $(k).value]));
        localStorage.setItem(BLOG_AUTOSAVE_KEY, JSON.stringify(snapshot));
      });
    });

    // Explicit Clear Blog (only clears when user clicks & confirms; state/tab changes preserve draft)
    $("btnBlogClear").addEventListener("click", () => {
      if (!window.confirm("Clear the current blog draft and start fresh?")) return;

      [...autosaveFields, "blogAttachedBook"].forEach(id => {
        if ($(id)) $(id).value = "";
      });
      $("blogContentPreview").innerHTML = "";
      currentOutline = [];
      generatedBlogFaqs = [];
      pendingGeneratedDataUrl = "";
      pendingGeneratedFilename = "blog-cover.jpg";
      syncImagePreview("", false);
      localStorage.removeItem(BLOG_AUTOSAVE_KEY);
      showToast("Blog draft cleared.", "info");
    });
  }

  return {
    init,
    loadBlogMetaIfNeeded: () => {
      if (!blogMetaLoaded) loadBlogMeta();
    },
    openWithIdea,
  };
}
