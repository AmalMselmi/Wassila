import { Product } from '../models/index.js';
import { PRODUCT_STATUS } from '../config/market.constants.js';
import { MAX_IMAGES_PER_PRODUCT } from '../config/storage.js';
import { AppError } from '../utils/AppError.js';
import { deleteImageFiles, storeImage } from './image.service.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'Product not found');
const tooMany = () =>
  new AppError(409, 'TOO_MANY_IMAGES', `A product can have at most ${MAX_IMAGES_PER_PRODUCT} photos`);

// Anything that is not the caller's own, non-removed product looks like it does not exist.
const ownProduct = (user, id) => ({ _id: id, seller: user._id, status: { $ne: PRODUCT_STATUS.REMOVED } });

export async function addImage(user, productId, file) {
  if (!file) throw new AppError(400, 'NO_FILE', 'Attach an image in the "image" field');

  const product = await Product.findOne(ownProduct(user, productId)).select('images');
  if (!product) throw notFound();
  if (product.images.length >= MAX_IMAGES_PER_PRODUCT) throw tooMany(); // cheap check before the heavy work

  const id = await storeImage(file.buffer);

  // The limit is enforced again by the database, so simultaneous uploads cannot exceed it.
  const updated = await Product.findOneAndUpdate(
    { ...ownProduct(user, productId), [`images.${MAX_IMAGES_PER_PRODUCT - 1}`]: { $exists: false } },
    { $push: { images: id } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    await deleteImageFiles(id);
    throw tooMany();
  }
  return { images: updated.images };
}

export async function removeImage(user, productId, imageId) {
  const updated = await Product.findOneAndUpdate(
    { ...ownProduct(user, productId), images: imageId },
    { $pull: { images: imageId } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new AppError(404, 'NOT_FOUND', 'Image not found');

  await deleteImageFiles(imageId);
  return { images: updated.images };
}