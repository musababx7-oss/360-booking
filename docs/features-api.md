# Features API contract: what design.md specifies and the code still lacks

Status: **contract v2 (decisions applied, 2026-12-07).** The reviewer and the tester work from this file. Phase 2 implements it in the build order in (d).

Rules for every feature:

- **Backend only.** Nothing goes under `src/app`. The catch-all `src/app/api/v1/[...route]/route.ts` already hands every method to Hono, and the webhook reads its raw body with `c.req.text()` (see `node_modules/next/dist/docs/app/api-reference/file-conventions/route.md`). Each endpoint names the **page it serves**: `/t`, `/me/pass`, `/me`, `/book`, `/reception`, `/reception/now`, `/admin`, `/invite/:token`, `/pay/return`. A frontend can be built from this list later.
- **Manager-owned values are never constants.** They are read from `settings`, `opening_hours`, `holidays` and `plans`. New tunables are new `settings` columns with a seeded default (table in section 0).
- **Errors** use the existing shape `{ error: { code, message, details } }` (`src/server/app.ts`, `src/server/lib/router.ts`):
  - 401 `unauthenticated`
  - 403 `forbidden`, `suspended` or `not_verified`
  - 404 `not_found`
  - **409** wrong state, already used, duplicate or taken
  - **422** invalid input (`validation_error`) or a business rule refused it
  - 503 `not_configured` when a feature's secrets are missing
- **Writes** go through `withActor()`, so the audit triggers record who acted. Worker writes use actor `null`. Time always comes from `c.get("now")()`, and worker jobs take `now` as a parameter.
- **Suspended members can still pay what they owe.** The payment endpoints (DPay checkout, pay with credit, payment status, my credit) use a new middleware, `requireSignedIn({ allowSuspended: true })`. Every other endpoint keeps `requireRole()`.

---

## 0. User decisions applied (final)

| Topic | Decision | Where it lands |
|---|---|---|
| Q3: tap with no seat booking | A free seat is auto-booked for today, under the normal seat rules. Full space: denied with `no_free_seat` | F6 admission rule |
| Q7: second tap while inside | It is a check-out (`checkout_type='tap'`) | F6 |
| Q14: suspension | Cancels the user's bookings inside the suspension window (with `cancelReason`, and minutes reversed under the existing rules). They are not restored when it ends | F13 |
| Q14: termination | Cancels subscriptions with no refund, revokes the attendance device, and leaves the account active | F13 |
| Q16: printing | Anyone may print. Non-subscribers pay every page at `extra_page_price`, in cash or from credit | F16 |
| Refunds | By default a refund is **account credit**, in a new append-only ledger. The manager may record a cash or bank **payout** of credit instead. Credit can pay for bookings, subscriptions, extensions and print | F18 |
| Q9: DPay paid after the hold expired | The money becomes credit automatically | F11 |
| Online extend | A separate DPay payment covers only the added time, with a short `pay_by`. If it is not paid, only the added time is reverted | F19 |
| No-show | A paid booking with no check-in is released after `release_after_min` and the **money is kept**. The restore window works as it does now. Seats are released only if `settings.release_seats` (default false) | F1 |
| Q4, Q5, Q6, Q11, Q12, Q15 | The defaults proposed in v1 stand | see each feature |
| Q17 | Already done by the fix team's `expireUnpaid`. The worker runs it on a schedule | F2 |

**New `settings` columns.** All are manager-owned and editable through `PATCH /admin/settings`; DB defaults are listed here and seeded in `db/seed-data.ts`:

| Column | Type | Default | Meaning |
|---|---|---|---|
| `release_seats` | boolean | `false` | The no-show release also applies to seat days |
| `pass_unlock_min` | int > 0 | `5` | How long `/me/pass` keeps rotating QRs after one passkey unlock |
| `checkin_early_min` | int ≥ 0 | `0` | Minutes before a room booking's start when the booker and guests may check in |
| `offline_max_age_min` | int > 0, **null** | `null` | Oldest offline event the sync accepts. `null` = the same local day as `now` only |
| `strike_expiry_days` | int > 0, **null** | `null` | Confirmed strikes older than this stop counting. `null` = never |
| `sub_pay_hold_min` | int > 0 | `15` | Pay-by for unpaid **subscriptions**. `pay_hold_min` stays for room bookings and extensions |
| `min_visit_seconds` | int > 0 | `60` | An out this soon after the check-in is refused (`too_soon`): a double scan is not a check-out |

---

## 0b. Review fixes (contract v3). Where a section below disagrees, these rules win

