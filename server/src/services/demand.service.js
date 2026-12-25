import { Demand, DemandContribution, User } from '../models/index.js';
import { DEMAND_STATUS, CONTRIBUTION_STATUS } from '../config/market.constants.js';
import { AppError } from '../utils/AppError.js';
import { inTransaction } from '../utils/transaction.js';

const EPSILON = 0.0005;
const USER_FIELDS = 'username displayName governorate';

const notFound = () => new AppError(404, 'NOT_FOUND', 'Group sale not found');
const closedError = () => new AppError(409, 'DEMAND_CLOSED', 'This group sale is no longer open');
const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });
const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b);

/** An open need whose date has passed counts as expired (no background job is needed). */
function effectiveStatus(demand) {
  return demand.status === DEMAND_STATUS.OPEN && demand.neededBy <= new Date()
    ? DEMAND_STATUS.EXPIRED
    : demand.status;
}

const publicUser = (user) =>
  user?.username
    ? { id: String(user._id), username: user.username, displayName: user.displayName, governorate: user.governorate }
    : undefined;

// ---------------------------------------------------------------- serialisation

function serializeDemand(demand, viewer) {
  const doc = typeof demand.toObject === 'function' ? demand.toObject() : demand;
  return {
    id: String(doc._id),
    title: doc.title,
    description: doc.description,
    productName: doc.productName,
    category: doc.category,
    quantityNeeded: doc.quantityNeeded,
    maxUnitPriceMillimes: doc.maxUnitPriceMillimes,
    governorate: doc.governorate,
    neededBy: doc.neededBy,
    status: effectiveStatus(doc),
    quantityCommitted: doc.quantityCommitted,
    remaining: Math.max(doc.quantityNeeded.amount - doc.quantityCommitted, 0),
    isMine: same(doc.buyer, viewer._id),
    buyer: publicUser(doc.buyer),
    createdAt: doc.createdAt,
  };
}

function serializeContribution(contribution, { showPhone = false } = {}) {
  const doc = typeof contribution.toObject === 'function' ? contribution.toObject() : contribution;
  const producer = publicUser(doc.producer);
  return {
    id: String(doc._id),
    quantity: doc.quantity,
    unitPriceMillimes: doc.unitPriceMillimes,
    note: doc.note,
    status: doc.status,
    createdAt: doc.createdAt,
    ...(producer && { producer: { ...producer, ...(showPhone && doc.producer.phone ? { phone: doc.producer.phone } : {}) } }),
  };
}

// ---------------------------------------------------------------- reading

export async function listDemands(user, { scope, page, limit, category, governorate }) {
  const filter =
    scope === 'mine'
      ? { buyer: user._id }
      : { buyer: { $ne: user._id }, status: DEMAND_STATUS.OPEN, neededBy: { $gt: new Date() } };
  if (category) filter.category = category;
  if (governorate) filter.governorate = governorate;

  const sort = scope === 'mine' ? { createdAt: -1, _id: -1 } : { neededBy: 1, _id: 1 };
  const [items, total] = await Promise.all([
    Demand.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).populate('buyer', USER_FIELDS),
    Demand.countDocuments(filter),
  ]);
  return { items: items.map((demand) => serializeDemand(demand, user)), pagination: paginate(page, limit, total) };
}

/** The buyer sees every offer. A producer sees only their own, and the buyer's phone once accepted. */
export async function getDemand(user, id) {
  const demand = await Demand.findById(id).populate('buyer', USER_FIELDS);
  if (!demand) throw notFound();

  const result = serializeDemand(demand, user);
  if (result.isMine) {
    const contributions = await DemandContribution.find({
      demand: demand._id,
      status: { $ne: CONTRIBUTION_STATUS.WITHDRAWN },
    })
      .sort({ createdAt: 1 })
      .populate('producer', `${USER_FIELDS} +phone`);
    result.contributions = contributions.map((entry) =>
      serializeContribution(entry, { showPhone: entry.status === CONTRIBUTION_STATUS.ACCEPTED })
    );
    return result;
  }

  const mine = await DemandContribution.findOne({ demand: demand._id, producer: user._id });
  // Closed or expired needs are visible only to producers who took part.
  if (!mine && result.status !== DEMAND_STATUS.OPEN) throw notFound();

  if (mine) {
    result.myContribution = serializeContribution(mine);
    if (mine.status === CONTRIBUTION_STATUS.ACCEPTED) {
      const buyer = await User.findById(demand.buyer._id).select('+phone');
      result.buyer = { ...result.buyer, phone: buyer.phone };
    }
  }
  return result;
}

// ---------------------------------------------------------------- the buyer

export async function createDemand(user, input) {
  const demand = await Demand.create({
    ...input,
    buyer: user._id, // from the login, never from the request
    governorate: input.governorate ?? user.governorate,
    status: DEMAND_STATUS.OPEN,
  });
  return getDemand(user, demand._id);
}

async function loadOwnDemand(user, id) {
  const demand = await Demand.findOne({ _id: id, buyer: user._id });
  if (!demand) throw notFound();
  return demand;
}

