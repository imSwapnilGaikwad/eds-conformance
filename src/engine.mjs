import { blockRules, budgetRules } from './rules/drift.mjs';
import { catalogueRules } from './rules/catalogue.mjs';

const SEVERITY_WEIGHT = { error: 12, warn: 4, info: 1 };
const CONFIDENCE_ORDER = { high: 3, medium: 2, low: 1 };

export function runAudit({ blocks }, config) {
  const ctx = {
    blocks,
    blockNames: blocks.map((b) => b.name),
    config,
  };

  const disabled = new Set(config.disabledRules ?? []);
  const minConfidence = CONFIDENCE_ORDER[config.minConfidence ?? 'low'];

  const rules = [...blockRules, ...budgetRules(config.limits)].filter(
    (r) => !disabled.has(r.id),
  );

  const perBlock = blocks.map((block) => {
    const findings = [];
    for (const rule of rules) {
      let produced;
      try {
        produced = rule.run(block, ctx) ?? [];
      } catch (err) {
        produced = [{
          id: 'engine/rule-error',
          severity: 'info',
          confidence: 'high',
          message: `Rule ${rule.id} threw: ${err.message}`,
          detail: null,
        }];
      }
      for (const finding of produced) {
        if (CONFIDENCE_ORDER[finding.confidence] < minConfidence) continue;
        findings.push({ ...finding, block: block.name });
      }
    }

    const penalty = findings.reduce(
      (sum, x) => sum + (SEVERITY_WEIGHT[x.severity] ?? 0),
      0,
    );

    return {
      name: block.name,
      score: Math.max(0, 100 - penalty),
      sizes: block.sizes,
      hasModel: !!block.files.model,
      fieldCount: block.model?.contentFields.length ?? null,
      findings,
    };
  });

  const catRules = catalogueRules(config).filter((r) => !disabled.has(r.id));
  const catalogueFindings = [];
  for (const rule of catRules) {
    let produced;
    try {
      produced = rule.run(blocks, ctx) ?? [];
    } catch (err) {
      produced = [{
        id: 'engine/rule-error',
        severity: 'info',
        confidence: 'high',
        message: `Rule ${rule.id} threw: ${err.message}`,
        detail: null,
        blocks: [],
      }];
    }
    for (const finding of produced) {
      if (CONFIDENCE_ORDER[finding.confidence] < minConfidence) continue;
      catalogueFindings.push(finding);
    }
  }

  const all = [...perBlock.flatMap((b) => b.findings), ...catalogueFindings];
  const counts = {
    error: all.filter((x) => x.severity === 'error').length,
    warn: all.filter((x) => x.severity === 'warn').length,
    info: all.filter((x) => x.severity === 'info').length,
  };

  const scored = perBlock.map((b) => b.score);
  const catalogueScore = scored.length
    ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length)
    : 100;

  return {
    blocksDir: null,
    generatedAt: new Date().toISOString(),
    blockCount: blocks.length,
    catalogueScore,
    counts,
    blocks: perBlock,
    catalogue: catalogueFindings,
  };
}

export function exitCodeFor(report, config) {
  if (report.counts.error > 0) return 1;
  if (config.strict && report.counts.warn > 0) return 1;
  return 0;
}
