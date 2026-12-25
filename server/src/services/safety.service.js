import crypto from 'node:crypto';
import {
  Trip,
  TripRequest,
  TrustedContact,
  LocationShare,
  SOSAlert,
  TripReport,
  User,
} from '../models/index.js';
import {
  MAX_TRUSTED_CONTACTS,
  SOS_DELIVERY_STATUS,
  SOS_STATUS,
  TRIP_STATUS,
} from '../config/mobility.constants.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { same } from '../utils/people.js';
import { hashToken } from './token.service.js';
import { sendSms } from './sms/index.js';
import { recordAudit } from '../audit/audit.service.js';

const HOUR_MS = 60 * 60 * 1000;
const MAX_REPORTS_PER_TRIP = 5;
const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);

// ---------------------------------------------------------------- participation

/** A trip the user takes part in: as its transporter, or as the requester of an (accepted) request. */
async function participantTrip(user, tripId, { acceptedOnly = false } = {}) {
  const trip = await Trip.findById(tripId).select('transporter status origin destination departureAt').lean();
  if (!trip) return null;
  if (same(trip.transporter, user._id)) return trip;
  const request = await TripRequest.exists({
    trip: trip._id,
    requester: user._id,
    ...(acceptedOnly && { status: 'accepted' }),
  });
  return request ? trip : null;
}

// ---------------------------------------------------------------- trusted contacts

const serializeContact = (contact) => ({
  id: String(contact._id),
  name: contact.name,
  phone: contact.phone,
  relationship: contact.relationship,
});

export async function listContacts(user) {
  const contacts = await TrustedContact.find({ owner: user._id }).select('+phone').sort({ createdAt: 1 }).lean();
  return contacts.map(serializeContact);
}

export async function addContact(user, input) {
  if ((await TrustedContact.countDocuments({ owner: user._id })) >= MAX_TRUSTED_CONTACTS) {
    throw new AppError(409, 'TOO_MANY_CONTACTS', `You can have at most ${MAX_TRUSTED_CONTACTS} trusted contacts`);
  }
  try {
    const contact = await TrustedContact.create({ ...input, owner: user._id });
    return serializeContact({ ...contact.toObject(), phone: input.phone });
  } catch (error) {
    if (error?.code === 11000) throw new AppError(409, 'CONTACT_EXISTS', 'This phone number is already a contact');
    throw error;
  }
}

export async function removeContact(user, id) {
  const result = await TrustedContact.deleteOne({ _id: id, owner: user._id });
  if (result.deletedCount === 0) throw notFound('Contact');
}

// ---------------------------------------------------------------- location sharing

const serializeShare = (share) => ({
  id: String(share._id),
  tripId: String(share.trip),
  startedAt: share.startedAt,
  expiresAt: share.expiresAt,
  hasLocation: Boolean(share.lastLocation?.lat !== undefined),
  contacts: share.sharedWith?.length ?? 0,
});

const activeShareFilter = (extra = {}) => ({ revokedAt: null, expiresAt: { $gt: new Date() }, ...extra });

/** Opt-in, for one trip, 1 to 12 hours. The link token is returned once and stored only as a hash. */
export async function createShare(user, { tripId, contactIds, hours }, { req }) {
  const trip = await participantTrip(user, tripId, { acceptedOnly: true });
  if (!trip || ![TRIP_STATUS.SCHEDULED, TRIP_STATUS.IN_PROGRESS].includes(trip.status)) {
    throw notFound('Trip');
  }
  const owned = await TrustedContact.countDocuments({ _id: { $in: contactIds }, owner: user._id });
  if (owned !== contactIds.length) throw new AppError(400, 'INVALID_CONTACTS', 'Choose your own trusted contacts');

  // A new share replaces the previous one: the old link stops working.
  await LocationShare.updateMany(activeShareFilter({ user: user._id, trip: trip._id }), { $set: { revokedAt: new Date() } });

  const token = crypto.randomBytes(32).toString('base64url');
  const share = await LocationShare.create({
    user: user._id,
    trip: trip._id,
    sharedWith: contactIds,
    viewerTokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + hours * HOUR_MS),
  });
  await recordAudit({ req, actor: user, action: 'location.share', targetType: 'Trip', targetId: trip._id, outcome: 'success' });
  return { share: serializeShare(share), viewerToken: token };
}

export async function listShares(user) {
  const shares = await LocationShare.find(activeShareFilter({ user: user._id })).sort({ createdAt: -1 }).lean();
  return shares.map(serializeShare);
}

/** Only the latest point is kept, and only while the share is active. */
export async function updateLocation(user, id, { lat, lng, accuracyM }) {
  const updated = await LocationShare.findOneAndUpdate(
    activeShareFilter({ _id: id, user: user._id }),
    { $set: { lastLocation: { lat, lng, accuracyM, recordedAt: new Date() } } }
  );
  if (!updated) throw notFound('Location share');
}

export async function revokeShare(user, id) {
  const updated = await LocationShare.findOneAndUpdate(activeShareFilter({ _id: id, user: user._id }), {
    $set: { revokedAt: new Date() },
  });
  if (!updated) throw notFound('Location share');
}

