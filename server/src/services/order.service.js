import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Order, Product, User } from '../models/index.js';
import { ACCOUNT_STATUS } from '../config/constants.js';
import { ORDER_STATUS, ORDER_TRANSITIONS, PRODUCT_STATUS } from '../config/market.constants.js';
import { AppError } from '../utils/AppError.js';
import { hashToken } from './token.service.js';
import { recordAudit } from '../audit/audit.service.js';

const OPEN_STATUSES = [ORDER_STATUS.PENDING, ORDER_STATUS.COUNTER_OFFERED];
// Phone numbers are shared only once the seller has accepted.
const CONTACT_SHARED_STATUSES = new Set([
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.DISPATCHED,
  ORDER_STATUS.DELIVERED,
]);
const DELIVERY_TOKEN_DAYS = 14;
// Quantities can be decimal (e.g. 2.5 kg): anything below this counts as "none left".
const STOCK_EPSILON = 0.0005;

const notFound = () => new AppError(404, 'NOT_FOUND', 'Order not found');
const computeTotal = (quantity, unitPriceMillimes) => Math.round(quantity * unitPriceMillimes);
const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });

// ---------------------------------------------------------------- serialisation

function serializeOrder(order, role, counterpart, { showPhone = false } = {}) {
  const doc = typeof order.toObject === 'function' ? order.toObject() : order;
  const partyOf = (id) => (String(id) === String(doc.buyer) ? 'buyer' : 'seller');

  return {
    id: String(doc._id),
    code: doc.code,
    myRole: role,
    status: doc.status,
    product: String(doc.product),
    productSnapshot: doc.productSnapshot,
    quantity: doc.quantity,
    unitPriceMillimes: doc.unitPriceMillimes,
    totalMillimes: doc.totalMillimes,
    counterOffer: doc.counterOffer?.at
      ? {
          quantity: doc.counterOffer.quantity,
          unitPriceMillimes: doc.counterOffer.unitPriceMillimes,
          message: doc.counterOffer.message,
          at: doc.counterOffer.at,
        }
      : undefined,
    delivery: doc.delivery,
    buyerNote: doc.buyerNote,
    rejectedReason: doc.rejectedReason,
    cancelReason: doc.cancelReason,
    cancelledBy: doc.cancelledBy ? partyOf(doc.cancelledBy) : undefined,
    statusHistory: (doc.statusHistory ?? []).map((entry) => ({
      status: entry.status,
      at: entry.at,
      by: partyOf(entry.by),
      note: entry.note,
    })),
    deliveredAt: doc.deliveredAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    counterpart: counterpart
      ? {
          id: String(counterpart._id),
          username: counterpart.username,
          displayName: counterpart.displayName,
          governorate: counterpart.governorate,
          ...(showPhone && counterpart.phone ? { phone: counterpart.phone } : {}),
        }
      : undefined,
  };
}

/** One order, with the other party. The phone is included only after acceptance. */
async function present(order, role) {
  const counterpartId = role === 'buyer' ? order.seller : order.buyer;
  const showPhone = CONTACT_SHARED_STATUSES.has(order.status);
  const counterpart = await User.findById(counterpartId).select(
    showPhone ? 'username displayName governorate +phone' : 'username displayName governorate'
  );
  return serializeOrder(order, role, counterpart, { showPhone });
}

/** Lists never include phone numbers. */
async function presentMany(orders, role) {
  const counterpartOf = (order) => (role === 'buyer' ? order.seller : order.buyer);
  const users = await User.find({ _id: { $in: orders.map(counterpartOf) } }).select(
    'username displayName governorate'
  );
  const byId = new Map(users.map((user) => [String(user._id), user]));
  return orders.map((order) => serializeOrder(order, role, byId.get(String(counterpartOf(order)))));
}

// ---------------------------------------------------------------- access and state machine

function roleOf(user, order) {
  if (String(order.buyer) === String(user._id)) return 'buyer';
  if (String(order.seller) === String(user._id)) return 'seller';
  return null;
}

