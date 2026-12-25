import api from './api.js';
import { withoutEmpty } from '../utils/format.js';

const payload = (response) => response.data.data;

// ---- trips
export async function fetchTrips(params) {
  return payload(await api.get('/trips', { params: withoutEmpty(params) }));
}
export async function fetchTrip(id) {
  return payload(await api.get(`/trips/${id}`)).trip;
}
export async function createTrip(body) {
  return payload(await api.post('/trips', body)).trip;
}
export async function tripAction(id, action, body) {
  return payload(await api.post(`/trips/${id}/${action}`, body)).trip;
}
export async function createTripRequest(tripId, body) {
  return payload(await api.post(`/trips/${tripId}/requests`, body)).request;
}

// ---- requests
export async function fetchTripRequests(params) {
  return payload(await api.get('/trip-requests', { params: withoutEmpty(params) }));
}
export async function fetchTripRequest(id) {
  return payload(await api.get(`/trip-requests/${id}`)).request;
}
export async function requestAction(id, action, body) {
  return payload(await api.post(`/trip-requests/${id}/${action}`, body)).request;
}
export async function rateRequest(id, body) {
  return payload(await api.post(`/trip-requests/${id}/rating`, body)).rating;
}

// ---- safety
export async function fetchContacts() {
  return payload(await api.get('/safety/contacts')).contacts;
}
export async function addContact(body) {
  return payload(await api.post('/safety/contacts', body)).contact;
}
export async function removeContact(id) {
  await api.delete(`/safety/contacts/${id}`);
}
export async function createShare(body) {
  return payload(await api.post('/safety/location-shares', body)); // { share, viewerToken }
}
export async function fetchShares() {
  return payload(await api.get('/safety/location-shares')).shares;
}
export async function updateShareLocation(id, body) {
  await api.put(`/safety/location-shares/${id}/location`, body);
}
export async function revokeShare(id) {
  await api.delete(`/safety/location-shares/${id}`);
}
/** Public: opened by a trusted contact with the link they were given. */
export async function viewShare(token) {
  return payload(await api.get(`/safety/view/${token}`)).share;
}
export async function sendSos(body) {
  return payload(await api.post('/safety/sos', body)).alert;
}
export async function fetchSos() {
  return payload(await api.get('/safety/sos')).alerts;
}
export async function cancelSos(id) {
  return payload(await api.post(`/safety/sos/${id}/cancel`)).alert;
}
export async function sendReport(body) {
  return payload(await api.post('/safety/reports', body)).report;
}