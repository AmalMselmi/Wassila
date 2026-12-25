import {
  Trip,
  TripRequest,
  TripConfirmation,
  Rating,
  User,
} from '../models/index.js';
import { TRIP_STATUS, TRIP_REQUEST_STATUS } from '../config/mobility.constants.js';
import { AppError } from '../utils/AppError.js';
import { inTransaction } from '../utils/transaction.js';
import { same } from '../utils/people.js';
import { recordAudit } from '../audit/audit.service.js';

const EPSILON = 0.0005;
const CONFIRM_WINDOW_MS = 3 * 60 * 60 * 1000; // confirmation opens 3 hours before departure
const USER_FIELDS = 'username displayName governorate';

const notFound = () => new AppError(404, 'NOT_FOUND', 'Request not found');
const forbidden = () => new AppError(403, 'FORBIDDEN', 'You cannot perform this action on this request');
const invalidState = (message) => new AppError(409, 'INVALID_STATE', message);
const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });

const capacityOf = (request) =>
  request.kind === 'passenger'
    ? { field: 'seatsAvailable', amount: request.seats }
    : { field: 'cargoAvailableKg', amount: request.cargoKg };

// ---------------------------------------------------------------- serialisation

const tripLite = (trip) =>
  trip && {
    id: String(trip._id),
    origin: { governorate: trip.origin?.governorate, locality: trip.origin?.locality },
    destination: { governorate: trip.destination?.governorate, locality: trip.destination?.locality },
    departureAt: trip.departureAt,
    status: trip.status,
  };

function serializeRequest(request, role, extras = {}) {
  const doc = typeof request.toObject === 'function' ? request.toObject() : request;
  return {
    id: String(doc._id),
    tripId: String(doc.trip?._id ?? doc.trip),
    kind: doc.kind,
    seats: doc.seats,
    cargoKg: doc.cargoKg,
    cargoDescription: doc.cargoDescription,
    pickupLocality: doc.pickupLocality,
    message: doc.message,
    status: doc.status,
    refusalReason: doc.refusalReason,
    myRole: role,
    createdAt: doc.createdAt,
    respondedAt: doc.respondedAt,
    ...extras,
  };
}

/** One request in detail. Phone and vehicle plate appear only once it is accepted. */
async function present(request, role, viewer) {
  const accepted = request.status === TRIP_REQUEST_STATUS.ACCEPTED;
  const counterpartId = role === 'requester' ? request.transporter : request.requester;

  const [trip, counterpart, confirmation, rated] = await Promise.all([
    Trip.findById(request.trip).select('origin destination departureAt status').lean(),
    User.findById(counterpartId)
      .select(accepted ? `${USER_FIELDS} +phone transporterProfile` : USER_FIELDS)
      .lean(),
    accepted ? TripConfirmation.findOne({ tripRequest: request._id }).lean() : null,
    Rating.exists({ tripRequest: request._id, rater: viewer._id }),
  ]);

  const mine = role === 'requester' ? confirmation?.passengerConfirmedAt : confirmation?.transporterConfirmedAt;
  const other = role === 'requester' ? confirmation?.transporterConfirmedAt : confirmation?.passengerConfirmedAt;
  const confirmed = Boolean(mine && other);

  return serializeRequest(request, role, {
    trip: tripLite(trip),
    counterpart: counterpart && {
      id: String(counterpart._id),
      username: counterpart.username,
      displayName: counterpart.displayName,
      governorate: counterpart.governorate,
      ...(accepted && counterpart.phone ? { phone: counterpart.phone } : {}),
    },
    ...(accepted && role === 'requester' && counterpart?.transporterProfile
      ? {
          vehicle: {
            type: counterpart.transporterProfile.vehicleType,
            model: counterpart.transporterProfile.vehicleModel,
            plateNumber: counterpart.transporterProfile.plateNumber,
          },
        }
      : {}),
    ...(confirmation ? { confirmation: { mine: Boolean(mine), other: Boolean(other), confirmed } } : {}),
    canRate: trip?.status === TRIP_STATUS.COMPLETED && confirmed && !rated,
  });
}

/** A request the user is a party to. Anyone else gets "not found". */
async function loadFor(user, id) {
  const request = await TripRequest.findById(id);
  let role = null;
  if (request && same(request.requester, user._id)) role = 'requester';
  else if (request && same(request.transporter, user._id)) role = 'transporter';
  if (!role) throw notFound();
  return { request, role };
}

