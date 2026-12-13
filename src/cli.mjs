#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

import YAML from 'yaml';

import { loadCatalogue } from './catalogue.mjs';
import { runAudit, exitCodeFor } from './engine.mjs';
import { renderTerminal, renderMarkdown, renderJson } from './report.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_PACK = join(__dirname, '..', 'rules', 'core.yaml');

const HELP = `
eds-conformance — catalogue conformance gate for AEM Edge Delivery Services

Usage
  eds-conformance <path> [options]

  <path>  project root, or a blocks/ directory

Options
  --format <fmt>    terminal | json | markdown        (default: terminal)
  --config <file>   rule pack to use                  (default: rules/core.yaml)
  --out <file>      write the report to a file instead of stdout
  --strict          treat warnings as failures
  --min-confidence  low | medium | high               (default: from pack)
  --verbose         show the reasoning behind each finding
  --help

Exit codes
  0  clean (or warnings only, without --strict)
  1  errors found
  2  could not run
`;

function parseArgs(argv) {
  const args = { path: null, format: 'terminal', config: null, out: null, strict: false, verbose: false, minConfidence: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') return { help: true };
    else if (a === '--strict') args.strict = true;
    else if (a === '--verbose' || a === '-v') args.verbose = true;
    else if (a === '--format') args.format = argv[++i];
    else if (a === '--config') args.config = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--min-confidence') args.minConfidence = argv[++i];
    else if (a === '--json') args.format = 'json';
    else if (!a.startsWith('-') && !args.path) args.path = a;
  }
  return args;
}

async function loadConfig(explicitPath, projectPath) {
  const candidates = [
    explicitPath,
    projectPath ? join(projectPath, '.eds-conformance.yaml') : null,
    projectPath ? join(projectPath, '.eds-conformance.yml') : null,
    DEFAULT_PACK,
  ].filter(Boolean);

  const base = YAML.parse(await readFile(DEFAULT_PACK, 'utf8'));

  for (const candidate of candidates) {
    try {
      const text = await readFile(candidate, 'utf8');
      const parsed = YAML.parse(text) ?? {};
      return {
        ...base,
        ...parsed,
        limits: { ...base.limits, ...(parsed.limits ?? {}) },
        _source: candidate,
      };
    } catch {
      /* try the next candidate */
    }
  }
  return { ...base, _source: DEFAULT_PACK };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.path) {
    process.stdout.write(HELP);
    process.exit(args.help ? 0 : 2);
  }

  const target = resolve(args.path);
  const config = await loadConfig(args.config, target);
  if (args.strict) config.strict = true;
  if (args.minConfidence) config.minConfidence = args.minConfidence;

  let catalogue;
  try {
    catalogue = await loadCatalogue(target);
  } catch (err) {
    process.stderr.write(`Could not read a blocks directory at ${target}\n  ${err.message}\n`);
    process.exit(2);
  }

  if (!catalogue.blocks.length) {
    process.stderr.write(`No block folders found under ${catalogue.blocksDir}\n`);
    process.exit(2);
  }

  const report = runAudit(catalogue, config);
  report.blocksDir = catalogue.blocksDir;
  report.rulePack = config._source;

  const rendered =
    args.format === 'json' ? renderJson(report)
      : args.format === 'markdown' ? renderMarkdown(report)
        : renderTerminal(report, { verbose: args.verbose });

  if (args.out) {
    await writeFile(args.out, rendered, 'utf8');
    process.stderr.write(`Report written to ${args.out}\n`);
  } else {
    process.stdout.write(`${rendered}\n`);
  }

  process.exit(exitCodeFor(report, config));
}

main().catch((err) => {
  process.stderr.write(`${err.stack ?? err.message}\n`);
  process.exit(2);
});
