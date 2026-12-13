/**
 * Lightweight CSS analysis. We deliberately avoid a full CSS parser: we need
 * the set of class names a stylesheet defines and whether its top-level rules
 * are scoped to the block, both of which survive a tokenising pass.
 */

function stripCommentsAndStrings(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''");
}

/** Selector text of every rule, with at-rule blocks flattened in. */
function extractSelectors(css) {
  const clean = stripCommentsAndStrings(css);
  const selectors = [];
  let depth = 0;
  let buffer = '';

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '{') {
      const text = buffer.trim();
      // Skip at-rule preludes (@media, @supports, @font-face, :root blocks stay)
      if (text && !text.startsWith('@')) {
        selectors.push({ text, depth });
      }
      depth += 1;
      buffer = '';
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      buffer = '';
    } else if (ch === ';' && depth === 0) {
      buffer = '';
    } else {
      buffer += ch;
    }
  }
  return selectors;
}

export function analyzeCss(css, blockName) {
  const selectors = extractSelectors(css);
  const clean = stripCommentsAndStrings(css);

  const definedClasses = new Set();
  for (const m of clean.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
    definedClasses.add(m[1]);
  }

  // EDS derives the block class from the block name lowercased and kebab-cased,
  // so `Legacy_Promo/` emits `.legacy-promo`. Scope-check against that, not the
  // folder name, or every non-kebab folder reports as entirely unscoped.
  const scopeClass = blockName
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
  const scopePattern = new RegExp(`(^|[\\s,>+~])\\.${scopeClass}(\\b|[.:[])`);

  const unscoped = [];
  for (const { text } of selectors) {
    // split comma-separated selector lists and test each branch
    for (const branch of text.split(',')) {
      const s = branch.trim();
      if (!s) continue;
      if (s.startsWith(':root') || s.startsWith('@')) continue;
      if (s.startsWith('from') || s.startsWith('to') || /^\d+%$/.test(s)) continue; // keyframes
      if (scopePattern.test(s)) continue;
      unscoped.push(s);
    }
  }

  const idSelectors = selectors
    .flatMap(({ text }) => text.split(','))
    .map((s) => s.trim())
    .filter((s) => /#[_a-zA-Z][\w-]*/.test(s));

  const importantCount = (clean.match(/!important/g) || []).length;

  const mediaQueries = [...clean.matchAll(/@media[^{]+/g)].map((m) => m[0].trim());
  const breakpoints = [
    ...new Set(
      mediaQueries
        .flatMap((q) => [...q.matchAll(/\(\s*(?:min|max)-width\s*:\s*([\d.]+)(px|em|rem)\s*\)/g)])
        .map((m) => `${m[1]}${m[2]}`),
    ),
  ];

  const hardcodedColors = [
    ...new Set([...clean.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0])),
  ].filter((c) => !/^#[0-9a-fA-F]{3,8}$/.test(c) === false);

  const usesTokens = /var\(--/.test(clean);

  return {
    selectors: selectors.map((s) => s.text),
    definedClasses,
    unscopedSelectors: unscoped,
    idSelectors,
    importantCount,
    breakpoints,
    hardcodedColors,
    usesTokens,
  };
}
