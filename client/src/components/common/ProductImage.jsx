import { imageUrl } from '../../utils/images.js';

export default function ProductImage({ product, thumb = false }) {
  const first = product.images?.[0];
  if (!first) return <div className="image-placeholder" aria-hidden="true" />;
  return <img src={imageUrl(first, thumb)} alt={product.title} loading="lazy" />;
}