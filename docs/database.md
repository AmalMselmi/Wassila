# Wassila: database documentation

MongoDB with Mongoose. 32 collections. This file describes conventions, ownership and retention. Field-level details are in `server/src/models/` and shared enums in `server/src/config/*.constants.js`.

## Conventions

- **IDs:** MongoDB ObjectIds, exposed as `id` in JSON (`_id` and `__v` are removed).
- **Money:** integer millimes (1 TND = 1000 millimes). Never floating point.
- **Dates:** stored in UTC. `createdAt` and `updatedAt` on every collection that uses timestamps.
- **Enums:** defined once in `server/src/config`, shared by models, validators and policies.
- **Regions:** the 24 Tunisian governorates, stored as slugs (labels live in the client locales).
- **Files:** only random storage keys are stored, never client filenames or client-supplied URLs.
- **Text:** user content is stored as plain text and rendered as text, never as HTML.
- **Private fields** (`select: false`): `User.phone`, `User.gender`, `User.passwordHash`, login counters, token hashes, `TrustedContact.phone`, embeddings.

## Collections

| Area | Collection | Purpose | Notable constraints |
|---|---|---|---|
| Accounts | users | Accounts, roles, profile, verification state | unique `username`, unique sparse `phone` |
| | refreshtokens | Refresh-token hashes, rotation, reuse detection | unique `tokenHash`, TTL on `expiresAt` |
| | otpcodes | SMS codes (HMAC only) | TTL on `expiresAt`, attempt limit |
| | verificationrequests | Identity verification requests | one pending request per user |
| | auditlogs | Security and admin audit trail | append-only (application level) |
| | notifications | In-app notifications | TTL 180 days |
| Marketplace | products | Listings | text index on title and description |
| | orders | Orders with product snapshot and history | unique `code` |
| | demands, demandcontributions | Group sales | one contribution per producer per demand |
| Traceability | agriculturalbatches | Producer-declared batches | unique random `code` |
| | traceabilityevents | Batch history | append-only (application level) |
| | harvests | Harvest announcements | participants embedded, max 200 |
| Mobility | trips | Published trips | capacity counters |
| | triprequests | Passenger or cargo requests | one active request per person, trip and kind |
| | tripconfirmations | Two-sided confirmation, QR token hash | one per request |
| | trustedcontacts | Emergency contacts | max 3 per user (service rule) |
| | sosalerts | Emergency alerts | TTL 180 days |
| | locationshares | Opt-in location sharing | max 12 hours, TTL cleanup after expiry |
| | tripreports, ratings | Reports and ratings | one rating per party per request |
| Community | forumposts, comments | Plain-text content, soft delete | text index on posts |
| | forumlikes | Likes | one per user per item |
| | forumreports | Content reports | one per reporter per item |
| Resources | agriculturalresources | Moderated documents | rejection requires a reason |
| AI | aiconversations, aimessages | Private conversation history | TTL 180 days |
| | aiusages | Daily counters, no content | unique per user per day |
| | agriculturalknowledgedocuments, knowledgechunks | Trusted knowledge base | vector indexes created in Phase 6 |
| | ailistingdrafts | AI-extracted listing drafts | expire after 24 hours |

## Retention

| Data | Retention |
|---|---|
| Notifications | 180 days |
| AI conversations and messages | 180 days (adjustable) |
| AI usage counters | 120 days |
| SOS alerts | 180 days (adjustable) |
| Location shares | deleted about 1 hour after expiry |
| Refresh tokens, OTP codes | deleted at expiry |
| Identity verification images | deleted when an administrator decides (Phase 5) |
| AI listing drafts | 24 hours |

## Known limitations

- The audit log and trace events are append-only at the application level. Database-level protection (a user without update or delete rights) is planned for Phase 7.
- Vector and text search indexes for the knowledge base do not exist yet (Phase 6).
- Multi-document consistency (for example stock and order, or capacity and request) will use transactions in the services (Phase 5).
- Enum values for categories were reconstructed and will be aligned with the prototype in Phase 5.