// Fixture: image + imageAlt fold into one cell, and the cta_ fields share one cell,
// so the model has 3 authored cells and decorate() reads all 3. Must not raise drift/unread-model-field.
export default function decorate(block) {
  const [imageRow, textRow, ctaRow] = [...block.children];
  imageRow.className = 'teaser-image';
  textRow.className = 'teaser-text';
  if (ctaRow) ctaRow.className = 'teaser-cta';
}
