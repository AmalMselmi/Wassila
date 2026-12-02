import AuditLog from '../models/AuditLog.js';

function serializeEntry(entry) {
  return {
    id: String(entry._id),
    actor: entry.actor ? String(entry.actor) : null,
    actorRole: entry.actorRole,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId ? String(entry.targetId) : null,
    outcome: entry.outcome,
    requestId: entry.requestId,
    details: entry.details,
    createdAt: entry.createdAt,
  };
}

export async function listAuditLogs({ page, limit, action, outcome }) {
  const filter = {};
  if (action) filter.action = action;
  if (outcome) filter.outcome = outcome;

  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  return {
    items: items.map(serializeEntry),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}