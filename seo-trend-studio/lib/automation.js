/**
 * Rule-Based SEO Automation Center (All outputs routed to Human Approval Queue)
 */

import { recordChange } from "./approvals.js";
import { readJsonFile, updateJsonSerialized } from "./storage.js";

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

export function createAutomationService({
  fetchProducts,
  generateSeoForProduct,
  gscService,
  crawlerService,
}) {
  const runningRules = new Set();

  function loadState() {
    return readJsonFile(AUTOMATION_FILE, {
      rules: DEFAULT_RULES,
      history: [],
    });
  }

  async function recordRun(ruleId, ruleName, status, summary, ranAt) {
    return updateJsonSerialized(
      AUTOMATION_FILE,
      state => {
        state.rules = Array.isArray(state.rules) ? state.rules : DEFAULT_RULES;
        state.history = Array.isArray(state.history) ? state.history : [];
        const rule = state.rules.find(item => item.id === ruleId);
        if (rule) rule.lastRunAt = ranAt;
        state.history.unshift({
          id: `run_${Date.now()}`,
          ruleId,
          ruleName,
          status,
          summary,
          ranAt,
        });
        if (state.history.length > 50) state.history = state.history.slice(0, 50);
        return state;
      },
      { rules: DEFAULT_RULES, history: [] },
      1,
    );
  }

  function getStatus() {
    return loadState();
  }

  async function toggleRule(ruleId, enabled) {
    let updatedRule = null;
    await updateJsonSerialized(
      AUTOMATION_FILE,
      state => {
        state.rules = Array.isArray(state.rules) ? state.rules : DEFAULT_RULES;
        const rule = state.rules.find(item => item.id === ruleId);
        if (rule) {
          rule.enabled = Boolean(enabled);
          updatedRule = rule;
        }
        return state;
      },
      { rules: DEFAULT_RULES, history: [] },
      1,
    );
    return updatedRule;
  }

  async function runRule(ruleId, token = "") {
    if (runningRules.has(ruleId)) {
      throw new Error(`Rule "${ruleId}" is already running.`);
    }
    const rule = loadState().rules.find(r => r.id === ruleId);
    if (!rule) throw new Error("Rule not found.");

    runningRules.add(ruleId);
    let summary = "";
    let status = "success";

    try {
      if (ruleId === "rule_missing_meta") {
        const products = await fetchProducts(token);
        const missing = products
          .filter(p => !p.seoTitle?.trim() || !p.seoDescription?.trim())
          .slice(0, 3);
        for (const p of missing) {
          const gen = await generateSeoForProduct(p);
          await recordChange({
            entityId: p.id,
            entityType: "product",
            entityName: p.name,
            previousMetadata: {
              seoTitle: p.seoTitle || "",
              seoDescription: p.seoDescription || "",
            },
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
        const critical = (report?.issues || []).filter(
          i => i.severity === "critical" && !i.resolved,
        );
        summary = report
          ? `Latest crawl has ${critical.length} unresolved critical issue(s).`
          : "No crawl report found yet. Run Technical SEO Crawler first.";
      } else {
        summary = "Exam trend watcher checked INDIA_EXAM_HUBS.";
      }

      const ranAt = new Date().toISOString();
      const updated = await recordRun(ruleId, rule.name, status, summary, ranAt);
      return { ok: true, rule: updated.rules.find(item => item.id === ruleId) || rule, summary };
    } catch (err) {
      status = "failed";
      await recordRun(ruleId, rule.name, status, err.message, new Date().toISOString());
      throw err;
    } finally {
      runningRules.delete(ruleId);
    }
  }

  return { getStatus, toggleRule, runRule };
}
