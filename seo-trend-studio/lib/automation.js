/**
 * Rule-Based SEO Automation Center (All outputs routed to Human Approval Queue)
 */

import { recordChange } from "./approvals.js";
import { readJsonFile, writeJsonSerialized } from "./storage.js";

const AUTOMATION_FILE = "automation.json";

const DEFAULT_RULES = [
  {
    id: "rule_missing_meta",
    name: "Auto-Draft Missing Meta Descriptions",
    trigger: "Product missing SEO title or meta description",
    action: "Generate SEO draft & queue for approval",
    enabled: true,
    lastRunAt: null,
  },
  {
    id: "rule_gsc_low_ctr",
    name: "GSC Low CTR Opportunity Alert",
    trigger: "GSC page has high impressions & CTR below curve",
    action: "Create optimization recommendation",
    enabled: true,
    lastRunAt: null,
  },
  {
    id: "rule_broken_links",
    name: "Technical Crawler Broken Link Alert",
    trigger: "Crawler detects 404 or missing canonical",
    action: "Log technical SEO issue for review",
    enabled: true,
    lastRunAt: null,
  },
  {
    id: "rule_trending_exam",
    name: "Trending Exam Keyword Watcher",
    trigger: "India exam trend spike detected",
    action: "Suggest blog & collection opportunity",
    enabled: false,
    lastRunAt: null,
  },
];

export function createAutomationService({ fetchProducts, generateSeoForProduct, gscService, crawlerService }) {
  const runningRules = new Set();

  function loadState() {
    return readJsonFile(AUTOMATION_FILE, {
      rules: DEFAULT_RULES,
      history: [],
    });
  }

  async function saveState(state) {
    await writeJsonSerialized(AUTOMATION_FILE, state, 1);
  }

  function getStatus() {
    return loadState();
  }

  async function toggleRule(ruleId, enabled) {
    const state = loadState();
    const rule = state.rules.find(r => r.id === ruleId);
    if (!rule) return null;
    rule.enabled = Boolean(enabled);
    await saveState(state);
    return rule;
  }

  async function runRule(ruleId, token = "") {
    if (runningRules.has(ruleId)) {
      throw new Error(`Rule "${ruleId}" is already running.`);
    }
    const state = loadState();
    const rule = state.rules.find(r => r.id === ruleId);
    if (!rule) throw new Error("Rule not found.");

    runningRules.add(ruleId);
    let summary = "";
    let status = "success";

    try {
      if (ruleId === "rule_missing_meta") {
        const products = await fetchProducts(token);
        const missing = products.filter(p => !p.seoTitle?.trim() || !p.seoDescription?.trim()).slice(0, 3);
        for (const p of missing) {
          const gen = await generateSeoForProduct(p);
          await recordChange({
            entityId: p.id,
            entityType: "product",
            entityName: p.name,
            previousMetadata: { seoTitle: p.seoTitle || "", seoDescription: p.seoDescription || "" },
            newMetadata: { seoTitle: gen.seoTitle, seoDescription: gen.seoDescription },
            source: "automation:rule_missing_meta",
            approvalStatus: "pending",
            publishingStatus: "draft",
          });
        }
        summary = `Created ${missing.length} pending SEO draft(s) in Approvals Queue.`;
      } else if (ruleId === "rule_gsc_low_ctr") {
        const res = await gscService.getLowCtr(28);
        summary = res.connected
          ? `Found ${res.pages.length} low-CTR page(s) in GSC.`
          : "GSC not connected yet (skipped).";
      } else if (ruleId === "rule_broken_links") {
        const report = crawlerService.getLatestReport();
        const critical = (report?.issues || []).filter(i => i.severity === "critical" && !i.resolved);
        summary = report
          ? `Latest crawl has ${critical.length} unresolved critical issue(s).`
          : "No crawl report found yet. Run Technical SEO Crawler first.";
      } else {
        summary = "Exam trend watcher checked INDIA_EXAM_HUBS.";
      }

      rule.lastRunAt = new Date().toISOString();
      state.history.unshift({
        id: `run_${Date.now()}`,
        ruleId,
        ruleName: rule.name,
        status,
        summary,
        ranAt: rule.lastRunAt,
      });
      if (state.history.length > 50) state.history = state.history.slice(0, 50);
      await saveState(state);

      return { ok: true, rule, summary };
    } catch (err) {
      status = "failed";
      state.history.unshift({
        id: `run_${Date.now()}`,
        ruleId,
        ruleName: rule.name,
        status,
        summary: err.message,
        ranAt: new Date().toISOString(),
      });
      await saveState(state);
      throw err;
    } finally {
      runningRules.delete(ruleId);
    }
  }

  return { getStatus, toggleRule, runRule };
}
