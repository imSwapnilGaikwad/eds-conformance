// Fixture: a clean block. Two cells in the model, two rows read.
export default function decorate(block) {
  const [quotation, attribution] = [...block.children];
  quotation.className = 'quote-quotation';
  if (attribution) attribution.className = 'quote-attribution';
}
