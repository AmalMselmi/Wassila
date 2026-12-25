import { Harvest } from '../models/index.js';
import { HARVEST_STATUS } from '../config/market.constants.js';
import { AppError } from '../utils/AppError.js';

const USER_FIELDS = 'username displayName governorate';

const notFound = () => new AppError(404, 'NOT_FOUND', 'Harvest not found');
const closed = () => new AppError(409, 'HARVEST_CLOSED', 'This harvest is no longer open');
const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b);
const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });

const publicUser = (user) =>
  user?.username
    ? { id: String(user._id), username: user.username, displayName: user.displayName, governorate: user.governorate }
    : undefined;

// ---------------------------------------------------------------- serialisation

/** Participants appear only for the organizer. Everyone else sees counts. */
function serialize(doc, viewer, { withParticipants = false } = {}) {
  const list = doc.participants ?? [];
  const result = {
    id: String(doc._id),
    title: doc.title,
    description: doc.description,
    crop: doc.crop,
    startsAt: doc.startsAt,
    governorate: doc.governorate,
    locality: doc.locality,
    expectedQuantity: doc.expectedQuantity?.amount ? doc.expectedQuantity : undefined,
    helpersNeeded: doc.helpersNeeded,
    transportNeeded: doc.transportNeeded,
    status: doc.status,
    isPast: doc.startsAt <= new Date(),
    participantCount: list.length,
    spotsLeft: Math.max(doc.helpersNeeded - list.length, 0),
    isMine: same(doc.organizer, viewer._id),
    joined: list.some((entry) => same(entry.user, viewer._id)),
    organizer: publicUser(doc.organizer),
    createdAt: doc.createdAt,
  };
  if (withParticipants && result.isMine) {
    result.participants = list
      .filter((entry) => entry.user?.username)
      .map((entry) => ({ ...publicUser(entry.user), joinedAt: entry.joinedAt }));
  }
  return result;
}

// ---------------------------------------------------------------- reading

export async function listHarvests(user, { scope, page, limit, governorate, transport }) {
  const scopes = {
    open: { status: HARVEST_STATUS.OPEN, startsAt: { $gt: new Date() }, organizer: { $ne: user._id } },
    mine: { organizer: user._id },
    joined: { 'participants.user': user._id },
  };
  const filter = { ...scopes[scope] }; // `scope` is validated: only the three keys above
  if (governorate) filter.governorate = governorate;
  if (transport) filter.transportNeeded = true;

  const sort = scope === 'open' ? { startsAt: 1, _id: 1 } : { startsAt: -1, _id: -1 };
  const [items, total] = await Promise.all([
    Harvest.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).populate('organizer', USER_FIELDS).lean(),
    Harvest.countDocuments(filter),
  ]);
  return { items: items.map((harvest) => serialize(harvest, user)), pagination: paginate(page, limit, total) };
}

export async function getHarvest(user, id) {
  const harvest = await Harvest.findById(id)
    .populate('organizer', USER_FIELDS)
    .populate('participants.user', USER_FIELDS)
    .lean();
  if (!harvest) throw notFound();
  return serialize(harvest, user, { withParticipants: true });
}

// ---------------------------------------------------------------- the organizer

export async function createHarvest(user, input) {
  const harvest = await Harvest.create({
    ...input,
    organizer: user._id, // from the login, never from the request
    governorate: input.governorate ?? user.governorate,
    helpersNeeded: input.helpersNeeded ?? 0,
    transportNeeded: input.transportNeeded ?? false,
    status: HARVEST_STATUS.OPEN,
  });
  return getHarvest(user, harvest._id);
}

export async function updateHarvest(user, id, updates) {
  const harvest = await Harvest.findOne({ _id: id, organizer: user._id });
  if (!harvest) throw notFound();
  if (harvest.status !== HARVEST_STATUS.OPEN) throw closed();
  if (updates.helpersNeeded !== undefined && updates.helpersNeeded < harvest.participants.length) {
    throw new AppError(409, 'HELPERS_BELOW_PARTICIPANTS', 'You cannot need fewer helpers than already joined');
  }

  harvest.set(updates);
  await harvest.save();
  return getHarvest(user, id);
}

async function explainOwnFailure(user, id) {
  return (await Harvest.exists({ _id: id, organizer: user._id })) ? closed() : notFound();
}

export async function cancelHarvest(user, id) {
  const updated = await Harvest.findOneAndUpdate(
    { _id: id, organizer: user._id, status: HARVEST_STATUS.OPEN },
    { $set: { status: HARVEST_STATUS.CANCELLED } }
  );
  if (!updated) throw await explainOwnFailure(user, id);
  return getHarvest(user, id);
}

export async function completeHarvest(user, id) {
  const updated = await Harvest.findOneAndUpdate(
    { _id: id, organizer: user._id, status: HARVEST_STATUS.OPEN, startsAt: { $lte: new Date() } },
    { $set: { status: HARVEST_STATUS.COMPLETED } }
  );
  if (!updated) {
    const own = await Harvest.findOne({ _id: id, organizer: user._id }).select('status').lean();
    if (!own) throw notFound();
    throw own.status === HARVEST_STATUS.OPEN
      ? new AppError(409, 'HARVEST_NOT_STARTED', 'A harvest can be completed once it has started')
      : closed();
  }
  return getHarvest(user, id);
}

// ---------------------------------------------------------------- the helpers

/** Chooses the most helpful error after a conditional update did not match. */
async function explainJoinOrLeave(user, id, { joining }) {
  const harvest = await Harvest.findById(id).select('organizer status startsAt participants').lean();
  if (!harvest) return notFound();
  if (joining && same(harvest.organizer, user._id)) {
    return new AppError(400, 'OWN_HARVEST', 'You cannot join your own harvest');
  }
  if (harvest.status !== HARVEST_STATUS.OPEN || harvest.startsAt <= new Date()) return closed();

  const joined = harvest.participants.some((entry) => same(entry.user, user._id));
  if (!joining) return new AppError(409, 'NOT_JOINED', 'You have not joined this harvest');
  return joined
    ? new AppError(409, 'ALREADY_JOINED', 'You have already joined this harvest')
    : new AppError(409, 'HARVEST_FULL', 'There is no place left');
}

/** One conditional update decides everything, so two people cannot take the last place together. */
export async function joinHarvest(user, id) {
  const now = new Date();
  const updated = await Harvest.findOneAndUpdate(
    {
      _id: id,
      status: HARVEST_STATUS.OPEN,
      startsAt: { $gt: now },
      organizer: { $ne: user._id },
      'participants.user': { $ne: user._id },
      $expr: { $lt: [{ $size: '$participants' }, '$helpersNeeded'] },
    },
    { $push: { participants: { user: user._id, joinedAt: now } } }
  );
  if (!updated) throw await explainJoinOrLeave(user, id, { joining: true });
  return getHarvest(user, id);
}

export async function leaveHarvest(user, id) {
  const updated = await Harvest.findOneAndUpdate(
    { _id: id, status: HARVEST_STATUS.OPEN, 'participants.user': user._id },
    { $pull: { participants: { user: user._id } } }
  );
  if (!updated) throw await explainJoinOrLeave(user, id, { joining: false });
  return getHarvest(user, id);
}