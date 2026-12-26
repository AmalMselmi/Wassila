# Wassila: security overview

This document lists what is implemented, where it is tested, and what is still missing.
It does not claim the application is completely secure.

## Implemented controls (Phase 3)

| Area | Control | Tested in |
|---|---|---|
| Passwords | bcrypt, cost 12, 10-character minimum, 72-byte cap, small blocklist of weak passwords | `password.service.test.js`, `auth.test.js` |
| Access tokens | JWT, HS256 pinned, 15 minutes, issuer / audience / expiry / required claims checked, no role claim | `token.service.test.js` |
| Refresh tokens | Random opaque value, stored only as SHA-256 hash, rotated on every use, reuse detection revokes the whole session | `auth.test.js` |
| Refresh cookie | HttpOnly, SameSite=Strict, limited to `/api/v1/auth`, Secure outside development | `auth.test.js` |
| CSRF | Custom header required on cookie endpoints, origin allowlist, SameSite=Strict | `auth.test.js` |
| Brute force | Per-IP rate limits, per-account lock after 5 failures (15 min), same error and timing for unknown users | `auth.test.js`, `security.test.js` |
| Phone verification and reset | SMS code (6 digits, 10 minutes, 5 attempts, single use, HMAC-stored, bound to user and purpose) | `otp.service.test.js`, `account.test.js` |
| Input validation | Strict Zod schemas: unknown fields rejected, operators like `{"$ne": null}` rejected, no role or status through the API | `auth.test.js`, `account.test.js`, `rbac.test.js` |
| Authorization | User reloaded from the database on every request (suspension and role changes apply immediately), role gate for admin routes, ownership checks answer 404 | `rbac.test.js`, `ownership.test.js` |
| Privacy | Phone and gender hidden by default, explicit serializers, public profile exposes no private field | `account.test.js` |
| Audit | Separate append-only audit log (application level), secrets stripped, denied admin attempts recorded | `audit.service.test.js`, `rbac.test.js` |
| HTTP | Helmet headers, CORS allowlist, 100 KB body limit, no-store on auth responses, clean JSON errors, no stack traces for known errors | `security.test.js` |
| Account deletion | Password and confirmation required, blocked while orders or trips are active, personal data removed | `account.test.js` |

## Administrator capabilities

Every route under `/api/v1/admin` requires a valid login and the `admin` role (checked on the backend
from the database record). Denied attempts are audited. Admin accounts cannot be created through
the API, and cannot delete themselves through the self-service endpoint.

| Capability | Status |
|---|---|
| Read the audit log | Implemented |
| Verify, suspend, delete users; filter by role and status | Phase 5 |
| Moderate resources (approve, or reject with a reason) | Phase 5 |
| Handle forum reports and trip reports | Phase 5 |
| View SOS alerts, cancel problematic trips | Phase 5 |
| Platform statistics | Phase 5 |
| Manage the AI knowledge base | Phase 6 |

## Known limitations

- **Rate limits** use memory: they reset on restart and are per process. Behind a reverse proxy the app must be told to trust it, otherwise all users look like one IP (Phase 7).
- **Account lock** can be abused to lock someone out on purpose. The per-IP limit reduces this.
- **Usernames** are public, so a taken username is reported. Phone numbers are not revealed.
- **SMS** uses a development driver that prints codes to the server terminal. A real provider (paid) is required for production, and the app refuses to start in production with the development driver.
- **Development setup**: HTTP only, MongoDB without authentication (port bound to localhost). Production needs HTTPS, database authentication and a keyfile (Phase 7).
- **Audit log** is append-only at the application level only. Database-level protection (a user without update or delete rights) is planned for Phase 7.
- **JWT** uses a shared secret (HS256). That is appropriate for a single service, and would change if tokens had to be verified by other services.
- **Account deletion** does not yet remove identity-verification image files (no upload exists yet) and does not check accepted passenger requests.
- **No per-device session list** (log out everywhere is available).
- **The weak-password list** is short. Breached-password checks are not implemented.

## Planned (not implemented yet)

- File upload hardening: size and type checks from file content, random names, private storage, authorised downloads, scanner hook (Phase 5).
- Tests for XSS payloads in the forum, IDOR on orders, trips and documents, and malicious uploads (Phase 5).
- AI security: prompt-injection defences, quotas, private-data rules (Phase 6).
- Dependency scanning and security checks in CI, non-root production images, HTTPS (Phase 7).

