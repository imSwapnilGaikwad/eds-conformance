/**
 * Three-file drift rules.
 *
 * These reconcile `<name>.js`, `<name>.css` and `_<name>.json` against each
 * other. Every finding names the specific artefacts that disagree, because a
 * finding a reviewer cannot act on is worse than no finding at all.
 */

import { inferredRowCount } from '../js-analysis.mjs';

const f = (id, severity, confidence, message, detail) => ({
  id,
  severity,
  confidence,
  message,
  detail,
});

export const blockRules = [
  {
    id: 'files/missing-js',
    run: (b) =>
      b.files.js
        ? []
        : [f('files/missing-js', 'error', 'high', `No ${b.name}.js in block folder`,
            `Found: ${b.files.all.join(', ') || '(empty)'}`)],
  },

  {
    id: 'files/missing-css',
    run: (b) =>
      b.files.css
        ? []
        : [f('files/missing-css', 'warn', 'high', `No ${b.name}.css in block folder`,
            'EDS loads the stylesheet by convention; a missing file is a silent 404.')],
  },

  {
    id: 'model/parse-error',
    run: (b) =>
      b.modelParseError
        ? [f('model/parse-error', 'error', 'high', `_${b.name}.json is not valid JSON`, b.modelParseError)]
        : [],
  },

  {
    id: 'js/parse-error',
    run: (b) =>
      b.js && !b.js.parsed
        ? [f('js/parse-error', 'error', 'high', `${b.name}.js could not be parsed`, b.js.parseError)]
        : [],
  },

  {
    id: 'js/no-decorate-export',
    run: (b) => {
      if (!b.js?.parsed) return [];
      if (b.js.hasDecorateExport) return [];
      return [f('js/no-decorate-export', 'error', 'high',
        'No exported decorate() function',
        'EDS calls the default export. Without it the block renders as raw authored markup.')];
    },
  },

  {
    id: 'js/bare-import',
    run: (b) => {
      if (!b.js?.parsed || !b.js.bareImports.length) return [];
      return [f('js/bare-import', 'error', 'high',
        `Imports npm package(s): ${b.js.bareImports.join(', ')}`,
        'EDS ships blocks unbundled; bare specifiers do not resolve in the browser.')];
    },
  },

  // --- the money check ----------------------------------------------------
  {
    id: 'drift/unread-model-field',
    run: (b) => {
      if (!b.model || !b.js?.parsed) return [];
      const declared = b.model.cellNames.length;
      if (declared === 0) return [];

      const read = inferredRowCount(b.js);
      if (read == null) return []; // block iterates - variable row count is fine

      if (read < declared) {
        const unread = b.model.cellNames.slice(read);
        return [f('drift/unread-model-field', 'error', 'medium',
          `Model declares ${declared} content cell(s); decorate() reads ${read}`,
          `Likely unread: ${unread.join(', ')}. These render an author control that never reaches the DOM.`)];
      }
      return [];
    },
  },

  {
    id: 'drift/overread-model-field',
    run: (b) => {
      if (!b.model || !b.js?.parsed) return [];
      const declared = b.model.cellNames.length;
      if (declared === 0) return [];

      const read = inferredRowCount(b.js);
      if (read == null) return [];

      if (read > declared) {
        return [f('drift/overread-model-field', 'error', 'medium',
          `decorate() reads ${read} row(s); model declares only ${declared} cell(s)`,
          'Reads past the end of the authored table. Works in test.html, undefined in Universal Editor.')];
      }
      return [];
    },
  },

  {
    id: 'drift/model-without-js',
    run: (b) => {
      if (!b.files.model || b.files.js) return [];
      return [f('drift/model-without-js', 'warn', 'high',
        `_${b.name}.json exists but ${b.name}.js does not`,
        'The block is authorable in Universal Editor but has no decoration logic.')];
    },
  },

  {
    id: 'drift/no-model',
    run: (b) => {
      if (b.files.model || !b.files.js) return [];
      return [f('drift/no-model', 'info', 'high',
        `No _${b.name}.json`,
        'Fine for document-authored-only blocks; a gap if the project targets Universal Editor.')];
    },
  },

  // --- classes <-> CSS ----------------------------------------------------
  {
    id: 'drift/class-option-missing-css',
    run: (b) => {
      if (!b.model?.classOptions.length || !b.css) return [];
      const missing = b.model.classOptions.filter((c) => !b.css.definedClasses.has(c));
      if (!missing.length) return [];
      return [f('drift/class-option-missing-css', 'error', 'high',
        `classes option(s) with no matching CSS: ${missing.join(', ')}`,
        `Authors can select these in Universal Editor and nothing happens. Defined in CSS: ${
          [...b.css.definedClasses].filter((c) => c.startsWith(b.name)).slice(0, 8).join(', ') || '(none block-scoped)'
        }`)];
    },
  },

  // --- structural identity ------------------------------------------------
  {
    id: 'model/id-mismatch',
    run: (b) => {
      if (!b.model) return [];
      const out = [];
      const { primaryModelId, templateModelId, definitionId } = b.model;

      if (templateModelId && primaryModelId && templateModelId !== primaryModelId) {
        out.push(f('model/id-mismatch', 'error', 'high',
          `Definition template points at model "${templateModelId}" but model id is "${primaryModelId}"`,
          'Universal Editor resolves the template model id; a mismatch means the fields never load.'));
      }
      if (definitionId && definitionId !== b.name) {
        out.push(f('model/id-mismatch', 'warn', 'medium',
          `Definition id "${definitionId}" does not match folder name "${b.name}"`,
          'The resource type is derived from the folder; mismatched ids make the block hard to trace.'));
      }
      return out;
    },
  },

  {
    id: 'model/filter-missing-component',
    run: (b, ctx) => {
      if (!b.model?.allowedChildren?.length) return [];
      const known = new Set([
        ...ctx.blockNames,
        ...b.model.declaredDefinitionIds,
        ...b.model.declaredModelIds,
        ...b.model.declaredFilterIds,
      ]);
      const missing = b.model.allowedChildren.filter((c) => !known.has(c));
      if (!missing.length) return [];
      return [f('model/filter-missing-component', 'error', 'high',
        `Filter allows child component(s) that do not exist: ${missing.join(', ')}`,
        'Container/item pattern is broken: the author cannot add the child.')];
    },
  },

  {
    id: 'model/orphan-item-block',
    run: (b, ctx) => {
      // an item block nobody's filter references
      if (!b.model || b.model.allowedChildren?.length) return [];
      if (!/-(item|card|slide|entry|row)$/.test(b.name)) return [];
      const referenced = ctx.blocks.some((other) =>
        other !== b && (other.model?.referencedComponents ?? []).includes(b.name),
      );
      if (referenced) return [];
      return [f('model/orphan-item-block', 'warn', 'medium',
        'Looks like a container item but no filter references it',
        'Authors have no way to place this block unless it is allowed by a parent filter.')];
    },
  },

  // --- hygiene ------------------------------------------------------------
  {
    id: 'css/unscoped-selector',
    run: (b) => {
      if (!b.css?.unscopedSelectors.length) return [];
      const shown = b.css.unscopedSelectors.slice(0, 5);
      return [f('css/unscoped-selector', 'warn', 'high',
        `${b.css.unscopedSelectors.length} selector(s) not scoped to .${b.name}`,
        `e.g. ${shown.join(' | ')}. Block CSS is global once loaded; unscoped rules leak across the site.`)];
    },
  },

  {
    id: 'css/id-selector',
    run: (b) =>
      b.css?.idSelectors.length
        ? [f('css/id-selector', 'warn', 'high',
            `Uses ID selector(s): ${b.css.idSelectors.slice(0, 3).join(', ')}`,
            'IDs are not author-controllable in EDS and break specificity budgeting.')]
        : [],
  },

  {
    id: 'js/innerhtml-interpolation',
    run: (b) =>
      b.js?.innerHTMLWithInterpolation
        ? [f('js/innerhtml-interpolation', 'warn', 'medium',
            `${b.js.innerHTMLWithInterpolation} innerHTML assignment(s) with interpolated values`,
            'Authored content into innerHTML is an XSS path. Prefer textContent or element construction.')]
        : [],
  },
];

export function budgetRules(limits) {
  return [
    {
      id: 'budget/js-size',
      run: (b) =>
        b.sizes.js > limits.jsBytes
          ? [f('budget/js-size', 'warn', 'high',
              `${b.name}.js is ${(b.sizes.js / 1024).toFixed(1)} KB (budget ${(limits.jsBytes / 1024).toFixed(0)} KB)`,
              'Per-block JS lands on the critical path when the block is above the fold.')]
          : [],
    },
    {
      id: 'budget/css-size',
      run: (b) =>
        b.sizes.css > limits.cssBytes
          ? [f('budget/css-size', 'warn', 'high',
              `${b.name}.css is ${(b.sizes.css / 1024).toFixed(1)} KB (budget ${(limits.cssBytes / 1024).toFixed(0)} KB)`,
              'Block CSS is render-blocking once the block is on the page.')]
          : [],
    },
  ];
}