/** What a trusted contact sees through the link. Nothing else about the user is shown. */
export async function viewShare(token) {
  const share = await LocationShare.findOne(activeShareFilter({ viewerTokenHash: hashToken(token) })).lean();
  if (!share) throw notFound('Link');

  const [sharedBy, trip] = await Promise.all([
    User.findOne({ _id: share.user, accountStatus: 'active' }).select('username displayName').lean(),
    Trip.findById(share.trip).select('origin destination departureAt').lean(),
  ]);
  if (!sharedBy) throw notFound('Link');

  return {
    sharedBy: sharedBy.displayName ?? sharedBy.username,
    trip: trip && {
      origin: trip.origin?.governorate,
      destination: trip.destination?.governorate,
      departureAt: trip.departureAt,
    },
    expiresAt: share.expiresAt,
    location: share.lastLocation?.lat !== undefined ? share.lastLocation : null,
  };
}

// ---------------------------------------------------------------- SOS

const SOS_TEXT = {
  fr: ({ name, link }) =>
    `Wassila : ${name} a déclenché une alerte SOS.${link ? ` Dernière position : ${link}` : ''} Essayez de la ou le joindre et contactez les services d’urgence si nécessaire.`,
  ar: ({ name, link }) =>
    `وسيلة: ${name} أطلق تنبيه استغاثة.${link ? ` آخر موقع: ${link}` : ''} حاول الاتصال به واتصل بخدمات الطوارئ عند الحاجة.`,
};

const mapLink = ({ lat, lng }) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;

async function notifyContact(contact, text) {
  try {
    const result = await sendSms({ to: contact.phone, text });
    return SOS_DELIVERY_STATUS.includes(result?.status) ? result.status : 'sent';
  } catch (error) {
    logger.warn({ err: error }, 'SOS SMS could not be sent');
    return 'failed';
  }
}

function serializeSos(alert) {
  const count = (status) => alert.deliveries.filter((entry) => entry.status === status).length;
  return {
    id: String(alert._id),
    status: alert.status,
    createdAt: alert.createdAt,
    tripId: alert.trip ? String(alert.trip) : undefined,
    locationShared: Boolean(alert.lastKnownLocation?.lat !== undefined),
    // Delivery is reported as it really was. Nothing promises that anyone will respond.
    contacts: {
      total: alert.deliveries.length,
      sent: count('sent'),
      queued: count('queued'),
      failed: count('failed'),
      notConfigured: count('not_configured'),
    },
  };
}

export async function triggerSos(user, { tripId, message, location }, { req }) {
  let trip = null;
  if (tripId) {
    trip = await participantTrip(user, tripId, { acceptedOnly: true });
    if (!trip) throw notFound('Trip');
  }

  const contacts = await TrustedContact.find({ owner: user._id }).select('+phone').lean();
  const text = (SOS_TEXT[user.language] ?? SOS_TEXT.fr)({
    name: user.displayName ?? user.username,
    link: location ? mapLink(location) : null,
  });
  const statuses = await Promise.all(contacts.map((contact) => notifyContact(contact, text)));

  const alert = await SOSAlert.create({
    user: user._id,
    trip: trip?._id,
    message,
    lastKnownLocation: location ? { ...location, recordedAt: new Date() } : undefined,
    deliveries: contacts.map((contact, index) => ({ contact: contact._id, status: statuses[index] })),
  });
  await recordAudit({ req, actor: user, action: 'sos.trigger', targetType: 'SOSAlert', targetId: alert._id, outcome: 'success' });
  return serializeSos(alert);
}

export async function listMySos(user) {
  const alerts = await SOSAlert.find({ user: user._id }).sort({ createdAt: -1 }).limit(20).lean();
  return alerts.map(serializeSos);
}

export async function cancelSos(user, id) {
  const updated = await SOSAlert.findOneAndUpdate(
    { _id: id, user: user._id, status: SOS_STATUS.ACTIVE },
    { $set: { status: SOS_STATUS.CANCELLED } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    const exists = await SOSAlert.exists({ _id: id, user: user._id });
    throw exists ? new AppError(409, 'INVALID_STATE', 'This alert is no longer active') : notFound('Alert');
  }
  return serializeSos(updated);
}

// ---------------------------------------------------------------- reports

export async function createReport(user, { tripId, reportedUserId, category, description }, { req }) {
  const trip = await participantTrip(user, tripId);
  if (!trip) throw notFound('Trip');

  if (reportedUserId) {
    const takesPart =
      same(trip.transporter, reportedUserId) || (await TripRequest.exists({ trip: trip._id, requester: reportedUserId }));
    if (!takesPart || same(reportedUserId, user._id)) {
      throw new AppError(400, 'INVALID_REPORTED_USER', 'The reported person must be another participant of the trip');
    }
  }
  if ((await TripReport.countDocuments({ reporter: user._id, trip: trip._id })) >= MAX_REPORTS_PER_TRIP) {
    throw new AppError(409, 'TOO_MANY_REPORTS', 'You have already sent several reports for this trip');
  }

  const report = await TripReport.create({
    reporter: user._id,
    trip: trip._id,
    reportedUser: reportedUserId,
    category,
    description,
  });
  await recordAudit({ req, actor: user, action: 'trip.report', targetType: 'TripReport', targetId: report._id, outcome: 'success' });
  return { id: String(report._id), status: report.status, createdAt: report.createdAt };
}