## Marketplace and uploads (Phase 5)

| Area | Control | Tested in |
|---|---|---|
| Products | Strict schemas (no `seller`, `status` or unknown fields), seller taken from the login, owner-only edits answered with 404, administrators cannot trade | `products.test.js` |
| Orders | State machine with a per-actor table, price taken from the product, transactional stock reservation, simultaneous accepts cannot oversell, phone numbers shared only after acceptance | `orders.test.js`, `orderTransitions.test.js` |
| Delivery | Random single-use code stored as a hash, expiring, usable only by the authenticated buyer of that order, failures audited | `orders.test.js` |
| Image upload | Owner only, 3 MB limit, real type from file content (not name), full decode, pixel limit, re-encoding to WebP (removes metadata), random names, 5-photo limit enforced atomically, upload rate limit | `images.test.js` |
| Image serving | Strict file-name pattern (no path traversal), fixed content type, `nosniff`, immutable caching | `images.test.js` |

Limits: photos are public by their random name, stay on the server disk (a persistent volume is needed in production), and deleted products keep their files until the photo is deleted. A seller restocking at the exact moment an order is accepted could overwrite the stock count (rare).


## Group sales (Phase 5)

| Area | Control | Tested in |
|---|---|---|
| Needs | Strict schemas, buyer taken from the login, no way to set status or committed quantity, date must be in the future and within a year, administrators excluded | `demands.test.js` |
| Offers | One per producer, quantity limited to what is still missing, price limited to the buyer's maximum, producers cannot see each other's offers, decided offers are final | `demands.test.js` |
| Accepting | Transaction with a conditional update: simultaneous accepts cannot exceed the quantity needed | `demands.test.js` |
| Privacy | Phone numbers shared only between the buyer and a producer whose offer was accepted | `demands.test.js` |
| Object access | An offer id from another need is refused (404); closed or expired needs are hidden from members who took no part | `demands.test.js` |

Limits: accepting an offer does not create an order, so the parties settle directly; expiry is evaluated when a need is read (no background job), so an expired need stays "open" in the database until someone closes it.


## Traceability (Phase 5)

| Area | Control | Tested in |
|---|---|---|
| Batches | Strict schemas (no code, producer, revision or status from outside), producer-only access answered with 404, administrators excluded, no certification value exists | `batches.test.js` |
| History | Append-only (no API route, and the model refuses updates and deletes), system entries cannot be forged, every edit leaves a visible entry naming the changed fields without their values | `batches.test.js` |
| Public page | Only declared data, no internal ids or private data, hidden when the producer is suspended or deleted, rate-limited lookups, notice that a QR code does not prove quality | `batches.test.js`, `traceability.test.jsx` |

Limits: the page shows what the producer declared and the platform does not verify it; the history is append-only at the application level (database-level protection is planned for Phase 7); batch photos are not supported yet.


## Harvests (Phase 5)

| Area | Control | Tested in |
|---|---|---|
| Announcements | Strict schemas (no organizer, participants, status or start time from outside), start must be a real future date within a year, administrators excluded | `harvests.test.js` |
| Joining | One conditional update decides "open, in the future, not the organizer, not already joined, a place left": two people cannot take the last place | `harvests.test.js` |
| Organizer actions | Edit, cancel and complete answer 404 to anyone else; helpers cannot be reduced below the number of participants | `harvests.test.js` |
| Privacy | Only the organizer sees participant names; no phone numbers are shared by this module | `harvests.test.js` |

Limits: coordination between organizer and helpers happens outside the platform until notifications exist (Part 5.11); a harvest whose date has passed stays "open" in the database until the organizer completes or cancels it.


## Mobility (Phase 5)