// ---------------------------------------------------------------- reading

export async function listRequests(user, { as, status, trip, page, limit }) {
  const filter = { [as]: user._id }; // `as` is validated: only "requester" or "transporter"
  if (status) filter.status = status;
  if (trip) filter.trip = trip;

  const [items, total] = await Promise.all([
    TripRequest.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('trip', 'origin destination departureAt status')
      .populate(as === 'requester' ? 'transporter' : 'requester', USER_FIELDS)
      .lean(),
    TripRequest.countDocuments(filter),
  ]);

  return {
    items: items.map((item) => {
      const other = as === 'requester' ? item.transporter : item.requester;
      return serializeRequest(item, as, {
        trip: tripLite(item.trip),
        counterpart: other?.username
          ? { id: String(other._id), username: other.username, displayName: other.displayName, governorate: other.governorate }
          : undefined,
      });
    }),
    pagination: paginate(page, limit, total),
  };
}

export async function getRequest(user, id) {
  const { request, role } = await loadFor(user, id);
  return present(request, role, user);
}

// ---------------------------------------------------------------- creating

export async function createRequest(user, tripId, input) {
  const trip = await Trip.findById(tripId).lean();
  if (!trip) throw new AppError(404, 'NOT_FOUND', 'Trip not found');
  if (same(trip.transporter, user._id)) throw new AppError(400, 'OWN_TRIP', 'You cannot request your own trip');
  if (trip.status !== TRIP_STATUS.SCHEDULED || trip.departureAt <= new Date()) {
    throw new AppError(409, 'TRIP_CLOSED', 'This trip is no longer open for requests');
  }

  if (input.kind === 'passenger') {
    if (!(trip.seatsTotal > 0)) throw new AppError(400, 'NO_SEATS', 'This trip has no passenger seats');
    if (trip.womenOnly) {
      const requester = await User.findById(user._id).select('+gender');
      if (requester?.gender !== 'female') {
        throw new AppError(403, 'WOMEN_ONLY', 'This trip is reserved for women');
      }
    }
    if (input.seats > trip.seatsAvailable) {
      throw new AppError(409, 'NOT_ENOUGH_CAPACITY', 'Not enough seats left');
    }
  } else {
    if (!(trip.cargoCapacityKg > 0)) throw new AppError(400, 'NO_CARGO', 'This trip does not carry cargo');
    if (input.cargoKg > trip.cargoAvailableKg + EPSILON) {
      throw new AppError(409, 'NOT_ENOUGH_CAPACITY', 'Not enough cargo space left');
    }
  }

  try {
    const request = await TripRequest.create({
      ...input,
      trip: trip._id,
      requester: user._id, // from the login, never from the request
      transporter: trip.transporter,
      harvest: trip.harvest,
    });
    return present(request, 'requester', user);
  } catch (error) {
    if (error?.code === 11000) throw new AppError(409, 'REQUEST_EXISTS', 'You already have an open request of this kind');
    throw error;
  }
}

// ---------------------------------------------------------------- the transporter decides

/** Reserves the capacity and creates the confirmation record, all in one transaction. */
export async function acceptRequest(user, id) {
  const { request, role } = await loadFor(user, id);
  if (role !== 'transporter') throw forbidden();

  const { field, amount } = capacityOf(request);
  const now = new Date();

  await inTransaction(async (session) => {
    const claimed = await TripRequest.findOneAndUpdate(
      { _id: request._id, status: TRIP_REQUEST_STATUS.PENDING },
      { $set: { status: TRIP_REQUEST_STATUS.ACCEPTED, respondedAt: now, contactSharedAt: now } },
      { session }
    );
    if (!claimed) throw invalidState('This request can no longer be accepted');

    // Conditional decrement: it only succeeds if enough room is left right now.
    const trip = await Trip.findOneAndUpdate(
      {
        _id: request.trip,
        status: TRIP_STATUS.SCHEDULED,
        departureAt: { $gt: now },
        [field]: { $gte: amount - EPSILON },
      },
      { $inc: { [field]: -amount } },
      { session }
    );
    if (!trip) throw new AppError(409, 'NOT_ENOUGH_CAPACITY', 'Not enough room is left on this trip');

    await TripConfirmation.create(
      [{ tripRequest: request._id, trip: request.trip, passenger: request.requester, transporter: request.transporter }],
      { session }
    );
  });
  return getRequest(user, id);
}

