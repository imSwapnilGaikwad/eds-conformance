// Fixture: document-authored only (no _banner.json), and its CSS styles a global selector.
// Expected: drift/no-model (info) and css/unscoped-selector.
export default function decorate(block) {
  block.setAttribute('role', 'note');
}