export async function closeDemand(user, id) {
  const demand = await loadOwnDemand(user, id);
  if (demand.status !== DEMAND_STATUS.OPEN) throw closedError();

  const closed = await Demand.findOneAndUpdate(
    { _id: demand._id, status: DEMAND_STATUS.OPEN },
    { $set: { status: DEMAND_STATUS.CLOSED } }
  );
  if (!closed) throw closedError();
  return getDemand(user, id);
}

async function loadContribution(demandId, contributionId, extra = {}) {
  const contribution = await DemandContribution.findOne({ _id: contributionId, demand: demandId, ...extra });
  if (!contribution) throw new AppError(404, 'NOT_FOUND', 'Offer not found');
  return contribution;
}

/** Accepting adds the offer to the committed quantity. Both changes happen in one transaction. */
export async function acceptContribution(user, id, contributionId) {
  const demand = await loadOwnDemand(user, id);
  if (effectiveStatus(demand) !== DEMAND_STATUS.OPEN) throw closedError();
  const contribution = await loadContribution(demand._id, contributionId);
  const needed = demand.quantityNeeded.amount;

  await inTransaction(async (session) => {
    const claimed = await DemandContribution.findOneAndUpdate(
      { _id: contribution._id, status: CONTRIBUTION_STATUS.OFFERED },
      { $set: { status: CONTRIBUTION_STATUS.ACCEPTED } },
      { session }
    );
    if (!claimed) throw new AppError(409, 'INVALID_STATE', 'This offer can no longer be accepted');

    // Conditional update: it only succeeds if the offer still fits in what is missing.
    const updated = await Demand.findOneAndUpdate(
      {
        _id: demand._id,
        status: DEMAND_STATUS.OPEN,
        quantityCommitted: { $lte: needed - contribution.quantity + EPSILON },
      },
      { $inc: { quantityCommitted: contribution.quantity } },
      { returnDocument: 'after', session }
    );
    if (!updated) {
      throw new AppError(409, 'EXCEEDS_REMAINING', 'This offer is larger than what is still needed');
    }
    if (updated.quantityCommitted >= needed - EPSILON) {
      await Demand.updateOne({ _id: updated._id }, { $set: { status: DEMAND_STATUS.FULFILLED } }, { session });
    }
  });
  return getDemand(user, id);
}

export async function rejectContribution(user, id, contributionId) {
  const demand = await loadOwnDemand(user, id);
  const contribution = await loadContribution(demand._id, contributionId);

  const rejected = await DemandContribution.findOneAndUpdate(
    { _id: contribution._id, status: CONTRIBUTION_STATUS.OFFERED },
    { $set: { status: CONTRIBUTION_STATUS.REJECTED } }
  );
  if (!rejected) throw new AppError(409, 'INVALID_STATE', 'This offer can no longer be rejected');
  return getDemand(user, id);
}

// ---------------------------------------------------------------- the producer

/** Makes the producer's offer, or updates it while it is still "offered" (or after a withdrawal). */
export async function contribute(user, id, { quantity, unitPriceMillimes, note }) {
  const demand = await Demand.findById(id);
  if (!demand) throw notFound();
  if (same(demand.buyer, user._id)) throw new AppError(400, 'OWN_DEMAND', 'You cannot make an offer on your own need');
  if (effectiveStatus(demand) !== DEMAND_STATUS.OPEN) throw closedError();

  const remaining = demand.quantityNeeded.amount - demand.quantityCommitted;
  if (quantity > remaining + EPSILON) {
    throw new AppError(409, 'EXCEEDS_REMAINING', 'Your offer is larger than what is still needed');
  }
  if (demand.maxUnitPriceMillimes != null && unitPriceMillimes > demand.maxUnitPriceMillimes) {
    throw new AppError(400, 'PRICE_TOO_HIGH', 'Your price is above the buyer’s maximum');
  }

  const fields = { quantity, unitPriceMillimes, note, status: CONTRIBUTION_STATUS.OFFERED };
  const existing = await DemandContribution.findOne({ demand: demand._id, producer: user._id });

  if (!existing) {
    try {
      await DemandContribution.create({ demand: demand._id, producer: user._id, ...fields });
    } catch (error) {
      if (error?.code === 11000) throw new AppError(409, 'CONTRIBUTION_EXISTS', 'You already made an offer');
      throw error;
    }
  } else {
    const editable = [CONTRIBUTION_STATUS.OFFERED, CONTRIBUTION_STATUS.WITHDRAWN];
    const updated = await DemandContribution.findOneAndUpdate(
      { _id: existing._id, status: { $in: editable } },
      { $set: fields }
    );
    if (!updated) throw new AppError(409, 'CONTRIBUTION_FINAL', 'This offer has already been decided');
  }
  return getDemand(user, id);
}

export async function withdrawContribution(user, id, contributionId) {
  const contribution = await loadContribution(id, contributionId, { producer: user._id });
  const withdrawn = await DemandContribution.findOneAndUpdate(
    { _id: contribution._id, status: CONTRIBUTION_STATUS.OFFERED },
    { $set: { status: CONTRIBUTION_STATUS.WITHDRAWN } }
  );
  if (!withdrawn) throw new AppError(409, 'INVALID_STATE', 'Only a pending offer can be withdrawn');
  return getDemand(user, id);
}