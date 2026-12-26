import { DemandContribution, TripRequest } from '../models/index.js';
import { notify } from './notification.service.js';

const idOf = (value) => (value ? String(value) : undefined);

// ---- orders (an order as returned by the order service: it knows the other party)
export async function notifyOrder(actor, order, type) {
  const receiver = order?.counterpart?.id;
  if (!receiver || receiver === String(actor._id)) return;
  await notify(receiver, type, {
    data: { code: order.code, status: order.status },
    link: `/orders/${order.id}`,
  });
}

// ---- trip requests (a request as returned by the request service)
export async function notifyRequest(actor, request, type) {
  const receiver = request?.counterpart?.id;
  if (!receiver || receiver === String(actor._id)) return;
  await notify(receiver, type, { link: `/trip-requests/${request.id}` });
}

/** When a trip is cancelled, every request cancelled with it is announced to its requester. */
export async function notifyTripCancelled(actor, tripId) {
  const cancelled = await TripRequest.find({ trip: tripId, status: 'cancelled', cancelledBy: actor._id })
    .select('requester')
    .lean();
  await Promise.all(
    cancelled.map((request) => notify(request.requester, 'trip_cancelled', { link: `/trip-requests/${request._id}` }))
  );
}

// ---- group sales (a demand as returned by the demand service)
export async function notifyOffer(actor, demand) {
  const receiver = demand?.buyer?.id;
  if (!receiver || receiver === String(actor._id)) return;
  await notify(receiver, 'demand_contribution', {
    data: { title: demand.title, event: 'offer' },
    link: `/group-sales/${demand.id}`,
  });
}

export async function notifyOfferDecision(demand, contributionId, event) {
  const contribution = await DemandContribution.findById(contributionId).select('producer').lean();
  if (!contribution) return;
  await notify(idOf(contribution.producer), 'demand_contribution', {
    data: { title: demand.title, event },
    link: `/group-sales/${demand.id}`,
  });
}

// ---- harvests (a harvest as returned by the harvest service)
export async function notifyHarvestJoined(actor, harvest) {
  const receiver = harvest?.organizer?.id;
  if (!receiver || receiver === String(actor._id)) return;
  await notify(receiver, 'harvest_joined', { data: { title: harvest.title }, link: `/harvests/${harvest.id}` });
}