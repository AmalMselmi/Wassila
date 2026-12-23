import { Product, AgriculturalBatch } from '../models/index.js';
import { PRODUCT_STATUS } from '../config/market.constants.js';
import { AppError } from '../utils/AppError.js';
import { assertOwner } from '../policies/ownership.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'Product not found');

const SELLER_FIELDS = 'username displayName governorate verification';

const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  price_asc: { priceMillimes: 1, _id: 1 },
  price_desc: { priceMillimes: -1, _id: 1 },
};

const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });

// ---------------------------------------------------------------- serialisation

// Only these seller details are public. No phone, gender, status or security data.
function serializeSeller(seller) {
  if (!seller?.username) return undefined;
  return {
    id: String(seller._id),
    username: seller.username,
    displayName: seller.displayName,
    governorate: seller.governorate,
    identityVerified: seller.verification?.identityStatus === 'verified',
  };
}

function serializeProduct(product, { own = false } = {}) {
  const doc = typeof product.toObject === 'function' ? product.toObject() : product;
  const result = {
    id: String(doc._id),
    title: doc.title,
    description: doc.description,
    category: doc.category,
    priceMillimes: doc.priceMillimes,
    unit: doc.unit,
    quantityAvailable: doc.quantityAvailable,
    minOrderQuantity: doc.minOrderQuantity,
    governorate: doc.governorate,
    images: doc.images ?? [],
    batchCode: doc.batch?.code ?? null,
    seller: serializeSeller(doc.seller),
    createdAt: doc.createdAt,
  };
  if (own) {
    result.status = doc.status;
    result.updatedAt = doc.updatedAt;
  }
  return result;
}

const withPublicDetails = (query) => query.populate('seller', SELLER_FIELDS).populate('batch', 'code');

// ---------------------------------------------------------------- reading

export async function listProducts({ page, limit, category, governorate, q, sort }) {
  const filter = { status: PRODUCT_STATUS.ACTIVE };
  if (category) filter.category = category;
  if (governorate) filter.governorate = governorate;
  if (q) filter.$text = { $search: q };

  const [items, total] = await Promise.all([
    withPublicDetails(Product.find(filter).sort(SORTS[sort]).skip((page - 1) * limit).limit(limit)),
    Product.countDocuments(filter),
  ]);
  return { items: items.map((product) => serializeProduct(product)), pagination: paginate(page, limit, total) };
}

export async function getPublicProduct(id) {
  const product = await withPublicDetails(
    Product.findOne({ _id: id, status: { $in: [PRODUCT_STATUS.ACTIVE, PRODUCT_STATUS.SOLD_OUT] } })
  );
  if (!product) throw notFound();
  return serializeProduct(product);
}

export async function listMyProducts(user, { page, limit, status }) {
  const filter = { seller: user._id, status: status ?? { $ne: PRODUCT_STATUS.REMOVED } };

  const [items, total] = await Promise.all([
    Product.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('batch', 'code'),
    Product.countDocuments(filter),
  ]);
  return {
    items: items.map((product) => serializeProduct(product, { own: true })),
    pagination: paginate(page, limit, total),
  };
}

// ---------------------------------------------------------------- writing

async function assertOwnBatch(user, batchId) {
  const exists = await AgriculturalBatch.exists({ _id: batchId, producer: user._id });
  if (!exists) throw new AppError(400, 'INVALID_BATCH', 'Batch not found');
}

const EDITABLE_FIELDS = [
  'title',
  'description',
  'category',
  'priceMillimes',
  'unit',
  'quantityAvailable',
  'minOrderQuantity',
  'governorate',
];

export async function createProduct(user, input) {
  if (input.batch) await assertOwnBatch(user, input.batch);

  const created = await Product.create({
    ...input,
    // These come from the login, never from the request.
    seller: user._id,
    governorate: input.governorate ?? user.governorate,
    status: input.quantityAvailable > 0 ? PRODUCT_STATUS.ACTIVE : PRODUCT_STATUS.SOLD_OUT,
  });

  const product = await Product.findById(created._id).populate('batch', 'code');
  return serializeProduct(product, { own: true });
}

/** Loads a product that the user owns. Anything else looks like it does not exist. */
async function loadOwnProduct(user, id) {
  const product = await Product.findById(id);
  if (!product || product.status === PRODUCT_STATUS.REMOVED) throw notFound();
  assertOwner(user, product.seller);
  return product;
}

export async function updateProduct(user, id, updates) {
  const product = await loadOwnProduct(user, id);

  for (const field of EDITABLE_FIELDS) {
    if (field in updates) product[field] = updates[field];
  }
  if (updates.batch === null) {
    product.batch = undefined;
  } else if (updates.batch) {
    await assertOwnBatch(user, updates.batch);
    product.batch = updates.batch;
  }

  // A paused product stays paused until the seller reactivates it. Otherwise stock decides.
  const wantsPause = updates.status ? updates.status === 'paused' : product.status === PRODUCT_STATUS.PAUSED;
  if (wantsPause) {
    product.status = PRODUCT_STATUS.PAUSED;
  } else {
    product.status = product.quantityAvailable > 0 ? PRODUCT_STATUS.ACTIVE : PRODUCT_STATUS.SOLD_OUT;
  }

  await product.save();
  const saved = await Product.findById(product._id).populate('batch', 'code');
  return serializeProduct(saved, { own: true });
}

export async function removeProduct(user, id) {
  const product = await loadOwnProduct(user, id);
  product.status = PRODUCT_STATUS.REMOVED;
  await product.save();
}

/** One of the user's own products, in any visible state (used by the edit screen). */
export async function getMyProduct(user, id) {
  const product = await loadOwnProduct(user, id);
  const populated = await Product.findById(product._id).populate('batch', 'code');
  return serializeProduct(populated, { own: true });
}