| Area | Control | Tested in |
|---|---|---|
| Trips | Strict schemas (no capacity left, status or transporter from outside), capacity and time fixed after publication, women-only only for transporters who declared being women | `trips.test.js` |
| Requests | Transactional acceptance with conditional capacity decrement: simultaneous accepts cannot oversell; capacity restored on cancellation; women-only seats limited to women | `trips.test.js` |
| Privacy | Phone numbers and the vehicle plate shared only after acceptance and only between the two parties; never in lists | `trips.test.js` |
| Confirmation | Two separate confirmations by the authenticated passenger and transporter of that exact request, opened 3 hours before departure; the QR link alone proves nothing (strangers get 404) | `trips.test.js` |
| Location sharing | Opt-in per trip, 1 to 12 hours, latest point only, random link token stored as a hash, one active share per trip, revocable, expires automatically, never public | `safety.test.js` |
| SOS | Delivery reported as it really was (sent, failed, not configured), location only when sent with the alert, contact numbers never returned, audited | `safety.test.js` |
| Reports and ratings | Participants only, reported person must be a participant, ratings only after a completed and confirmed trip, once each | `safety.test.js`, `trips.test.js` |

Limits: no SMS provider is connected, so trusted contacts receive SMS only once one is configured (until then the user shares the location link themselves); SOS does not guarantee any response and depends on the phone's network and permissions; the QR link is an identifier, so anyone with the link can see the request page's login prompt but nothing else; administrators handle SOS alerts, reports and trip cancellations in Part 5.12.


## Mobility screens (Phase 5)

The interface only shows actions the API allows (the server enforces every rule). The SOS screen states that it does not alert emergency services and guarantees no response, and reports exactly what was sent, failed, or not sent because SMS is not configured. A position is attached only when the user ticks the box for that alert, and live location sharing only updates while the page stays open and the browser permission is granted. The public location page shows the last position only, refreshes automatically, and stops working when the share is revoked or expires.


## Community forum (Phase 5)

| Area | Control | Tested in |
|---|---|---|
| Content | Plain text only: stored and returned unchanged, displayed as text (React escapes it), strict schemas, no author, status or counter from outside, length limits | `community.test.js`, `community.test.jsx` |
| Ownership | Only the author edits or deletes (404 for others, administrators moderate through the admin module); deletion is soft | `community.test.js` |
| Counters | Likes are unique per person (database index), likes and comment counts change in the same transaction as the action | `community.test.js` |
| Reports | One per reporter and item, never your own content, only published content, spam rate limit | `community.test.js` |

Limits: no post photos yet; administrators hide or restore content through the admin module (Part 5.12), not yet through screens; comment editing exists in the API but not in the screens.


## Documents and identity verification (Phase 5)

| Area | Control | Tested in |
|---|---|---|
| Document upload | Real type from content (PDF, or Word without macros), 10 MB limit, random names in private storage with no public route, display name sanitised, scanning extension point (files are recorded as "not scanned", never claimed clean) | `resources.test.js` |
| Document download | Authorised download only: approved resources for any signed-in user, others only for the author and administrators; sent as an attachment with a fixed content type and `nosniff` | `resources.test.js` |
| Moderation | Administrators approve or reject, a reason is mandatory, decisions are final, audited, and the author is notified | `resources.test.js` |
| Identity images | Real image type, pixel limit, re-encoded without metadata, AES-256-GCM encryption at rest (key from the environment, unique IV per file), viewable only by administrators one at a time with every view audited, deleted on decision, never returned to the user | `verification.test.js` |

Limits: no malware scanner is connected; the Word-document check is a structural check of the package, not a full parse; losing `FILE_ENCRYPTION_KEY` makes pending identity images unreadable (they must be resubmitted); there is no key rotation yet; cooperative sponsorship and manual verification from the prototype are not implemented (administrators decide on submitted images only); administrator screens for the queues arrive in Part 5.12.


## Notifications (Phase 5)

| Area | Control | Tested in |
|---|---|---|
| Privacy | A user lists and marks only their own notifications (404 for another user's id), "read all" never touches other people's | `notifications.test.js` |
| Content | Only a type and a few short non-sensitive values are stored (sensitive keys are dropped), never phone numbers; the interface builds the message in the reader's language | `notifications.test.js` |
| Reliability | Creating a notification never fails the action that caused it; the person who acts is not notified of their own action; failed actions notify nobody | `notifications.test.js` |

Limits: the bell polls once a minute (no live push); no SMS or email is sent for notifications; administrators get their own inbox but no notifications yet (admin dashboard, Part 5.12); notifications are deleted automatically after 180 days.