/** Loads an order that the user is a party to. Anyone else gets "not found". */
async function loadOrderFor(user, id, { withToken = false } = {}) {
  let query = Order.findById(id);
  if (withToken) query = query.select('+deliveryTokenHash +deliveryTokenExpiresAt');
  const order = await query;
  const role = order ? roleOf(user, order) : null;
  if (!role) throw notFound();
  return { order, role };
}

/** The ORDER_TRANSITIONS table decides what is allowed, and who may do it. */
function assertCanTransition(order, to, role) {
  const allowed = ORDER_TRANSITIONS[order.status]?.[to] ?? [];
  if (allowed.length === 0) {
    throw new AppError(409, 'INVALID_TRANSITION', `An order that is ${order.status} cannot become ${to}`);
  }
  if (!allowed.includes(role)) {
    throw new AppError(403, 'FORBIDDEN', 'You cannot perform this action on this order');
  }
}

/**
 * Moves the order to a new status, but only if it still has the status we read.
 * Two simultaneous actions on the same order cannot both succeed.
 */
async function claim(order, to, actor, { set = {}, unset = {}, session } = {}) {
  const update = {
    $set: { status: to, ...set },
    $push: { statusHistory: { status: to, at: new Date(), by: actor._id } },
  };
  if (Object.keys(unset).length > 0) update.$unset = unset;

  const updated = await Order.findOneAndUpdate({ _id: order._id, status: order.status }, update, {
    returnDocument: 'after',
    session,
  });
  if (!updated) {
    throw new AppError(409, 'ORDER_CHANGED', 'This order was just modified, please reload it');
  }
  return updated;
}

async function inTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

function newDeliveryToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  return {
    token,
    hash: hashToken(token),
    expiresAt: new Date(Date.now() + DELIVERY_TOKEN_DAYS * 24 * 60 * 60 * 1000),
  };
}

// ---------------------------------------------------------------- reading

export async function listOrders(user, { as, status, page, limit }) {
  const filter = { [as]: user._id }; // `as` is validated: only "buyer" or "seller"
  if (status) filter.status = status;

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Order.countDocuments(filter),
  ]);
  return { items: await presentMany(orders, as), pagination: paginate(page, limit, total) };
}

export async function getOrder(user, id) {
  const { order, role } = await loadOrderFor(user, id);
  return present(order, role);
}

// ---------------------------------------------------------------- creating

export async function createOrder(user, { productId, quantity, delivery, buyerNote }) {
  const product = await Product.findOne({ _id: productId, status: PRODUCT_STATUS.ACTIVE }).populate(
    'batch',
    'code'
  );
  const sellerActive = product
    ? await User.exists({ _id: product.seller, accountStatus: ACCOUNT_STATUS.ACTIVE })
    : null;
  if (!product || !sellerActive) throw new AppError(404, 'NOT_FOUND', 'Product not found');

  if (String(product.seller) === String(user._id)) {
    throw new AppError(400, 'OWN_PRODUCT', 'You cannot order your own product');
  }
  if (quantity < product.minOrderQuantity) {
    throw new AppError(400, 'BELOW_MINIMUM', `The minimum order is ${product.minOrderQuantity} ${product.unit}`);
  }
  if (quantity > product.quantityAvailable) {
    throw new AppError(409, 'INSUFFICIENT_STOCK', 'Not enough stock for this quantity');
  }
  const alreadyOpen = await Order.exists({
    buyer: user._id,
    product: product._id,
    status: { $in: OPEN_STATUSES },
  });
  if (alreadyOpen) {
    throw new AppError(409, 'ORDER_ALREADY_OPEN', 'You already have an open order for this product');
  }

  const order = await Order.create({
    buyer: user._id,
    seller: product.seller,
    product: product._id,
    // Copied now, so later edits to the listing never change this order.
    productSnapshot: { title: product.title, unit: product.unit, batchCode: product.batch?.code },
    quantity,
    unitPriceMillimes: product.priceMillimes, // from the product, never from the client
    status: ORDER_STATUS.PENDING,
    statusHistory: [{ status: ORDER_STATUS.PENDING, by: user._id }],
    delivery,
    buyerNote,
  });
  return present(order, 'buyer');
}