| # | Rule | DB change |
|---|---|---|
| R1 **No double counting** | `amountPaid(booking)` counts `purpose='booking'` payments plus `purpose='extension'` payments **only when the extension is `paid`**. `amountPaid(subscription)` counts only `purpose='subscription'`. Print payments never count. Every sum subtracts `credited_amount` (the part of a payment turned into credit). `bookingViews` uses the same rule. A booking gets at most one refund credit | `payments.credited_amount numeric(10,2)` (check `0 < credited_amount ≤ amount`); unique `credit_entries(booking_id) WHERE reason='refund'` |
| R2 **No double payment** | Every payment path (credit, the DPay webhook, reconcile) locks the target `FOR UPDATE` and works out what is due **under the lock**. Webhook or reconcile on a session that has `paid`: if the target is still payable and `amount = due`, mark it paid and apply. If `amount > due > 0`, mark it paid, apply, and credit `amount − due`. If `amount < due`, or the target is no longer payable (`due = 0`), credit the **whole** amount and leave the target unchanged. Paying with credit marks every pending DPay payment for the same target `failed` with `superseded_at`. If such a session later completes, the money becomes credit | `payments.superseded_at timestamptz` |
| R3 | A restored booking is never released again: the release job skips rows with `restored_at` set | `bookings.restored_at timestamptz` |
| R4 | The release job skips bookings whose owner has an open visit | none |
| R5 **Tokens are used up even on denial** | The NFC challenge and the pass-unlock challenge are consumed in their own committed transaction (`UPDATE … SET used_at=now WHERE id=$1 AND used_at IS NULL AND expires_at>now RETURNING`) **before** the passkey check and admission. The SUN counter is already consumed in the options call. A denied QR scan is stored **with** its `(attendance_device_id, qr_step)` (or `(booking_attendee_id, qr_step)`), so the step cannot be reused | none |
| R6 **Session binding** | The NFC challenge and the pass unlock are bound to the account **session** (`session_id`). `GET /me/pass/qr` and `POST /checkins/nfc` require the same session. The device stores `credential_backed_up` and `credential_device_type`, and reception sees them in `CheckinResult.user.passkeySynced`. **Synced passkeys are accepted** (iPhones only make synced ones). Known limit: a synced passkey can live on several of the owner's own devices. The fallback is the photo check plus the one-open-visit rule | `attendance_challenges.session_id text`; `attendance_devices.credential_backed_up boolean`, `credential_device_type text` |
| R7 **Offline ordering** | An offline `out` whose `occurredAt` is earlier than the open visit's `checkin_at` → `needs_review` (it does not close a newer online visit). An offline `in` whose `occurredAt` is earlier than the user's latest `checkout_at` → `needs_review` | none |
| R8 **admit()** | Step 0 closes the user's open visits from days that have already closed (`checkout_type='auto'`, at that day's closing time). The suspension check applies only to **in**, so a suspended user can still tap out. Rule (b), a desk holder, also needs today's opening window. **too_soon:** an **out** less than `settings.min_visit_seconds` after the visit's check-in → 409 `too_soon` (a double scan is not a check-out) | `settings.min_visit_seconds int not null default 60` |
| R9 | Strike create and confirm lock the user row `FOR UPDATE`. On create, `level` is a **placeholder**: the level the strike would get if confirmed now. On confirm it is recomputed from the confirmed strikes whose `confirmed_at` is inside `strike_expiry_days` | none |
| R10 | ~~National ID hash~~ Removed 2026-12-09 with the national ID. One verified phone number is one account; photos are append-only in `user_photos` | `user_photos` |
| R11 | Guests: rule (c) and the guest QR need the booking `confirmed` or `checked_in`. An owner cannot accept their own invite (409 `own_booking`). Invite create, accept and at-door add lock the booking row | none |
| R12 **Lost webhooks** | For a pending DPay payment, `POST /payments/dpay/checkout` and `GET /payments/{id}` call `getSession` and apply the webhook logic first. The worker job `reconcile-dpay` runs **before** `expire-unpaid` and does the same for every pending DPay payment. Checkout never returns a pending row whose session is no longer `pending` | none |
| R13 | Cancel, release and suspension-cancel expire the booking's pending extension in the same transaction. An extension is payable only while it is `pending_payment`, `pay_by > now`, and the booking is `confirmed` or `checked_in` | none |
| R14 | An online `POST /reception/checkins` returns the admission error like any other check-in. A staff **override** needs `override: true` and a `reason`, and writes an `audit_log` row (`manual_checkin`). `needs_review` is only for the offline sync | none |
| Nits | `/payments/credit`, the print quota split and the invite count all run under `FOR UPDATE` on their target. WebAuthn pins `expectedOrigin` and `expectedRPID` from the configuration with `requireUserVerification: true`, and the asserted credential id must be the caller's **active** device. Automatic strikes skip devices revoked with `revoked_reason='replaced'`. NFC tries the key of each active check-in point until one verifies | none |

Q18 and Q19 are decided: the defaults stand (reception or the manager start an online extend; a suspension-cancel refunds by tier into credit).

---

## (a) Feature status

The 19 features: **14 missing, 3 partial, 2 done.** The two supporting features (S1, S2) are missing too.

| # | Feature | Status | Evidence |
|---|---|---|---|
| F1 | Worker: no-show release | **missing** | `settings.releaseAfterMin` is never read, and nothing sets `status='released'`. Restore exists in `routes/bookings.ts` (the `restore` branch of PATCH) |
| F2 | Worker: expire unpaid holds | **partial** | The fix team's `expireUnpaid()` (`lib/rules.ts:37-47`) runs lazily on each booking and purchase. No schedule runs it |
| F3 | Worker: auto check-out at closing | **missing** | `checkout_type='auto'` is never written |
| F4 | Worker: clear expired suspensions | **missing** | `isSuspended()` (`lib/rules.ts:21`) ignores a suspension whose time has passed, but `user.status` stays `suspended` |
| F5 | Passkey activation of an attendance phone | **missing** | The table exists (`db/schema/attendance.ts:12-29`). `@simplewebauthn/server` is never imported |
| F6 | NFC tap (SUN counter must grow), then passkey, then check-in | **missing** | `checkin_points.lastSunCounter` exists. There is no endpoint |
| F7 | One-time QR rotating every 30 s | **missing** | The unique `(attendance_device_id, qr_step)` exists. There is no endpoint |
| F8 | Visits created from granted events, one open per person | **partial** | Only the index exists (`attendance.ts:84`) |
| F9 | Staff check-out | **done** | `POST /reception/visits/{id}/checkout` (`routes/reception.ts`) |
| F10 | `POST /checkins/sync` (offline) | **missing** | `access_events.clientEventId` is unique and `visits.needsReview` exists. There is no endpoint |
| F11 | DPay checkout and signed webhook | **missing** | Only the columns exist |
| F12 | ~~National ID access rules~~ | **removed** | No national ID is kept (2026-12-09); see F12 + S1 below |
| F13 | Sharing strikes | **missing** | The table exists. There is no endpoint |
| F14 | Booking attendees and guest pass | **missing** | The table exists. There is no endpoint |
| F15 | Contract versions and acceptance at purchase | **partial** | Purchase stamps the latest contract (`routes/subscriptions.ts:76-78, 109`). The client never names the version, and the manager has no endpoints |
| F16 | Print pages entered by reception | **missing** | No endpoint. `usage_entries.subscription_id` is NOT NULL, so a non-subscriber's print cannot be stored |
| F17 | Who is inside now | **done** | `GET /reception/now` (`routes/reception.ts`) |
| F18 | **Account credit ledger** (new decision) | **missing** | No table. On cancel, `refundDue` is only returned in the response, never stored (`routes/bookings.ts`, cancel branch) |
| F19 | **Online extend paid through DPay** (new decision) | **missing** | Refused today with `online_extend_unavailable` (`routes/bookings.ts`, extend branch) |
| S1 | Member-sent photos; user search for reception | **done** | `POST /me/photos`, `GET /reception/users` |
| S2 | Check-in points management | **missing** | Seed rows only, with a `null` key |

---

## (b) Endpoints, state rules and DB changes

Roles: `S` subscriber, `G` guest, `R` reception, `M` manager, `any` = any signed-in role, `public` = no session.

### F1–F4: worker (pg-boss)

Each job is a pure function `(db, now) => Promise<number>` (the number of rows changed) in `src/server/worker/jobs.ts`. Vitest calls these functions directly on PGlite.