export async function refuseRequest(user, id, { reason }) {
  const { request, role } = await loadFor(user, id);
  if (role !== 'transporter') throw forbidden();

  const updated = await TripRequest.findOneAndUpdate(
    { _id: request._id, status: TRIP_REQUEST_STATUS.PENDING },
    {
      $set: {
        status: TRIP_REQUEST_STATUS.REFUSED,
        isActive: false, // frees the "one open request" slot
        respondedAt: new Date(),
        ...(reason && { refusalReason: reason }),
      },
    }
  );
  if (!updated) throw invalidState('This request can no longer be refused');
  return getRequest(user, id);
}

/** The requester can cancel a pending or accepted request. The transporter only an accepted one. */
export async function cancelRequest(user, id) {
  const { request, role } = await loadFor(user, id);
  const cancellable = role === 'requester' ? ['pending', 'accepted'] : ['accepted'];
  const now = new Date();

  await inTransaction(async (session) => {
    const before = await TripRequest.findOneAndUpdate(
      { _id: request._id, status: { $in: cancellable } },
      { $set: { status: TRIP_REQUEST_STATUS.CANCELLED, isActive: false, cancelledBy: user._id, cancelledAt: now } },
      { returnDocument: 'before', session }
    );
    if (!before) throw invalidState('This request can no longer be cancelled');

    if (before.status === TRIP_REQUEST_STATUS.ACCEPTED) {
      // The capacity goes back to the trip (if it has not started yet).
      const { field, amount } = capacityOf(before);
      await Trip.updateOne({ _id: before.trip, status: TRIP_STATUS.SCHEDULED }, { $inc: { [field]: amount } }, { session });
    }
  });
  return getRequest(user, id);
}

// ---------------------------------------------------------------- confirmation

/**
 * Each party confirms for themselves, while logged in. The link in the QR code alone is not
 * enough: the person must be the passenger or the transporter of this exact request.
 */
export async function confirmRequest(user, id, { req }) {
  const { request, role } = await loadFor(user, id);
  if (request.status !== TRIP_REQUEST_STATUS.ACCEPTED) throw invalidState('Only an accepted request can be confirmed');

  const trip = await Trip.findById(request.trip).select('status departureAt').lean();
  const open =
    trip.status === TRIP_STATUS.IN_PROGRESS ||
    (trip.status === TRIP_STATUS.SCHEDULED && trip.departureAt.getTime() <= Date.now() + CONFIRM_WINDOW_MS);
  if (!open) throw new AppError(409, 'TOO_EARLY', 'Confirmation opens 3 hours before departure');

  const field = role === 'requester' ? 'passengerConfirmedAt' : 'transporterConfirmedAt';
  const updated = await TripConfirmation.findOneAndUpdate(
    { tripRequest: request._id, [field]: null },
    { $set: { [field]: new Date() } }
  );
  if (!updated) throw new AppError(409, 'ALREADY_CONFIRMED', 'You have already confirmed');

  await recordAudit({
    req,
    actor: user,
    action: 'trip.confirm',
    targetType: 'TripRequest',
    targetId: request._id,
    outcome: 'success',
  });
  return present(request, role, user);
}

// ---------------------------------------------------------------- ratings

/** Only after the trip is completed AND both parties confirmed the handover. */
export async function rateRequest(user, id, { score, comment }) {
  const { request, role } = await loadFor(user, id);

  const [trip, confirmation] = await Promise.all([
    Trip.findById(request.trip).select('status').lean(),
    TripConfirmation.findOne({ tripRequest: request._id }).lean(),
  ]);
  const confirmed = Boolean(confirmation?.passengerConfirmedAt && confirmation?.transporterConfirmedAt);
  if (trip.status !== TRIP_STATUS.COMPLETED || !confirmed) {
    throw new AppError(409, 'NOT_RATEABLE', 'You can rate once the trip is completed and confirmed by both');
  }

  try {
    const rating = await Rating.create({
      rater: user._id,
      ratee: role === 'requester' ? request.transporter : request.requester,
      trip: request.trip,
      tripRequest: request._id,
      score,
      comment,
    });
    return { id: String(rating._id), score: rating.score, comment: rating.comment, createdAt: rating.createdAt };
  } catch (error) {
    if (error?.code === 11000) throw new AppError(409, 'ALREADY_RATED', 'You have already rated this trip');
    throw error;
  }
}