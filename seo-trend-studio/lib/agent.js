/**
 * AI SEO Growth Agent (Read-only analysis & human-approved recommendations)
 */

export async function generateAgentDailyReport({
  products = [],
  gscPages = [],
  crawlerReport = null,
  trackedKeywords = [],
  callGeminiJson,
}) {
  const missingTitleCount = products.filter(p => !p.seoTitle?.trim()).length;
  const missingMetaCount = products.filter(p => !p.seoDescription?.trim()).length;
  const missingAltCount = products.filter(p => (p.media || []).some(m => !m.alt?.trim())).length;
  const quickWins = gscPages.filter(p => p.isQuickWin).slice(0, 5);
  const criticalIssues = (crawlerReport?.issues || []).filter(i => i.severity === "critical" && !i.resolved);
  const rankDrops = trackedKeywords.filter(k => typeof k.delta === "number" && k.delta < 0);

  const facts = {
    totalProductsScanned: products.length,
    missingTitleCount,
    missingMetaCount,
    missingAltCount,
    gscQuickWinsCount: quickWins.length,
    crawlerCriticalIssuesCount: criticalIssues.length,
    rankDropsCount: rankDrops.length,
    sampleMissingProducts: products
      .filter(p => !p.seoTitle?.trim() || !p.seoDescription?.trim())
      .slice(0, 5)
      .map(p => p.name),
  };

  if (callGeminiJson) {
    try {
      const prompt = `You are the AI SEO Growth Agent for EasyToPick.in (Indian Online Bookstore).
Analyze ONLY these verified store metrics (never invent numbers or products):
${JSON.stringify(facts, null, 2)}

Return ONLY valid JSON:
{
  "executiveSummary": "2-3 sentence summary in crisp Hinglish/English",
  "priorities": [
    { "priority": "High|Medium", "area": "PDP SEO|GSC|Technical|Images", "action": "Concrete action item", "impact": "Expected SEO impact" }
  ],
  "suggestedNextTab": "bulk|gsc|crawler|tools|blogs"
}`;
      const aiRes = await callGeminiJson(prompt);
      if (aiRes?.data) {
        return { source: `gemini (${aiRes.model})`, facts, ...aiRes.data };
      }
    } catch {
      // Fallback below
    }
  }

  const priorities = [];
  if (missingTitleCount > 0 || missingMetaCount > 0) {
    priorities.push({
      priority: "High",
      area: "PDP SEO",
      action: `Run Bulk AI Optimizer on ${Math.max(missingTitleCount, missingMetaCount)} products missing SEO title/meta.`,
      impact: "Direct CTR and ranking improvement on Google India.",
    });
  }
  if (quickWins.length > 0) {
    priorities.push({
      priority: "High",
      area: "GSC Quick Wins",
      action: `Optimize ${quickWins.length} Position 8-20 pages from Search Console tab.`,
      impact: "Fastest path to Page 1 Top 5 traffic.",
    });
  }
  if (missingAltCount > 0) {
    priorities.push({
      priority: "Medium",
      area: "Image SEO",
      action: `Audit & publish alt text for ${missingAltCount} products in Linking & Images.`,
      impact: "Better Google Images visibility for book covers.",
    });
  }
  if (criticalIssues.length > 0) {
    priorities.push({
      priority: "High",
      area: "Technical SEO",
      action: `Resolve ${criticalIssues.length} critical crawler issue(s).`,
      impact: "Prevents indexing blocks and 404 crawl waste.",
    });
  }

  return {
    source: "deterministic-agent",
    facts,
    executiveSummary: `Scanned ${products.length} products: ${missingTitleCount} missing SEO titles, ${missingMetaCount} missing meta descriptions, ${quickWins.length} GSC quick wins, and ${criticalIssues.length} critical crawler issues.`,
    priorities,
    suggestedNextTab: missingMetaCount > 0 ? "bulk" : "gsc",
  };
}
