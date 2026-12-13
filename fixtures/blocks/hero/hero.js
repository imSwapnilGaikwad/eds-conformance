// Fixture: the model has 3 cells (image, title, text) but decorate() reads only 2.
// Expected: drift/unread-model-field.
export default function decorate(block) {
  const [imageRow, titleRow] = [...block.children];
  imageRow.className = 'hero-image';
  titleRow.className = 'hero-title';
}