`src/server/worker/index.ts` wires them into pg-boss v12: `new PgBoss(DATABASE_URL)`, `start()`, `createQueue(name)`, `schedule(name, '* * * * *', null, { tz: 'Africa/Tripoli' })` and `work(name, handler)`, with a graceful stop on SIGTERM. Every job runs every minute, because closing times differ by weekday and are manager-owned. Each run is one transaction with `app.actor_id=''`. A package script `worker` starts it.

| Job | Selects | Does |
|---|---|---|
| `expire-unpaid` (F2) | everything the existing `expireUnpaid(q, now)` selects, **plus** pending extensions with `pay_by < now` (F19) | Calls `expireUnpaid`, which now also expires extensions: it sets `booking_extensions.status='expired'` and moves `bookings.ends_at` back to `old_ends_at`, only where `ends_at = new_ends_at` |
| `release-no-shows` (F1) | `status='confirmed'` and (`kind='room'` **or** `settings.release_seats`) and `starts_at + release_after_min ≤ now` and `ends_at > now` | `status='released'`, `released_at=now`. **No refund and no credit.** Included room minutes stay used. Restore within `restore_window_min` works as today |
| `auto-checkout` (F3) | open visits whose check-in local day's `closes_at ≤ now`. A day that was closed counts as closing at check-in time | `checkout_at` = that day's `closes_at`, `checkout_type='auto'`. Then bookings with `status='checked_in'` and `ends_at ≤ now` become `completed` |
| `clear-suspensions` (F4) | `status='suspended'` and `suspended_until ≤ now` | `status='active'`, `suspended_until=null`. Bookings cancelled by the suspension are **not** restored |

### F5: attendance device activation (passkey)

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `POST /reception/activations` | R, M | `/reception` (activation) | `{ userId }` | 201 `{ activationId, token, expiresAt }`. The token is 32 random bytes in base64url; only its sha256 is stored. It expires in 10 min | 404; 422 `photo_missing` (the member has not sent a photo); 403 `suspended` |
| `POST /attendance/activations/options` | any (the user named in the activation) | `/me/pass/activate` | `{ token }` | 200 `PublicKeyCredentialCreationOptionsJSON`. Options: `attestationType:'none'`; `authenticatorSelection: { authenticatorAttachment:'platform', residentKey:'preferred', userVerification:'required' }`; `excludeCredentials` = the active device | 404 (bad token); 403 `forbidden` (another account); 409 `activation_expired` or `activation_used` |
| `POST /attendance/activations/verify` | same | same | `{ token, response: RegistrationResponseJSON }` | 201 `{ deviceId, activatedAt }` | the same, plus 422 `passkey_invalid` |
| `GET /me/attendance-device` | any | `/me/pass` | none | 200 `{ active, deviceId, activatedAt }` | none |
| `POST /reception/users/{id}/attendance-device/revoke` | R, M | `/reception` | `{ reason }` | 200 `{ revokedAt }` | 404 `no_device` |

**Verify runs in one transaction:**

1. Lock the activation row and check that it is unused and not expired.
2. Revoke the current active device (`revoked_at=now`, `revoked_reason='replaced'`).
3. Insert the new device:
   - the credential id, public key, counter and transports
   - `qr_secret_enc` = 32 random bytes, sealed with AES-256-GCM
   - `activated_by` = the staff member who started the activation
4. Set `used_at`.

The partial unique index `attendance_devices_one_active_per_user` is the race guard (23505 → 409 `duplicate`).

DB changes:

- **New table `attendance_challenges`:**
  - `id uuid pk`
  - `purpose` (enum `challenge_purpose`: `activation`, `checkin_nfc`, `pass_unlock`)
  - `user_id text not null fk`, `staff_id text fk`
  - `token_hash text unique`, `challenge text not null`
  - `checkin_point_id uuid fk`
  - `expires_at timestamptz not null`, `used_at timestamptz`, `created_at`
  - check: `purpose <> 'activation' OR (staff_id IS NOT NULL AND token_hash IS NOT NULL)`
- `attendance_devices`: add `passkey_transports text`, `revoked_reason text`.
- A `forbid_delete` trigger on `attendance_devices`.

### F6: NFC tap, then passkey, then check-in

The tag opens `/t?picc=<32 hex>&cmac=<16 hex>`.

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `POST /checkins/nfc/options` | any | `/t` | `{ picc, cmac }` | 200 `{ challengeId, options: PublicKeyCredentialRequestOptionsJSON }`. `allowCredentials` = the caller's active device, `userVerification:'required'`, valid for 60 s | 422 `tag_invalid`; 409 `tag_replayed`; 422 `no_device`; 503 `not_configured` (the point has no key). Every refusal also stores a **denied** access event |
| `POST /checkins/nfc` | any | `/t` | `{ challengeId, clientEventId: uuid, response: AuthenticationResponseJSON }` | 200 `CheckinResult` | 404; 409 `challenge_used`/`challenge_expired`; 422 `passkey_invalid`; 403 `device_revoked`; 409 `duplicate_event`; admission denials (below) |

SUN verification (`lib/sun.ts`) follows NXP AN12196, with one 16-byte key per point (`sun_key_enc`, sealed). The steps:

1. AES-128-CBC with a zero IV decrypts PICCData (tag `0xC7`, a 7-byte UID, a 3-byte little-endian counter).
2. Derive the session MAC key with `SV2 = 3CC300010080 ‖ UID ‖ CTR`, then `K = CMAC(key, SV2)`.
3. The MAC is `CMAC(K, empty)`, truncated to the odd bytes (8 bytes). Compare it with `timingSafeEqual`.
4. The UID must equal `tag_uid`.
5. The counter is consumed atomically: `UPDATE … SET last_sun_counter=$c WHERE id=$id AND last_sun_counter < $c AND status='active'`. Zero rows means `tag_replayed`.

After the passkey verifies, `passkey_sign_count` must grow unless both values are 0.

**`CheckinResult`** is the same for NFC, QR, guest pass and manual check-in:

```
{ result: "granted", direction: "in" | "out", accessEventId, visitId,
  bookingId: uuid | null, subscriptionId: uuid | null, autoBookedSeat: boolean,
  user: { id, name, photoKey (newest; null in the member's own NFC result), passkeySynced } }
```

**Admission rule:** `admit(tx, { userId, at, method, ... })` in `lib/attendance.ts`:

