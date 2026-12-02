import { ROLES } from '../config/constants.js';
import { AppError } from '../utils/AppError.js';
import { recordAudit } from '../audit/audit.service.js';

/** Use after `authenticate`. Example: requireRole(ROLES.ADMIN) */
export function requireRole(...allowedRoles) {
  return async (req, res, next) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
    }
    if (!allowedRoles.includes(req.user.role)) {
      if (allowedRoles.includes(ROLES.ADMIN)) {
        await recordAudit({
          req,
          action: 'access.denied',
          outcome: 'denied',
          details: { area: req.baseUrl },
        });
      }
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
    }
    next();
  };
}