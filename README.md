# eds-conformance

A conformance gate for AEM Edge Delivery Services **block catalogues**.

Per-block linters check one block in isolation. This checks the catalogue as a
single artefact — which is where the failures that actually reach production
live: a model field no `decorate()` ever reads, a `classes` option with no CSS
behind it, two blocks that are the same block, a page budget that six passing
blocks blow through together.

Runs in CI. Exits non-zero. Posts a scorecard on the PR.

**Try it without installing anything:** paste a public GitHub repository into the
[EDS Block Library Check](https://aemeds.in/tools/block-library-check) and get the scorecard in your browser.

---

## Quick start

```bash
npx eds-conformance ./blocks            # audit a catalogue
npx eds-conformance . --verbose         # project root works too
npx eds-conformance ./blocks --strict   # warnings fail the build
```

Needs Node 18 or later.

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

Add it to your EDS repository as a GitHub Action. It runs on any PR touching
`blocks/**`, posts the scorecard as one comment (updated on each push), writes it
to the job summary, and fails the check on errors.

```yaml
# .github/workflows/eds-conformance.yml
name: eds-conformance
on:
  pull_request:
    paths: ['blocks/**', '.eds-conformance.y*ml']
permissions:
  contents: read
  pull-requests: write
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: imSwapnilGaikwad/eds-conformance@v1
```

| Input | Default | Use |
| --- | --- | --- |
| `path` | `.` | Project root, or its `blocks/` folder |
| `strict` | `false` | Fail on warnings too |
| `min-confidence` | from the pack | `low`, `medium` or `high` |
| `config` | `.eds-conformance.yaml` | A rule pack to use instead |
| `comment` | `true` | Post the scorecard on the PR |
| `fail` | `true` | Set to `false` to report without failing |

Outputs: `score`, `errors`, `warnings`.

Other CI systems can run the CLI directly:

```bash
npx --yes eds-conformance ./blocks --format markdown --out conformance.md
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

## Used in EDS Coder

[EDS Coder](https://aemeds.in) runs eds-conformance on every block its builder writes,
and offers it to your own AI agent as the `eds_check_conformance` MCP tool.

---

## License

[Apache-2.0](LICENSE)
