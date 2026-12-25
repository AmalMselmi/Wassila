import { Trip, TripRequest, Harvest, User, Rating } from '../models/index.js';
import { HARVEST_STATUS } from '../config/market.constants.js';
import { TRIP_STATUS, TRIP_TRANSITIONS } from '../config/mobility.constants.js';
import { AppError } from '../utils/AppError.js';
import { inTransaction } from '../utils/transaction.js';
import { publicUser, same } from '../utils/people.js';
import { recordAudit } from '../audit/audit.service.js';

const TRANSPORTER_FIELDS = 'username displayName governorate verification';
const START_WINDOW_MS = 2 * 60 * 60 * 1000; // a trip can be started 2 hours before departure
const notFound = () => new AppError(404, 'NOT_FOUND', 'Trip not found');
const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });
const placeOf = (place) => ({ governorate: place?.governorate, locality: place?.locality });

export async function ratingSummary(userId) {
  const [row] = await Rating.aggregate([
    { $match: { ratee: userId } },
    { $group: { _id: null, average: { $avg: '$score' }, count: { $sum: 1 } } },
  ]);
  return { average: row ? Math.round(row.average * 10) / 10 : null, count: row?.count ?? 0 };
}

/** The plate number is never part of a trip. It is revealed to a passenger only after acceptance. */
function serializeTrip(doc, viewer, rating) {
  return {
    id: String(doc._id),
    origin: placeOf(doc.origin),
    destination: placeOf(doc.destination),
    departureAt: doc.departureAt,
    seatsTotal: doc.seatsTotal,
    seatsAvailable: doc.seatsAvailable,
    pricePerSeatMillimes: doc.pricePerSeatMillimes,
    cargoCapacityKg: doc.cargoCapacityKg,
    cargoAvailableKg: doc.cargoAvailableKg,
    cargoPricePerKgMillimes: doc.cargoPricePerKgMillimes,
    womenOnly: Boolean(doc.womenOnly),
    vehicleType: doc.vehicleType,
    vehicleModel: doc.vehicleModel,
    harvest: doc.harvest ? String(doc.harvest) : undefined,
    notes: doc.notes,
    status: doc.status,
    cancelReason: doc.status === TRIP_STATUS.CANCELLED ? doc.cancelReason : undefined,
    isMine: same(doc.transporter, viewer._id),
    transporter: { ...publicUser(doc.transporter), ...(rating && { rating }) },
    createdAt: doc.createdAt,
  };
}

// ---------------------------------------------------------------- reading

export async function listTrips(user, { scope, page, limit, origin, destination, kind }) {
  const filter =
    scope === 'mine'
      ? { transporter: user._id }
      : { status: TRIP_STATUS.SCHEDULED, departureAt: { $gt: new Date() }, transporter: { $ne: user._id } };
  if (origin) filter['origin.governorate'] = origin;
  if (destination) filter['destination.governorate'] = destination;
  if (kind === 'passenger') filter.seatsAvailable = { $gt: 0 };
  if (kind === 'cargo') filter.cargoAvailableKg = { $gt: 0 };

  const sort = scope === 'mine' ? { departureAt: -1, _id: -1 } : { departureAt: 1, _id: 1 };
  const [items, total] = await Promise.all([
    Trip.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).populate('transporter', TRANSPORTER_FIELDS).lean(),
    Trip.countDocuments(filter),
  ]);
  return { items: items.map((trip) => serializeTrip(trip, user)), pagination: paginate(page, limit, total) };
}

export async function getTrip(user, id) {
  const trip = await Trip.findById(id).populate('transporter', TRANSPORTER_FIELDS).lean();
  if (!trip) throw notFound();
  return serializeTrip(trip, user, await ratingSummary(trip.transporter._id));
}

// ---------------------------------------------------------------- publishing and editing

export async function createTrip(user, input) {
  if (input.womenOnly) {
    // Gender is private and hidden by default, so it must be loaded explicitly.
    const full = await User.findById(user._id).select('+gender');
    if (full?.gender !== 'female') {
      throw new AppError(403, 'WOMEN_ONLY_NOT_ALLOWED', 'Only transporters who declared being women can publish women-only trips');
    }
  }
  if (input.harvest && !(await Harvest.exists({ _id: input.harvest, status: HARVEST_STATUS.OPEN }))) {
    throw new AppError(400, 'INVALID_HARVEST', 'Harvest not found');
  }

  const trip = await Trip.create({ ...input, transporter: user._id, status: TRIP_STATUS.SCHEDULED });
  return getTrip(user, trip._id);
}

export async function updateTrip(user, id, updates) {
  const updated = await Trip.findOneAndUpdate(
    { _id: id, transporter: user._id, status: TRIP_STATUS.SCHEDULED },
    { $set: updates },
    { returnDocument: 'after', runValidators: true }
  );
  if (!updated) {
    const exists = await Trip.exists({ _id: id, transporter: user._id });
    throw exists ? new AppError(409, 'INVALID_TRANSITION', 'Only a scheduled trip can be edited') : notFound();
  }
  return getTrip(user, id);
}

// ---------------------------------------------------------------- lifecycle

/** The TRIP_TRANSITIONS table says from which statuses a transporter may move a trip to `to`. */
async function transition(user, id, to, { session, set = {}, extraFilter = {} } = {}) {
  const allowedFrom = Object.entries(TRIP_TRANSITIONS)
    .filter(([, targets]) => targets[to]?.includes('transporter'))
    .map(([from]) => from);

  const updated = await Trip.findOneAndUpdate(
    { _id: id, transporter: user._id, status: { $in: allowedFrom }, ...extraFilter },
    { $set: { status: to, ...set } },
    { returnDocument: 'after', session }
  );
  if (updated) return updated;

  const trip = await Trip.findOne({ _id: id, transporter: user._id }).select('status').lean();
  if (!trip) throw notFound();
  if (!allowedFrom.includes(trip.status)) {
    throw new AppError(409, 'INVALID_TRANSITION', `A trip that is ${trip.status} cannot become ${to}`);
  }
  throw new AppError(409, 'TOO_EARLY', 'A trip can be started up to 2 hours before departure');
}

export async function startTrip(user, id) {
  await transition(user, id, TRIP_STATUS.IN_PROGRESS, {
    set: { startedAt: new Date() },
    extraFilter: { departureAt: { $lte: new Date(Date.now() + START_WINDOW_MS) } },
  });
  return getTrip(user, id);
}

export async function completeTrip(user, id) {
  await transition(user, id, TRIP_STATUS.COMPLETED, { set: { completedAt: new Date() } });
  return getTrip(user, id);
}

/** Cancelling a trip also cancels all its pending and accepted requests, in one transaction. */
export async function cancelTrip(user, id, { reason }, { req }) {
  const now = new Date();
  await inTransaction(async (session) => {
    await transition(user, id, TRIP_STATUS.CANCELLED, {
      session,
      set: { cancelledAt: now, cancelledBy: user._id, ...(reason && { cancelReason: reason }) },
    });
    await TripRequest.updateMany(
      { trip: id, status: { $in: ['pending', 'accepted'] } },
      { $set: { status: 'cancelled', isActive: false, cancelledBy: user._id, cancelledAt: now } },
      { session }
    );
  });
  await recordAudit({
    req,
    actor: user,
    action: 'trip.cancel',
    targetType: 'Trip',
    targetId: id,
    outcome: 'success',
  });
  return getTrip(user, id);
}