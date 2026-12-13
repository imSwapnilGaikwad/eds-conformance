// Fixture: the layout options have no CSS, and the filter allows a card-grid-item
// component that is not defined anywhere.
// Expected: drift/class-option-missing-css and model/filter-missing-component.
export default function decorate(block) {
  [...block.children].forEach((row) => row.classList.add('card-grid-card'));
}