// ---------------------------------------------------------------- seller and buyer decisions

/** Accepting reserves the stock. The status change and the stock decrement happen together. */
export async function acceptOrder(user, id) {
  const { order, role } = await loadOrderFor(user, id);
  assertCanTransition(order, ORDER_STATUS.ACCEPTED, role);

  // Accepting a counter-offer means accepting the seller's proposed quantity and price.
  const counter = order.status === ORDER_STATUS.COUNTER_OFFERED ? order.counterOffer : undefined;
  const quantity = counter?.quantity ?? order.quantity;
  const unitPriceMillimes = counter?.unitPriceMillimes ?? order.unitPriceMillimes;

  const updated = await inTransaction(async (session) => {
    const claimed = await claim(order, ORDER_STATUS.ACCEPTED, user, {
      session,
      set: { quantity, unitPriceMillimes, totalMillimes: computeTotal(quantity, unitPriceMillimes) },
    });

    // Conditional decrement: it only succeeds if enough stock is left right now.
    const product = await Product.findOneAndUpdate(
      {
        _id: order.product,
        status: { $in: [PRODUCT_STATUS.ACTIVE, PRODUCT_STATUS.PAUSED] },
        quantityAvailable: { $gte: quantity },
      },
      { $inc: { quantityAvailable: -quantity } },
      { returnDocument: 'after', session }
    );
    if (!product) {
      throw new AppError(409, 'INSUFFICIENT_STOCK', 'Not enough stock for this order');
    }
    if (product.quantityAvailable < STOCK_EPSILON && product.status === PRODUCT_STATUS.ACTIVE) {
      await Product.updateOne(
        { _id: product._id },
        { $set: { status: PRODUCT_STATUS.SOLD_OUT } },
        { session }
      );
    }
    return claimed;
  });
  return present(updated, role);
}

export async function rejectOrder(user, id, { reason }) {
  const { order, role } = await loadOrderFor(user, id);
  assertCanTransition(order, ORDER_STATUS.REJECTED, role);
  const updated = await claim(order, ORDER_STATUS.REJECTED, user, {
    set: reason ? { rejectedReason: reason } : {},
  });
  return present(updated, role);
}

export async function counterOffer(user, id, { quantity, unitPriceMillimes, message }) {
  const { order, role } = await loadOrderFor(user, id);
  assertCanTransition(order, ORDER_STATUS.COUNTER_OFFERED, role);

  const proposal = {
    ...(quantity !== undefined && { quantity }),
    ...(unitPriceMillimes !== undefined && { unitPriceMillimes }),
    ...(message && { message }),
    at: new Date(),
  };
  const updated = await claim(order, ORDER_STATUS.COUNTER_OFFERED, user, { set: { counterOffer: proposal } });
  return present(updated, role);
}

export async function prepareOrder(user, id) {
  const { order, role } = await loadOrderFor(user, id);
  assertCanTransition(order, ORDER_STATUS.PREPARING, role);
  return present(await claim(order, ORDER_STATUS.PREPARING, user), role);
}

// ---------------------------------------------------------------- delivery

/** Dispatching creates the delivery code. It is returned once and stored only as a hash. */
export async function dispatchOrder(user, id) {
  const { order, role } = await loadOrderFor(user, id);
  assertCanTransition(order, ORDER_STATUS.DISPATCHED, role);

  const { token, hash, expiresAt } = newDeliveryToken();
  const updated = await claim(order, ORDER_STATUS.DISPATCHED, user, {
    set: { deliveryTokenHash: hash, deliveryTokenExpiresAt: expiresAt },
  });
  return { order: await present(updated, role), deliveryToken: token, deliveryTokenExpiresAt: expiresAt };
}