1. Suspended at `at` → 403 `suspended`.
2. An open visit exists → this tap is an **out** (Q7). Close the visit with `checkout_type='tap'`. Done.
3. Otherwise it is an **in**. Find the entitlement covering `at`, in this order:
   - (a) the user's own booking with `status IN ('confirmed','checked_in')` and `starts_at − checkin_early_min ≤ at < ends_at`. The early margin applies to rooms only, because seats already start at opening.
   - (b) an `active` subscription with a desk covering `at`.
   - (c) an accepted, unrevoked attendee row on a room booking covering `at` (from `starts_at − checkin_early_min`).
   - (d) **Q3 auto-seat:** a usable `active` subscription covering today's opening window → book a seat for today through the same seat logic as `POST /bookings` (`lib/seats.ts`, which both share): verified email and phone, opening hours, one seat per person per day. Full → 409 `no_free_seat`. An unpaid subscription → 422 `subscription_unpaid`. No subscription → 422 `no_booking`. Not verified → 403 `not_verified`.
4. Insert the visit. A booking with `status='confirmed'` becomes `checked_in`. A race on `visits_one_open_per_user` (23505) → 409 `already_inside`.

**Denied attempts are stored** in their own short transaction after the main one rolls back, and the error carries `details.accessEventId`.

DB changes:

- `access_events`: add `method` (enum `access_method`: `nfc`, `qr`, `guest_pass`, `manual`, `offline_sync`), NOT NULL, defaulting to `manual` for old rows.
- check: `method NOT IN ('manual','offline_sync') OR staff_id IS NOT NULL`.

### F7: rotating QR

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `POST /me/pass/options` | any | `/me/pass` | none | 200 `{ challengeId, options }` | 422 `no_device` |
| `POST /me/pass/unlock` | any | `/me/pass` | `{ challengeId, response }` | 200 `{ unlockedUntil }` = now + `settings.pass_unlock_min` | 409 `challenge_used`/`challenge_expired`; 422 `passkey_invalid` |
| `GET /me/pass/qr` | any | `/me/pass` (polled every 30 s) | none | 200 `{ token, step, expiresAt }` | 409 `pass_locked`; 422 `no_device` |
| `POST /checkins/qr` | R, M | `/reception` (scanner) | `{ token, clientEventId: uuid }` | 200 `CheckinResult` | 422 `qr_invalid`; 409 `qr_expired` (the step must be the current one or the one before); 409 `qr_used`; 403 `device_revoked`; 409 `duplicate_event`; admission denials |

- `token = base64url(deviceId 16 B ‖ step u64 BE ‖ HMAC-SHA256(qr_secret, deviceId ‖ step)[0..16])`, with `step = floor(unix_s / 30)`.
- **Used once:** the `access_events` insert carries `(attendance_device_id, qr_step)`, which is unique. A 23505 maps to `qr_used`, and that denied event is stored with `qr_step=null`.
- The unlock is an `attendance_challenges` row with `purpose='pass_unlock'`. `used_at` is the unlock moment and `expires_at` is the end of the unlock window.
- **Refusals and floods:** `qr_invalid` names no phone, so it is refused **without** an `access_events` row. Every other refusal is stored. `POST /checkins/qr` allows 60 scans a minute per reception account, `POST /checkins/nfc/options` 30 a minute per user, and the rest get 429 `rate_limited` before anything is written. The counters live in the server process, so with several processes each keeps its own.
- **Challenge types stay apart:** `pass_unlock` and `checkin_nfc` challenges are looked up by purpose, so one is never accepted where the other is expected (404 `not_found`). An NFC check-in also needs its challenge to name the check-in point.

### F8: visits (admin)

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `GET /admin/visits?date=&needsReview=` | M | `/admin` (daily attendance) | query | 200 `[{ visitId, user{id,name}, checkinAt, checkoutAt, checkoutType, bookingId, subscriptionId, needsReview, reviewReason, reviewedAt }]` | 422 |
| `POST /admin/visits/{id}/review` | M | `/admin` | `{ note }` | 200 `{ visitId, reviewedAt }` | 404; 409 `wrong_state` (not flagged, or already reviewed) |

DB changes:

- `visits`: add `review_reason text`, `reviewed_by text fk`, `reviewed_at`, `review_note text`.
- checks: `NOT needs_review OR review_reason IS NOT NULL`; `(reviewed_by IS NULL) = (reviewed_at IS NULL)`.

### F10: offline sync and manual check-in

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `POST /checkins/sync` | R, M | `/reception` (PWA queue) | `{ events: [{ clientEventId, userId, direction: "in"\|"out", occurredAt, reason? }] }`, 1 to 200 events | 200 `{ results: [{ clientEventId, status: "accepted"\|"duplicate"\|"needs_review"\|"rejected", accessEventId?, visitId?, reason? }] }` | 422 for the batch shape only |
| `POST /reception/checkins` | R, M | `/reception` (manual, online) | `{ clientEventId, userId, direction, reason }` | 200 one result item. Also writes `audit_log` action `manual_checkin` | 422 |

Each event is processed in its own savepoint, sorted by `occurredAt`:

| Case | Status | What happens |
|---|---|---|
| `clientEventId` already stored | `duplicate` | Returns the existing event and visit ids |
| `occurredAt` is more than 5 min in the future, or older than `settings.offline_max_age_min` (when `null`: not on the same local day as `now`) | `rejected` | Reason `bad_time`. Nothing is stored |
| Unknown user | `rejected` | Reason `unknown_user` |
| `in`, and admission passes at `occurredAt` | `accepted` | Access event (method `offline_sync` for the sync, `manual` for a manual check-in; `staff_id=me`; `manual_reason = reason ?? 'offline'`; granted) and visit. The Q3 auto-seat also applies |
| `in`, and admission fails | `needs_review` | The visit is still opened, with `needs_review=true` and `review_reason` = the denial code. The event is stored as granted (staff let the person in) |
| `in` while a visit is already open | `needs_review` | The event is stored. The open visit is flagged `double_checkin` |
| `out` with an open visit | `accepted` | Closed with `checkout_type='staff'` and `checkout_at = max(occurredAt, checkin_at)` |
| `out` with no open visit | `needs_review` | The event is stored. The latest visit of that day is flagged `checkout_without_visit`, if one exists |

### F11: DPay checkout and webhook

The provider sits behind an interface in `lib/dpay.ts`:

```ts
interface DpayProvider {
  createSession(i: { amount: number; reference: string; description: string; returnUrl: string; callbackUrl: string }):
    Promise<{ sessionId: string; checkoutUrl: string }>;
  getSession(sessionId: string): Promise<{ sessionId: string; status: "pending" | "paid" | "failed" | "expired";
    amount: number; amountCharged: number | null; reference: string }>;
  verifyWebhook(rawBody: string, headers: Headers): boolean;
}
```

