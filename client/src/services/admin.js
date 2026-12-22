import api from './api.js';

export async function fetchAuditLogs({ page = 1, limit = 20, outcome } = {}) {
  const params = { page, limit };
  if (outcome) params.outcome = outcome;
  const { data } = await api.get('/admin/audit-logs', { params });
  return data.data;
}