/** The seller can issue a new code if it was lost or expired. The old code stops working. */
export async function reissueDeliveryToken(user, id, { req }) {
  const { order, role } = await loadOrderFor(user, id);
  if (role !== 'seller') {
    throw new AppError(403, 'FORBIDDEN', 'You cannot perform this action on this order');
  }
  if (order.status !== ORDER_STATUS.DISPATCHED) {
    throw new AppError(409, 'INVALID_TRANSITION', 'A delivery code only exists while the order is dispatched');
  }

  const { token, hash, expiresAt } = newDeliveryToken();
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: ORDER_STATUS.DISPATCHED },
    { $set: { deliveryTokenHash: hash, deliveryTokenExpiresAt: expiresAt } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new AppError(409, 'ORDER_CHANGED', 'This order was just modified, please reload it');

  await recordAudit({
    req,
    actor: user,
    action: 'order.delivery_token_reissue',
    targetType: 'Order',
    targetId: order._id,
    outcome: 'success',
  });
  return { order: await present(updated, role), deliveryToken: token, deliveryTokenExpiresAt: expiresAt };
}

/**
 * Only the authenticated buyer of this order, presenting the code from the seller, can
 * confirm delivery. Scanning a QR code on its own proves nothing.
 */
export async function confirmDelivery(user, id, token, { req }) {
  const { order, role } = await loadOrderFor(user, id, { withToken: true });
  assertCanTransition(order, ORDER_STATUS.DELIVERED, role); // buyer only, and only when dispatched

  const stored = order.deliveryTokenHash;
  const notExpired = order.deliveryTokenExpiresAt && order.deliveryTokenExpiresAt > new Date();
  const valid =
    Boolean(stored) &&
    stored.length === 64 &&
    notExpired &&
    crypto.timingSafeEqual(Buffer.from(stored, 'hex'), Buffer.from(hashToken(token), 'hex'));

  if (!valid) {
    await recordAudit({
      req,
      actor: user,
      action: 'order.delivery_confirm',
      targetType: 'Order',
      targetId: order._id,
      outcome: 'failure',
    });
    throw new AppError(400, 'INVALID_DELIVERY_TOKEN', 'Invalid or expired delivery code');
  }

  // The code is removed as it is used: it works exactly once.
  const updated = await claim(order, ORDER_STATUS.DELIVERED, user, {
    set: { deliveredAt: new Date() },
    unset: { deliveryTokenHash: 1, deliveryTokenExpiresAt: 1 },
  });
  await recordAudit({
    req,
    actor: user,
    action: 'order.delivery_confirm',
    targetType: 'Order',
    targetId: order._id,
    outcome: 'success',
  });
  return present(updated, role);
}

// ---------------------------------------------------------------- cancelling

/** Cancelling an accepted order gives the reserved stock back, in the same transaction. */
export async function cancelOrder(user, id, { reason }, { req }) {
  const { order, role } = await loadOrderFor(user, id);
  assertCanTransition(order, ORDER_STATUS.CANCELLED, role);

  const set = { cancelledBy: user._id, ...(reason && { cancelReason: reason }) };
  const holdsStock = [ORDER_STATUS.ACCEPTED, ORDER_STATUS.PREPARING].includes(order.status);

  const updated = holdsStock
    ? await inTransaction(async (session) => {
        const claimed = await claim(order, ORDER_STATUS.CANCELLED, user, { session, set });
        await Product.updateOne(
          { _id: order.product },
          { $inc: { quantityAvailable: order.quantity } },
          { session }
        );
        // A sold-out product becomes available again.
        await Product.updateOne(
          { _id: order.product, status: PRODUCT_STATUS.SOLD_OUT, quantityAvailable: { $gt: STOCK_EPSILON } },
          { $set: { status: PRODUCT_STATUS.ACTIVE } },
          { session }
        );
        return claimed;
      })
    : await claim(order, ORDER_STATUS.CANCELLED, user, { set });

  await recordAudit({
    req,
    actor: user,
    action: 'order.cancel',
    targetType: 'Order',
    targetId: order._id,
    outcome: 'success',
    details: { from: order.status },
  });
  return present(updated, role);
}