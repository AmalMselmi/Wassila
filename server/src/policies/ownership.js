import { AppError } from '../utils/AppError.js';
import { ROLES } from '../config/constants.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'Resource not found');

/** True if `ownerId` (an id or a populated document) is the same as the user's id. */
export function isOwner(user, ownerId) {
  if (!user || !ownerId) return false;
  return String(user._id) === String(ownerId._id ?? ownerId);
}

/** Use after loading a resource: only its owner may continue. */
export function assertOwner(user, ownerId) {
  if (!isOwner(user, ownerId)) throw notFound();
}

/** The owner or an administrator may continue. */
export function assertOwnerOrAdmin(user, ownerId) {
  if (!isOwner(user, ownerId) && user?.role !== ROLES.ADMIN) throw notFound();
}