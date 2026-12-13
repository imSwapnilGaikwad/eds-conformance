/**
 * Catalogue-level rules.
 *
 * These are the findings that per-block linting structurally cannot produce:
 * they only exist when you look at forty blocks written by four developers
 * over eighteen weeks as one artefact.
 */

const f = (id, severity, confidence, message, detail, blocks = []) => ({
  id,
  severity,
  confidence,
  message,
  detail,
  blocks,
});

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const v of a) if (b.has(v)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/** A crude structural fingerprint: block-scoped class names plus model shape. */
function fingerprint(block) {
  const tokens = new Set();
  if (block.css) {
    for (const c of block.css.definedClasses) {
      // strip the block prefix so `cards-item` and `tiles-item` both -> `item`
      const stripped = c.startsWith(block.name) ? c.slice(block.name.length).replace(/^-/, '') : c;
      if (stripped) tokens.add(`c:${stripped}`);
    }
  }
  if (block.model) {
    for (const field of block.model.contentFields) {
      tokens.add(`f:${field.component}:${field.name}`);
    }
  }
  return tokens;
}

export function catalogueRules(config) {
  return [
    {
      id: 'catalogue/duplicate-block',
      run: (blocks) => {
        const out = [];
        const prints = blocks.map((b) => ({ block: b, print: fingerprint(b) }));
        for (let i = 0; i < prints.length; i += 1) {
          for (let j = i + 1; j < prints.length; j += 1) {
            const score = jaccard(prints[i].print, prints[j].print);
            if (score >= config.duplicateThreshold) {
              out.push(f('catalogue/duplicate-block', 'warn', 'medium',
                `${prints[i].block.name} and ${prints[j].block.name} are ${Math.round(score * 100)}% structurally similar`,
                'Two blocks doing one job doubles the authoring surface and the maintenance cost. Consider a variant class instead.',
                [prints[i].block.name, prints[j].block.name]));
            }
          }
        }
        return out;
      },
    },

    {
      id: 'catalogue/naming-drift',
      run: (blocks) => {
        const out = [];
        const named = blocks.filter((b) => b.model?.contentFieldNames.length);
        const prefixed = new Map();

        for (const b of named) {
          for (const name of b.model.contentFieldNames) {
            const m = name.match(/^(col\d+|item|card)[_-]/i);
            if (m) {
              const key = m[1].toLowerCase();
              prefixed.set(key, (prefixed.get(key) ?? 0) + 1);
            }
          }
        }

        // If a convention is used by some blocks but not others of the same shape,
        // flag the outliers.
        if (prefixed.size > 1) {
          out.push(f('catalogue/naming-drift', 'info', 'low',
            `Mixed field-name prefix conventions across the catalogue: ${[...prefixed.keys()].join(', ')}`,
            'Consistent prefixes make model files scannable and importable by tooling.'));
        }

        const kebab = blocks.filter((b) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(b.name));
        const odd = blocks.filter((b) => !kebab.includes(b));
        if (odd.length) {
          out.push(f('catalogue/naming-drift', 'warn', 'high',
            `Block folder name(s) are not kebab-case: ${odd.map((b) => b.name).join(', ')}`,
            'EDS derives the block class from the folder name; non-kebab names break CSS conventions.',
            odd.map((b) => b.name)));
        }
        return out;
      },
    },

    {
      id: 'catalogue/breakpoint-drift',
      run: (blocks) => {
        const counts = new Map();
        for (const b of blocks) {
          for (const bp of b.css?.breakpoints ?? []) {
            counts.set(bp, (counts.get(bp) ?? 0) + 1);
          }
        }
        if (counts.size <= config.maxBreakpoints) return [];
        const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
        // A one-off is a breakpoint exactly one block uses. Anything shared by
        // two or more is a convention, however small.
        const rare = sorted.filter(([, n]) => n === 1).map(([bp]) => bp);
        if (!rare.length) return [];
        return [f('catalogue/breakpoint-drift', 'warn', 'medium',
          `${counts.size} distinct breakpoints across the catalogue`,
          `Common: ${sorted.slice(0, 3).map(([bp, n]) => `${bp} (${n})`).join(', ')}. One-off: ${rare.join(', ')}. Divergent breakpoints produce visible seams between blocks on the same page.`)];
      },
    },

    {
      id: 'catalogue/token-adoption',
      run: (blocks) => {
        const withCss = blocks.filter((b) => b.css);
        if (!withCss.length) return [];
        const noTokens = withCss.filter((b) => !b.css.usesTokens);
        const ratio = noTokens.length / withCss.length;
        if (ratio < config.tokenAdoptionThreshold) return [];
        return [f('catalogue/token-adoption', 'info', 'medium',
          `${noTokens.length}/${withCss.length} blocks use no CSS custom properties`,
          `Hardcoded values instead of design tokens: ${noTokens.slice(0, 6).map((b) => b.name).join(', ')}${noTokens.length > 6 ? '…' : ''}. Rebrands become a per-block edit.`,
          noTokens.map((b) => b.name))];
      },
    },

    {
      id: 'catalogue/page-budget',
      run: (blocks) => {
        const total = blocks.reduce((sum, b) => sum + b.sizes.js + b.sizes.css, 0);
        if (total <= config.catalogueBytes) return [];
        const heaviest = [...blocks]
          .sort((a, b) => (b.sizes.js + b.sizes.css) - (a.sizes.js + a.sizes.css))
          .slice(0, 5);
        return [f('catalogue/page-budget', 'warn', 'high',
          `Catalogue ships ${(total / 1024).toFixed(0)} KB of block JS+CSS (budget ${(config.catalogueBytes / 1024).toFixed(0)} KB)`,
          `Heaviest: ${heaviest.map((b) => `${b.name} ${((b.sizes.js + b.sizes.css) / 1024).toFixed(1)}KB`).join(', ')}. Per-block budgets can all pass while a template built from six of them misses LCP.`)];
      },
    },
  ];
}
