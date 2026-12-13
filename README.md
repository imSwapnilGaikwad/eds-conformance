# eds-conformance

A conformance gate for AEM Edge Delivery Services **block catalogues**.

Per-block linters check one block in isolation. This checks the catalogue as a
single artefact — which is where the failures that actually reach production
live: a model field no `decorate()` ever reads, a `classes` option with no CSS
behind it, two blocks that are the same block, a page budget that six passing
blocks blow through together.

Runs in CI. Exits non-zero. Posts a scorecard on the PR.

---

## Quick start

```bash
npx github:imSwapnilGaikwad/eds-conformance ./blocks           # audit a catalogue
npx github:imSwapnilGaikwad/eds-conformance . --verbose        # project root works too
npx github:imSwapnilGaikwad/eds-conformance ./blocks --strict  # warnings fail the build
```

```
EDS catalogue conformance — 7 blocks
score 87/100  ·  6 error  8 warn  1 info

✗ card-grid                76/100
    ✗ classes option(s) with no matching CSS: card-grid-3col, card-grid-featured
      drift/class-option-missing-css
    ✗ Filter allows child component(s) that do not exist: card-grid-item
      model/filter-missing-component

✗ hero                     88/100
    ✗ Model declares 3 content field(s); decorate() reads 2 (medium confidence)
      drift/unread-model-field
```

Try it against the bundled fixtures, which carry deliberate drift:

```bash
npm run demo
```

---

## What it checks

### Three-file drift

The reconciliation between `<name>.js`, `<name>.css` and `_<name>.json`. These
are the EDS-specific failures — they pass code review, pass a linter, and
surface as "the field does nothing" three sprints later.

| Rule | Catches |
| --- | --- |
| `drift/unread-model-field` | Model declares fields `decorate()` never reads — a dead author control |
| `drift/overread-model-field` | `decorate()` reads past the last authored row — works in `test.html`, undefined in Universal Editor |
| `drift/class-option-missing-css` | A `classes` option an author can select that has no stylesheet behind it |
| `drift/model-without-js` | Authorable in UE, no decoration logic |
| `model/id-mismatch` | Definition template points at a model id that does not exist |
| `model/filter-missing-component` | Container filter allows a child block that was never built |
| `model/orphan-item-block` | An item block no parent filter references — unplaceable by authors |

### Catalogue-wide

Findings that per-block linting structurally cannot produce.

| Rule | Catches |
| --- | --- |
| `catalogue/duplicate-block` | Two blocks doing one job |
| `catalogue/naming-drift` | Mixed field-prefix conventions, non-kebab folder names |
| `catalogue/breakpoint-drift` | One-off media queries that produce visible seams between blocks |
| `catalogue/token-adoption` | Blocks hardcoding values instead of using design tokens |
| `catalogue/page-budget` | Total catalogue weight, where per-block budgets all pass but the page misses LCP |

### Hygiene

`js/no-decorate-export`, `js/bare-import`, `js/innerhtml-interpolation`,
`css/unscoped-selector`, `css/id-selector`, `budget/js-size`, `budget/css-size`.

---

## Confidence

Static analysis of `decorate()` cannot always tell how many authored rows a
block reads — iteration and dynamic selectors are legitimately variable. Rather
than guess, the engine marks each finding `high`, `medium` or `low` and reports
the reasoning. Blocks that iterate their children are exempt from row-count
rules entirely, because a variable row count is the point of a container block.

Filter with `--min-confidence medium` once a pack is tuned.

---

## Configuration

Rules are **data**, not code. Copy `rules/core.yaml` to `.eds-conformance.yaml`
in your project root:

```yaml
strict: false
minConfidence: low

limits:
  jsBytes: 10240
  cssBytes: 15360

duplicateThreshold: 0.75
maxBreakpoints: 4
catalogueBytes: 262144

disabledRules:
  - drift/no-model        # document-authored-only projects
```

Per-client packs are the extension point: an agency's own naming conventions,
budgets and tolerances become a versioned file rather than a fork.

---

## CI

`.github/workflows/eds-conformance.yml` runs the audit on any PR touching
`blocks/**`, posts the scorecard as a sticky comment, and fails the job on
errors. Copy it into your EDS repo unchanged.

```yaml
- run: npx --yes eds-conformance ./blocks --format markdown --out conformance.md
```

---

## Output formats

| Flag | Use |
| --- | --- |
| *(default)* | Coloured terminal report |
| `--format json` | Machine-readable; pipe into dashboards or trend tracking |
| `--format markdown` | PR comments and release notes |

Exit codes: `0` clean, `1` errors found (or warnings with `--strict`), `2`
could not run.

---

## Programmatic use

```js
import { loadCatalogue } from 'eds-conformance/catalogue';
import { runAudit } from 'eds-conformance';

const catalogue = await loadCatalogue('./blocks');
const report = runAudit(catalogue, config);
```

This is also the seam for an MCP tool: `runAudit` returns plain JSON, so an
agent can call it and act on the findings.

---

## License

Apache-2.0