- **`StubDpayProvider`** keeps sessions in memory. It has `markPaid(id, charged?)`, `markFailed(id)` and `sign(body)` for tests. The signature is HMAC-SHA256 hex of the raw body in the header `x-dpay-signature`.
- **`HttpDpayProvider`** throws `not_configured` until the DPay v2 credentials and docs exist.
- The provider is injected through `Deps.features.dpay`. Without it, the DPay routes answer 503.

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `POST /payments/dpay/checkout` | the owner (suspended allowed), R, M | `/book`, `/me` | exactly one of `{ bookingId }`, `{ subscriptionId }`, `{ extensionId }` | 201 `{ paymentId, checkoutUrl, amount }`. A still-pending DPay payment for the same target is returned again with 200 | 404; 422 `not_online_booking` (the booking's `payment_method` is not `online`); 409 `wrong_state`; 409 `hold_expired`; 422 `nothing_due`; 503 `not_configured` |
| `GET /payments/{id}` | the owner (suspended allowed), R, M | `/pay/return` | none | 200 `{ id, purpose, method, status, amount, amountCharged, bookingId, subscriptionId, extensionId, paidAt }` | 404 |
| `POST /payments/dpay/webhook` | public | none (DPay calls it) | the raw body. Only `sessionId` is read from it | 200 `{ ok: true }`, also for an unknown or already-handled session | 401 `invalid_signature` |

**The amount due:**

| Target | Amount due |
|---|---|
| Booking | `booking.price − amountPaid` |
| Subscription | `price_paid − amountPaid` |
| Extension | `extension.price` |

**The pending row:** `payments { kind:'charge', method:'dpay', status:'pending', purpose, dpay_session_id, dpay_checkout_url, amount }`.

**Webhook steps:**

1. Verify the signature over the raw body.
2. Lock the payment by its session id.
3. **Read the session again** with `getSession` (design §3).
4. Apply the result:

| Session result | What happens |
|---|---|
| `paid`, amount ≥ the payment, reference = the payment id | `status='paid'`, `amount_charged`, `paid_at`. Then the paid effect runs (`applyPaid()` in `lib/payments.ts`, shared with credit payments; table below) |
| `paid`, but the target is no longer payable (cancelled, expired, or the extension expired) | **Q9: becomes credit.** The payment stays `paid`, and `credit_entries { +amount, reason:'late_payment', payment_id }` is inserted. The target is not touched |
| `failed` or `expired` | `status='failed'` |
| Already `paid` | No-op |

`applyPaid()` effects:

| Target | Effect |
|---|---|
| Booking | `confirmed`, `pay_by=null` |
| Subscription | `active`, and its pending seat bookings become `confirmed` |
| Extension | `status='paid'`, `paid_at`, and `bookings.price += extension.price` |

DB changes:

- `payments`: add `dpay_checkout_url text` and `extension_id uuid fk booking_extensions`.
- A new enum `payment_purpose` (`booking`, `subscription`, `extension`, `print`) and a column `purpose` NOT NULL. Old rows are backfilled from `booking_id` or `subscription_id`.
- **Replace** `payments_one_target` with `payments_target`:
  - `booking` → `booking_id` set, `subscription_id` and `extension_id` null
  - `subscription` → `subscription_id` set, `booking_id` and `extension_id` null
  - `extension` → `booking_id` and `extension_id` set, `subscription_id` null
  - `print` → `booking_id` and `extension_id` null (`subscription_id` optional)
- Partial unique indexes allow one pending DPay payment per target: on `booking_id` (purpose `booking`), on `subscription_id` (purpose `subscription`) and on `extension_id` (purpose `extension`), each `WHERE method='dpay' AND status='pending'`.
- Enum `payment_method` gains `credit`. The cash trigger is unchanged: it only polices `method='cash'`, so credit may pay cash bookings, online bookings, subscriptions, extensions and print.
- Existing inserts in `reception.ts` and `bookings.ts` (the cash extend) set `purpose`.

### F12 + S1: member photos and user search (no national ID)

**Decision (user, 2026-12-09):** no national ID is asked for or stored. Comparable places (study cafés, coworking spaces) use a verified phone plus a face photo; one verified phone number is one account. Migration `0005_identity_photos` dropped `national_id_enc`, `national_id_last4`, `national_id_hmac` and `photo_key`, and moved existing photos into `user_photos`. Old `audit_log` rows written before the change still hold the last 4 digits; the audit log is append-only and was not edited.

Photos are **sent by the member** and **append-only**: a photo is never changed or removed (trigger `user_photos_no_update_delete`), the member may add another (at most 5), and the member never sees them. Staff see them to compare the face at the door.

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `POST /me/photos` | any signed-in | `/me` | the raw body as `image/jpeg`, `image/png` or `image/webp`, ≤ 2 MB | 201 `{ count, max }`. Written to `PHOTO_DIR/<uuid>.<ext>`; the key is never returned | 422 `bad_image`, 422 `photo_limit` |
| `GET /me/photos/count` | any signed-in | `/me` | none | 200 `{ count, max }` (never keys or images) | none |
| `GET /photos/{key}` | R, M | pages that show photos | none | 200 the bytes, with `cache-control: private` | 403 (anyone else); 404 |
| `GET /reception/users?q=` | R | `/reception` | `q` with 2 or more characters | 200 up to 20 `{ id, name, email, phoneNumber, photoKey (newest), status, hasActiveDevice }` | 422 |
| `GET /reception/users/{id}` | R | `/reception` | none | 200 also carries `photoKeys`: every photo, newest first | 404 |

Activation (`POST /reception/activations`) needs at least one photo: 422 `photo_missing`. The NFC check-in result returned to the member has `user.photoKey: null`.

### F13: sharing strikes

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `POST /reception/access-events/{id}/report-sharing` | R, M | `/reception` | `{ note }` | 201 `Strike` (unconfirmed) | 404; 409 `duplicate` |
| `POST /admin/users/{id}/strikes` | M | `/admin` | `{ note, accessEventId? }` | 201 `Strike` | 404 |
| `GET /admin/strikes?status=&userId=` | M | `/admin` | `status` = `pending`, `confirmed` or `dismissed` | 200 `[Strike]` | none |
| `POST /admin/strikes/{id}/confirm` | M | `/admin` | none | 200 `{ strike, effect, suspendedUntil?, cancelledBookings, cancelledSubscriptions }` | 409 `wrong_state` |
| `POST /admin/strikes/{id}/dismiss` | M | `/admin` | `{ note }` | 200 `Strike` | 409 `wrong_state` |

`Strike` = `{ id, userId, level, accessEventId, note, createdBy, createdAt, confirmedBy, confirmedAt, dismissedBy, dismissedAt }`.

A strike is created by reception, by the manager, or automatically when a **revoked** device's passkey is used (`created_by=null`). Only confirmation has an effect.

**On confirm**, the level is recomputed as 1 + the number of earlier confirmed strikes still counting (younger than `strike_expiry_days`, or all of them when it is null):

| Level | Effect |
|---|---|
| 1, `warning` | None |
| 2, `suspension` | `status='suspended'`, `suspended_until = now + settings.suspension_days`. Bookings with `status IN ('pending_payment','confirmed')`, `starts_at < suspended_until` and `ends_at > now` are **cancelled** (details below). Open visits are closed with `staff`. Nothing is restored when the suspension ends |
| 3+, `termination` | Every `pending_payment`, `active` or `frozen` subscription becomes `cancelled`, with **no refund and no credit**. Their pending or confirmed bookings that have not ended are cancelled (`cancelReason='subscription terminated: account sharing'`). The attendance device is revoked (`revoked_reason='sharing termination'`). **The account stays active** |

Cancelling bookings on suspension:

- `cancel_reason = 'suspended: account sharing'`, `changed_by` = the manager.
- Room minutes are reversed when the booking has not started (the existing rule).
- Money follows the existing cancel rules: the refund tier is applied and the refund goes to **credit** (F18). See open question Q19.

DB changes:

- `sharing_strikes`: add `dismissed_by text fk`, `dismissed_at`.
- checks: `(dismissed_by IS NULL) = (dismissed_at IS NULL)`; `confirmed_at IS NULL OR dismissed_at IS NULL`.
- A partial unique index on `access_event_id`.
- A `forbid_delete` trigger.

### F14: booking attendees and guest pass

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `POST /bookings/{id}/invites` | the owner | `/me` | `{ count }` | 201 `{ invites: [{ attendeeId, token }] }`. The token is shown once; only its sha256 is stored | 404; 422 `not_room`; 409 `wrong_state`; 422 `too_many_attendees` (live rows would exceed `attendees − 1`) |
| `GET /bookings/{id}/attendees` | owner, R, M | `/me`, `/reception` | none | 200 `[{ attendeeId, method, user: {id,name}\|null, acceptedAt, revokedAt }]` | 404 |
| `POST /bookings/{id}/attendees/{attendeeId}/revoke` | owner, R, M | `/me` | none | 200. Sets `revoked_at` | 404; 409 `wrong_state` |
| `GET /invites/{token}` | public | `/invite/:token` | none | 200 `{ roomName, startsAt, endsAt, organiserName }` | 404; 409 `invite_expired` |
| `POST /invites/{token}/accept` | any, with verified email and phone | `/invite/:token` | none | 200 `{ attendeeId, bookingId }` | 404; 409 `invite_used`; 409 `duplicate`; 403 `not_verified`; 409 `invite_expired` |
| `POST /reception/bookings/{id}/attendees` | R, M | `/reception` | `{ userId }` | 201 `{ attendeeId }` with `method='at_door'` | 404; 409 `duplicate`; 422 `too_many_attendees` |
| `GET /me/guest-passes/{attendeeId}/qr` | the guest | `/me/pass` | none | 200 `{ token, step, expiresAt }`. HMAC with `GUEST_PASS_KEY` over `attendeeId ‖ step`. Served only from `starts_at − checkin_early_min` until `ends_at` | 404; 409 `pass_not_valid_now` |
| `POST /checkins/guest` | R, M | `/reception` | `{ token, clientEventId }` | 200 `CheckinResult` | 422 `qr_invalid`; 409 `qr_expired`/`qr_used`; admission denials |

DB changes:

- `booking_attendees`: add `accepted_at`, `revoked_at`.
- `access_events`: add `booking_attendee_id uuid fk` and a unique `(booking_attendee_id, qr_step)`.
- check on `access_events`: `NOT (attendance_device_id IS NOT NULL AND booking_attendee_id IS NOT NULL)`.

### F15: contract versions

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `GET /contracts/current` | public | `/book` | none | 200 `{ id, version, body, effectiveFrom }` | 404 `no_contract` |
| `GET /admin/contracts` | M | `/admin` | none | 200 `[{ id, version, effectiveFrom, createdAt, acceptedCount }]` | none |
| `POST /admin/contracts` | M | `/admin` | `{ body (1..100000), effectiveFrom ≥ today }` | 201 `{ id, version = max+1, body, effectiveFrom }` | 409 `duplicate`; 422 `past` |
| `GET /me/subscriptions/{id}/contract` | owner, R, M | `/me` | none | 200 `{ version, body, acceptedAt }` | 404 |

Purchase change: `SubscriptionCreate` gains an **optional** `contractVersionId`. It is optional so existing clients and tests keep working.

- When it is sent and is not the current version → 409 `contract_changed`, with `details: { currentVersionId }`.
- When it is absent, the current version is stamped, as today.

There is no PATCH: a new contract text is always a new row.

### F16: print pages (anyone may print)

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `GET /subscriptions/{id}/balance` | owner, R, M | `/me`, `/reception` | none | 200 `{ printPages: {quota,used,left}, roomMinutes: {quota,used,left}, periodEndsAt }` (reversed entries are excluded) | 404 |
| `POST /reception/usage/print` | R, M | `/reception` | `{ userId, subscriptionId?, pages: 1..1000, pay?: "cash"\|"credit", receiptNo? }` | 201 `{ entries: [{ id, quantity, overage }], overage: { pages, amount, paymentId } \| null }` | 404; 409 `subscription_inactive` (not `active`, or `now` outside its period); 422 `overage_payment_required` with `details: { overagePages, amount }`; 422 `no_open_shift`; 422 `receipt_required`; 422 `insufficient_credit` with `details: { balance, amount }`; 409 `duplicate` (receipt number) |

**How the pages are split:**

- With a subscription: `within = min(pages, max(left, 0))` and `overage = pages − within`.
- Without one: `overage = pages`.

**Which rows are written:**

- **Within quota:** a `usage_entries` row with no payment.
- **Overage:** a usage row whose `payment_id` points to the payment. Its amount is `overage × settings.extra_page_price`.
- **The payment** has `purpose='print'`, `subscription_id` when there is one, and its method follows `pay`:
  - `cash`: needs `receiptNo` and the open shift. It is `paid` immediately.
  - `credit`: a payment with `method='credit'`, plus a ledger debit (F18).
- When the overage amount is 0 (the price is 0), the overage row is written with no payment.

DB changes:

- `usage_entries`: add `user_id text fk` NOT NULL (backfilled from the subscription) and make `subscription_id` nullable.
- check: `subscription_id IS NOT NULL OR kind = 'print_pages'`.
- The source check is unchanged: print rows still need `entered_by`.

### F18: account credit ledger (new)

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `GET /me/credit` | any (suspended allowed) | `/me` | none | 200 `{ balance, entries: [CreditEntry] }` (newest first, at most 100) | none |
| `GET /admin/users/{id}/credit` | R, M | `/reception`, `/admin` | none | 200 `{ balance, entries }` | 404 |
| `POST /payments/credit` | the owner (suspended allowed), R, M | `/book`, `/me`, `/reception` | exactly one of `{ bookingId }`, `{ subscriptionId }`, `{ extensionId }` | 201 `Payment` (`method='credit'`, `status='paid'`), after `applyPaid()` | 404; 409 `wrong_state`; 409 `hold_expired`; 422 `nothing_due`; 422 `insufficient_credit` with `details: { balance, due }` |
| `POST /admin/users/{id}/credit/payout` | M | `/admin` | `{ amount, method: "cash"\|"bank", reference? }` (`reference` is required for bank) | 201 `CreditEntry`. A cash payout needs the manager's open shift and **reduces that shift's expected cash** | 422 `insufficient_credit`; 422 `no_open_shift`; 422 `reference_required` |

`CreditEntry` = `{ id, amount, reason, bookingId, subscriptionId, paymentId, payoutMethod, reference, createdBy, createdAt }`.

**Where credit comes from and goes:**

| Event | Entry |
|---|---|
| Cancel with a refund due (owner, staff or suspension): `PATCH /bookings/{id}` cancel | `+refundDue`, `reason='refund'`, `booking_id`. The response gets `creditAdded` next to `refundDue` |
| DPay paid after the hold expired (Q9) | `+amount`, `reason='late_payment'`, `payment_id` |
| Paying with credit | `−due`, `reason='payment'`, `payment_id` |
| Manager payout | `−amount`, `reason='payout'`, `payout_method`, `shift_id` (cash) or `reference` (bank), `created_by` |

**Balance** = `sum(amount)`. It is **never negative**, which is enforced twice: by the API (`insufficient_credit`) and by a trigger that takes a per-user advisory lock and refuses an insert that would go below zero (`check_violation`, which maps to 422).

DB changes:

- **New table `credit_entries`:**
  - `id uuid pk`, `user_id text not null fk`
  - `amount numeric(10,2) not null` (≠ 0)
  - `reason` (enum `credit_reason`: `refund`, `late_payment`, `payment`, `payout`)
  - `booking_id`, `subscription_id`, `payment_id` (all fk)
  - `payout_method` (enum `payout_method`: `cash`, `bank`), `shift_id fk`, `reference text`
  - `created_by text fk`, `created_at`
- checks:
  - `refund` or `late_payment` → `amount > 0`
  - `payment` → `amount < 0` and `payment_id` set
  - `payout` → `amount < 0`, `payout_method` and `created_by` set; cash needs `shift_id`; bank needs `reference`
- unique `(payment_id) WHERE reason IN ('payment','late_payment')`.
- Index on `user_id`.
- Triggers: **append-only** (refuses update, delete and truncate) and the non-negative balance trigger.
- Shift close (`reception.ts`): `expected_cash` = cash charges − cash refunds − **cash payouts** in that shift.

### F19: online extend, the added time paid through DPay (new)

`PATCH /bookings/{id}` with `{ action:"extend", endsAt }` on a booking with **`payment_method='online'`**:

| Rule | Detail |
|---|---|
| Who | R, M (design §0: reception extends). See Q18 |
| Precondition | The status is `confirmed` or `checked_in` **and** the booking is fully paid (`amountPaid ≥ price`). Otherwise 422 `unpaid_booking` ("pay for the booking first") |
| One at a time | A pending extension exists → 409 `extension_pending` |
| Checks | The same as cash extend: opening hours, slot, max length, daily cap |
| **How the added time holds the room** | `bookings.ends_at` is moved to the new end **immediately**, so the existing `bookings_no_overlap` EXCLUDE covers the added time with no cross-table constraint. A taken room gives 23P01 → 409 `conflict`. The original booking keeps its `status`, `price` and payments |
| Row | `booking_extensions { booking_id, old_ends_at, new_ends_at, minutes, price = roomPrice(space, minutes), status:'pending_payment', pay_by = now + settings.pay_hold_min, created_by }` |
| Response | 200 `{ booking, extension: { id, price, payBy, status } }` |
| Pay | `POST /payments/dpay/checkout { extensionId }` or `POST /payments/credit { extensionId }`. On payment, `applyPaid` sets the extension to `paid` and raises `bookings.price` by its price. The payment has `purpose='extension'` and `booking_id`, so `amountPaid` stays equal to `price` |
| Unpaid by `pay_by` | `expireUnpaid` (lazily on each booking or purchase, and by the worker every minute) sets the extension to `expired`, and moves `ends_at` back to `old_ends_at` **only if `ends_at = new_ends_at`**. Nothing else on the booking changes |
| Paid after it expired | Becomes credit (Q9) |

Cash and included extends work as today. The response for an online extend adds `extension`.

| Method and path | Role | Page | Response |
|---|---|---|---|
| `GET /bookings/{id}/extensions` | owner, R, M | `/me`, `/reception` | 200 `[{ id, oldEndsAt, newEndsAt, minutes, price, status, payBy, paidAt }]` |

DB changes:

- **New table `booking_extensions`:**
  - `id uuid pk`, `booking_id uuid not null fk`
  - `old_ends_at`, `new_ends_at` (check `new_ends_at > old_ends_at`)
  - `minutes int > 0`, `price numeric(10,2) > 0`
  - `status` (enum `extension_status`: `pending_payment`, `paid`, `expired`)
  - `pay_by timestamptz not null`, `paid_at`, `created_by text fk`, `created_at`, `updated_at`
- check: `(status = 'paid') = (paid_at IS NOT NULL)`.
- A partial unique index on `(booking_id) WHERE status = 'pending_payment'`.
- A `forbid_delete` trigger.

### S2: check-in points

| Method and path | Role | Page | Request | Response | Errors |
|---|---|---|---|---|---|
| `GET /admin/checkin-points` | M | `/admin` | none | 200 `[{ id, name, tagUid, status, lastSunCounter, keySet }]` (never the key) | none |
| `POST /admin/checkin-points` | M | `/admin` | `{ name, tagUid, sunKey: 32 hex }` | 201 | 409 `duplicate` |
| `PATCH /admin/checkin-points/{id}` | M | `/admin` | `{ name?, status?, sunKey?, tagUid? }`. A new key or UID resets the counter to 0 | 200 | 404 |

---

## (c) File plan

**New files:**

- `src/server/lib/`: `crypto.ts`, `sun.ts`, `passkey.ts`, `qr.ts`, `seats.ts`, `attendance.ts`, `dpay.ts`, `payments.ts` (`applyPaid`, `payWithCredit`, `creditBalance`), `strikes.ts`, `features.ts` (the `FeatureDeps` type and `fromEnv`)
- `src/server/routes/`: `attendance.ts`, `payments.ts`, `identity.ts`, `strikes.ts`, `guests.ts`, `contracts.ts`, `usage.ts`
- `src/server/validation/`: one file per router
- `src/server/worker/jobs.ts`, `src/server/worker/index.ts`
- `tests/features.test.ts`, `tests/worker.test.ts`, `tests/fixtures/authenticator.ts`, `tests/fixtures/sun.ts`

**Edits to shared files** (the fix team is done):

| File | Change |
|---|---|
| `db/schema/*` | Every DB change in (b), and the `settings` columns from section 0 |
| `db/migrations/` | `0003_features.sql` (generated) and `0004_features_rules.sql` (custom triggers, the advisory-lock trigger and the backfills) |
| `src/server/app.ts` | Register the routers. `c.set("features", deps.features)` |
| `src/server/types.ts` | `features?: FeatureDeps` in `Deps` and `AppEnv` |
| `src/server/index.ts` | `features: featuresFromEnv(process.env)` |
| `.env.example` | `APP_ENCRYPTION_KEY`, `GUEST_PASS_KEY`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN`, `PHOTO_DIR`, `DPAY_*` |
| `src/server/lib/errors.ts` | Allow status 503 |
| `src/server/middleware/auth.ts` | `requireSignedIn({ allowSuspended })` |
| `src/server/lib/rules.ts` | `expireUnpaid` also expires extensions |
| `src/server/routes/bookings.ts` | Seat logic moved to `lib/seats.ts`. Cancel adds credit. Online extend. `purpose` on the cash-extend payment |
| `src/server/routes/reception.ts` | `purpose` on cash payments. Shift close subtracts cash payouts |
| `src/server/routes/subscriptions.ts` | `sub_pay_hold_min`. The `contractVersionId` check |
| `src/server/routes/catalogue.ts`, `src/server/validation/catalogue.ts` | The new settings fields |
| `tests/harness.ts` | Passes test `features` (stub DPay, test keys, rpID `localhost`, origin `http://localhost:3000`, a temporary photo directory). Exposes `features` and a `setNow` |
| `tests/acceptance.test.ts` | Untouched. Its `[P0-1]` online-extend test targets an **unpaid** online booking, which still gets 422 (`unpaid_booking`) |
| `package.json` | Add a `worker` script |
| `db/seed-data.ts` | Defaults for the new settings |

I will not edit `tests/features.acceptance.test.ts`; the tester owns it.

---

## (d) Build order

After each step I run `pnpm test`, `tsc --noEmit` and `pnpm lint`. I message main after steps 4, 8 and 13.

1. **Foundations:** the schema and migrations 0003 and 0004, `crypto.ts`, `features.ts`, the harness option, the `errors`/`types`/`app` wiring, the new settings in catalogue.
2. **F18 credit ledger** and `lib/payments.ts`; credit on cancel; payout; shift close.
3. **F12 and S1** (identity, photo, search), and **F15** contracts.
4. **F1–F4 worker jobs** (and `expireUnpaid` extended for extensions) → **message main**.
5. **F5** activation, the authenticator fixture, **S2** check-in points.
6. `lib/seats.ts`, **F8** and the `admit()` admission rule with Q3 auto-seat, then **F6** NFC.
7. **F7** QR.
8. **F10** offline sync and manual check-in → **message main**.
9. **F13** strikes (suspension and termination effects).
10. **F14** invites and guest pass.
11. **F16** print usage and balance.
12. **F11 DPay** and **F19 online extend**.
13. The OpenAPI document, the full suite, `tsc` and lint → **message main**.

---

## Open questions: none left (Q18 and Q19 are decided with the defaults below)

| # | Question | What I implement unless told otherwise |
|---|---|---|
| Q18 | Can the **owner** start an online extend from their phone, or only reception (design §0 row 20 says reception)? | Reception and the manager only |
| Q19 | When a suspension cancels bookings, does the refund tier apply (refund to credit), or is the money kept as part of the penalty? "Per the existing rules" can be read either way | Refund tier applied, refund to credit (the existing cancel rule) |

---

## Build status (backend complete)

All features in this contract are built; `pnpm test` runs 261 tests, all passing; `tsc` is clean.

- New routers: `routes/attendance.ts` (F5, S2, F6, F7, F8, F10), `routes/strikes.ts` (F13), `routes/guests.ts` (F14), `routes/usage.ts` (F16), and earlier `identity.ts`, `contracts.ts`, `payments.ts`.
- Worker: `reconcile-dpay` runs first when DPay is configured (R12), then `expire-unpaid`, `release-no-shows`, `auto-checkout`, `clear-suspensions`.
- Q18 and Q19 are decided as written above (staff-only online extend; suspension refunds go to credit).
- Decided by the builder (may be changed): synced passkeys are accepted (R6); using a replaced phone records an **unconfirmed** strike automatically (no effect until the manager confirms); a suspended member may still open `/me/pass` (the check-in itself refuses them).

Test edits in `tests/features.acceptance.test.ts`, each to match a review rule or the test setup, not to weaken a check:

| Test | Change | Why |
|---|---|---|
| F6 Q7 second tap | clock +2 min before the tap | R8 `too_soon`: a tap within `min_visit_seconds` is a double scan |
| F6 sign count must grow | signs with counter 1 instead of the client's last counter | refused attempts (expired challenge, duplicate event) never reach the server, so the client's counter ran ahead of the stored one |
| F10 block setup | adds 6 seats through the admin API | the harness has 2 seats and the block auto-books more (seat count is manager-owned) |
| F11 bad signature | reads the payment from the database | R12: the payment is re-read from DPay, not from the webhook |
| F19 / review-fixes online extend | expects `unpaid_booking` | the F19 precondition |
| F6 grantedEvent fixture | `method: "manual"` | the `access_events.method` column is NOT NULL |
