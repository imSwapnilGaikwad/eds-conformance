const C = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  bold: '\x1b[1m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  green: '\x1b[32m',
};

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (useColor ? `${code}${s}${C.reset}` : s);

const MARK = { error: '✗', warn: '⚠', info: 'ℹ' };
const COLOR = { error: C.red, warn: C.yellow, info: C.blue };

export function renderTerminal(report, { verbose = false } = {}) {
  const lines = [];

  lines.push('');
  lines.push(c(C.bold, `EDS catalogue conformance — ${report.blockCount} blocks`));
  lines.push(
    c(C.dim, `score ${report.catalogueScore}/100  ·  `) +
      c(C.red, `${report.counts.error} error`) + c(C.dim, '  ') +
      c(C.yellow, `${report.counts.warn} warn`) + c(C.dim, '  ') +
      c(C.blue, `${report.counts.info} info`),
  );
  lines.push('');

  const withFindings = report.blocks.filter((b) => b.findings.length);
  const clean = report.blocks.filter((b) => !b.findings.length);

  for (const block of withFindings) {
    const worst = block.findings.some((x) => x.severity === 'error') ? 'error' : 'warn';
    lines.push(
      `${c(COLOR[worst], MARK[worst])} ${c(C.bold, block.name.padEnd(24))}` +
        c(C.dim, ` ${block.score}/100`),
    );
    for (const x of block.findings) {
      const conf = x.confidence === 'high' ? '' : c(C.dim, ` (${x.confidence} confidence)`);
      lines.push(`    ${c(COLOR[x.severity], MARK[x.severity])} ${x.message}${conf}`);
      lines.push(`      ${c(C.dim, x.id)}`);
      if (verbose && x.detail) lines.push(`      ${c(C.dim, x.detail)}`);
    }
    lines.push('');
  }

  if (report.catalogue.length) {
    lines.push(c(C.bold, 'Catalogue-wide'));
    for (const x of report.catalogue) {
      const conf = x.confidence === 'high' ? '' : c(C.dim, ` (${x.confidence} confidence)`);
      lines.push(`    ${c(COLOR[x.severity], MARK[x.severity])} ${x.message}${conf}`);
      lines.push(`      ${c(C.dim, x.id)}`);
      if (verbose && x.detail) lines.push(`      ${c(C.dim, x.detail)}`);
    }
    lines.push('');
  }

  if (clean.length) {
    lines.push(c(C.green, `✓ ${clean.length} block(s) clean`) +
      (verbose ? c(C.dim, `: ${clean.map((b) => b.name).join(', ')}`) : ''));
    lines.push('');
  }

  if (!verbose && (withFindings.length || report.catalogue.length)) {
    lines.push(c(C.dim, 'Run with --verbose for the detail behind each finding.'));
    lines.push('');
  }

  return lines.join('\n');
}

export function renderMarkdown(report) {
  const lines = [];
  const { counts } = report;

  lines.push('## EDS catalogue conformance');
  lines.push('');
  lines.push(
    `**${report.catalogueScore}/100** across ${report.blockCount} blocks — ` +
      `${counts.error} error · ${counts.warn} warning · ${counts.info} info`,
  );
  lines.push('');

  const withFindings = report.blocks.filter((b) => b.findings.length);

  if (!withFindings.length && !report.catalogue.length) {
    lines.push('No conformance issues found.');
    return lines.join('\n');
  }

  if (withFindings.length) {
    lines.push('| Block | Score | Finding |');
    lines.push('| --- | --- | --- |');
    for (const block of withFindings) {
      for (const [i, x] of block.findings.entries()) {
        const name = i === 0 ? `\`${block.name}\`` : '';
        const score = i === 0 ? String(block.score) : '';
        const conf = x.confidence === 'high' ? '' : ` _(${x.confidence})_`;
        lines.push(`| ${name} | ${score} | ${MARK[x.severity]} ${x.message}${conf} |`);
      }
    }
    lines.push('');
  }

  if (report.catalogue.length) {
    lines.push('### Catalogue-wide');
    lines.push('');
    for (const x of report.catalogue) {
      lines.push(`- ${MARK[x.severity]} **${x.message}**`);
      if (x.detail) lines.push(`  ${x.detail}`);
    }
    lines.push('');
  }

  lines.push('<details><summary>Detail</summary>');
  lines.push('');
  for (const block of withFindings) {
    for (const x of block.findings) {
      if (!x.detail) continue;
      lines.push(`**\`${block.name}\`** · \`${x.id}\``);
      lines.push('');
      lines.push(x.detail);
      lines.push('');
    }
  }
  lines.push('</details>');

  return lines.join('\n');
}

export function renderJson(report) {
  return JSON.stringify(report, null, 2);
}
