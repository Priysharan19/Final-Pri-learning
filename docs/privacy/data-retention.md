# Data retention and account lifecycle

**Status:** engineering statement of what the code does today. **Not legally reviewed**
(V1 blocker #10/#12 — legal sign-off is `BLOCKED_EXTERNAL`). Where a period below depends on
law rather than code, it is marked *proposed* and must be confirmed by counsel before release.

**Enforced by:** `server/test/account-lifecycle-journey-check.mjs`, which runs on SQLite
(`npm run test:platform`) and on Postgres as the `pri_server` role (`npm run test:platform:pg`).
It encodes the table below as data, drives a real account through deletion over HTTP, and then
scans **every** table in the database for the deleted address, name and account id. A table
added later that keeps any of them fails that scan until this document and the deletion path
are updated together.

The user-facing summary is `docs/legal/privacy.md` ("How long we keep it"). If this document
and the notice disagree, the code is checked and one of them is wrong.

---

## 1. Account states

A deletion the account asks for has no grace period: it is a hard `DELETE` in one transaction,
effective immediately. `accounts.deleted_at` is set in one case only: the erasure of a child's
account that no guardian stands behind (decision D18, §5), which soft-deletes first and erases
through the same deletion transaction seven days later.

| State | How an account enters it | API behaviour | UI behaviour |
| --- | --- | --- | --- |
| **Unverified** | `POST /v1/account/register` (201, `verificationRequired: true`) | Signed in. `/me` reports `emailVerified: false`. `POST /sync/push`, `POST /classes`, `POST /classes/join`, `POST /billing/checkout/web`, `POST /handwriting/transcribe`, `POST /working/check` answer **403 `EMAIL_UNVERIFIED`**. Export, devices, logout, logout-all, password change, deletion and resend all work. | Cloud panel shows the verification prompt. Grading is online-only, so nothing is marked and no handwriting is read until the address is verified; typed and written work waits on the device. |
| **Active** | The one-time link from the `verify-email` outbox row is spent (`POST /email/verify`) | Every route the role allows. | Normal. |
| **Guardian consent required** (under 18) | Registration with `isAdult` not `true` and a guardian name + email (the shipped client sends `isAdult: false` unless the student ticks "I am 18 or older"); a registration that sends neither a boolean `isAdult` nor a school class is refused with 400 `AGE_DECLARATION_REQUIRED` — and the same holds for a new account made by Google/Apple sign-in. Every account records its age decision (`accounts.age_basis`: adult / child, or legacy for accounts that predate it); an account with none recorded is refused by the gate with 403 `AGE_DECLARATION_REQUIRED` | Sign-in, `/me`, verification, `/guardian/state`, export, devices, logout(-all), password change and deletion work. **Every other cloud route fails closed with 403 `GUARDIAN_CONSENT_PENDING`** (or `_WITHDRAWN`, or `_UNAVAILABLE` if the consent row cannot be read): `/sync`, `/classes`, `/assignments`, `/reports`, `/telemetry`, `/billing`, `/handwriting`, `/working`, `/tutor`. Confirmation (`POST /guardian/confirm`, one-time, 1 h) opens them; withdrawal (`POST /guardian/withdraw`) closes them again, permanently for that ceremony. | Cloud panel shows "waiting for a parent or guardian" with the masked address. Nothing is marked and no handwriting or photo is read until the guardian confirms; the work waits on the device. |
| **Scheduled for erasure** (under 18, D18) | A child account (`age_basis = 'child'`, role student) whose guardian never confirmed, 30 days after it was created, or whose guardian withdrew, 30 days after the withdrawal — **only when the operator sets `PRI_CHILD_ERASURE=enforce`**; otherwise housekeeping only counts these (`childErasure.candidates` in the housekeeping record). Or, in any mode, a guardian's own request (`POST /v1/account/guardian/erase` with the withdrawal credential issued at their confirmation), which also withdraws consent | `deleted_at` is set; every session is revoked; every link and code is spent and unsent mail is dropped; sign-in answers 401 as for a deleted account; a guardian confirmation can no longer land (`confirmConsent` refuses it). An `account.erasure.scheduled` audit row records the reason and the date after which it is erased. Seven days later (`ERASURE_GRACE_MS`) housekeeping erases it through `deleteAccountRows()`: the same cascade, retained rows and billing hook as **Deleted**, with an `account.erase` receipt naming the reason. Until then an operator can restore it by clearing `deleted_at`. | Signed out; local profiles on the device are untouched. The guardian's page says it stops working at once and is erased a week later. |
| **Deleted** | `DELETE /v1/account` with fresh proof (current password; a fresh Apple/Google identity token + server nonce; or, for an account with no password, a fresh one-time code sent to its own email/phone via `POST /v1/account/otp/reauth-request`) — or, with no session at all, the public page `/account/delete-request` (`POST /v1/account/otp/delete-request` → `/delete-confirm`, proof by a code to the account's email; the same `deleteAccountRows()` transaction and billing hook; `server/test/account-deletion-public-check.mjs`) | Every session token is dead (401 `AUTH_REQUIRED`); login answers 401 `BAD_CREDENTIALS` exactly as for a wrong password; every outstanding verification/reset/guardian link answers 400 `TOKEN_INVALID`. The address is free: registering it again creates a new, empty, unverified account with a new id. | Signed out; local profiles on the device are untouched (they were never the server's). |

A web subscription is cancelled at the provider (immediately, not at cycle end) **before** the rows
are deleted; if the provider cannot confirm the cancellation, deletion is refused with
`BILLING_PROVIDER_REQUEST_FAILED` and nothing is deleted (`platform-http-journeys-check.mjs`).
An Apple subscription cannot be cancelled by the server; the student must cancel it in their
Apple ID settings (residual risk, §6).

### Sessions

| Event | Effect |
| --- | --- |
| Login / register | New opaque 32-byte token; only its SHA-256 is stored. |
| Use | Sliding expiry: at most once a minute, `expires_at` moves to now + 30 days (admin/support: now + 12 hours) and the cookie is re-issued with that lifetime. The token itself is not rotated on use. |
| Absolute lifetime | A session is refused and revoked once it is `PRI_SESSION_MAX_AGE_DAYS` old (default 90) however recently it was used; the slide never passes that cap. Admin/support sessions are also refused after 12 idle hours. |
| Staff second factor | Admin/support sessions record `mfa_verified_at` when a TOTP or recovery code is accepted; staff routes refuse a session without it, and role promotion / Premium grant need one inside 15 minutes. |
| Logout | That session's row is revoked; cookies cleared. |
| Logout-all (`POST /v1/account/logout-all`) | Every unrevoked session of the account is revoked, including the caller's. Needs a session, the CSRF pair and an allowed Origin; rate limited to 10 an hour per account; never touches another account's sessions. |
| Password change | Every session revoked; the requesting device gets a fresh token. |
| Password reset | Every session revoked; no session is issued (sign in again). |
| Deletion | Rows deleted (cascade). |

### One-time links

Verify-email and reset-password links live 1 hour; guardian-confirmation links 1 hour. Each is
stored as a SHA-256 hash in `account_tokens`, delivered through `auth_delivery_outbox` as an
AES-GCM envelope bound to the token id, and spent with a compare-and-set so exactly one request
can use it. Requesting a new link of the same kind supersedes (spends) the older one. Expired,
superseded and replayed links all answer 400 `TOKEN_INVALID`.

**The guardian's withdrawal link** (`guardian-withdraw`) is different by design: it is issued
when a guardian confirms, emailed to the same address, and lives ten years (effectively the
account's lifetime). It can only ever withdraw consent — it never confirms, verifies or resets
anything — is revoked by the withdrawal it performs, is deleted with the account, and is the one
token housekeeping never purges while it is unspent. Its delivered outbox row is removed as soon
as the email has been sent (the address is already in `guardian_consents`). The one-hour
confirmation link also withdraws, in any state, for as long as it survives housekeeping.

---

## 2. What deletion does, table by table

"Deleted" means the row is gone. "Retained, unlinked" means the row stays with its account
column set to `NULL` by `ON DELETE SET NULL`; nothing in it names, contains or links to the
person. Location for every row is the platform database: SQLite on the Railway volume, or the
`pri` schema on Supabase Postgres (Mumbai) after cutover.

### Deleted immediately

| Table | What it held |
| --- | --- |
| `accounts` | email, name, bcrypt password hash, role, timestamps |
| `account_identities` | password / Apple / Google sign-in links (provider subject, email at link) |
| `account_sessions` | session token hashes, device ids, user-agent hashes |
| `account_tokens` | one-time link hashes, including the guardian's long-lived withdrawal credential |
| `account_mfa` | an admin/support account's TOTP secret, encrypted under `PRI_MFA_KEY` |
| `account_mfa_recovery_codes` | SHA-256 hashes of the account's recovery codes |
| `auth_delivery_outbox` | encrypted link envelopes and destination addresses (including a guardian's) |
| `guardian_consents` | guardian name and email, notice version, confirmation/withdrawal times |
| `parent_report_links` | the parent weekly report's recipient email, status (pending / active / stopped), request, confirmation and stop times and who stopped it; the confirmation link's hash and expiry; the unsubscribe credential's hash and its sealed envelope (`deliveryCrypto.js`) |
| `parent_report_sends` | one row per week a report was due: status (sent / skipped / failed), skip reason, attempts, the provider's message id. The report's content is never stored: it is recomputed from `graded-attempt` rows |
| `desk_attempts` | Exam Desk practice attempts (schema 16): the library paper and its configuration, the server-stamped clock log, each question's done/flagged state and the student's own notes, and — for a file brought from the prithagoras-web desk — the export's date and phase name (never its timer). No mark or score. Kept until the student deletes the attempt or the account; exported in full (`deskAttempts`) except the request's idempotency key and digests |
| `assignment_handins`, `teacher_review_items`, `teacher_marks` | Teacher workspace (schema 18): a paper the student chose to hand in for a class assignment (the exam id, the engine's score and total, each question's marks and first-break line/misconception id); for questions the engine could not finish marking, the evidence shown to the student's teacher (the prompt, the working as read, the engine's line verdicts); and the teacher's own append-only decisions (award/decline, marks, comment, teacher account id, time, criterion). Kept while the student and the class's teacher accounts exist; deleted with either account (cascade). Exported to the student without the teacher's id. A removed or non-consented student is hidden from the teacher at once; the rows stay for the student's own record. |
| `attempt_originals` | the student's **original work** behind a marked handwritten or photographed answer (schema 19, standard #08): the pen strokes as captured (pri-ink-v1: positions, times, pressure, tilt, and the strokes they erased) or the photographed / PDF page as sent; its SHA-256 (also named in the grade receipt and the graded-attempt event); which strokes each reading line came from; and the reading layer beside it (what was read, the text the student confirmed, their edits). Also **expired by housekeeping 730 days after it was kept** (`ORIGINAL_RETENTION_MS`, both editions: purpose-bound raw-data retention — long enough to look back over a school year and the next; the mark and learning record outlive it). Bounded per account (40 MB strokes, 24 MB images). Read only by the student and by the teacher of an active class the student is in — only work kept since the student joined that class, and only while guardian consent is not blocked (teacher access is an owner/counsel decision recorded in PR #1018). Exported in full |
| `learning_events` | synced attempts, progress and mastery events |
| `resource_revisions`, `resource_assets` | the library's publishing history: each revision's record, author and reviewer staff account ids, timestamps and the hash/size/region of a hosted file. Staff-authored, not student data; kept as the audit trail of what was published and who approved it (deleted only by an owner-authorised rollback of schema 17). Hosted PDFs themselves live in the edition's own storage region |
| `sync_entities` | synced profile, settings, bookmarks, favourites, saved library resources (resource ids only, up to 500 per account), tasks, custom questions |
| `idempotency_keys` | cached sync responses; server-issued practice questions, grade responses, completions and reading receipts — a `practice-recognition` receipt holds the **transcription text** of a handwriting/photo read and any correction the student typed, and lives 90 days (`practice.js` `MAX_AGE`); exam papers, saved exam answers and results (`exams.js` `RECORD_TTL`, 5 years); and, under scope `recognition-read`, the transcript of a handwriting/photo read kept for 15 minutes so the same picture is not paid for twice (never the image; `docs/operations/recognition-cost.md` §7). Expired rows are purged by housekeeping (`housekeeping.js`) |
| `idempotency_keys` (scope `exam-result`) | the stored exam result. For a timed-exam answer whose handwriting had not been read when the paper closed (only when the exam-handwriting feature is on) it also holds: the SHA-256 digest of the page's picture, when and on what evidence the server received it, the number of reads tried, and — once the page has been read — the transcript lines of that page. Never the picture: it stays on the student's device. Kept with the exam result and deleted with the account (`ON DELETE CASCADE`), like every other row of this table |
| `entitlement_snapshots` | current plan |
| `operational_events` | allow-listed telemetry |
| `class_members` | class memberships (as a student) |
| `assignment_submissions` | aggregate assignment progress |
| `assignment_feedback` | teacher feedback addressed to the student |
| `billing_subscriptions` | provider subscription ↔ account binding, cancellation state |
| `billing_trial_claims` | trial-eligibility reservation |
| `billing_apple_accounts` | the StoreKit `appAccountToken` |

If the deleted account is a **teacher**, `classes` and `assignments` they own cascade too, which
removes their students' memberships, submissions and feedback for those classes (§6).

### Retained, unlinked

| Table | What remains | Why | For how long |
| --- | --- | --- | --- |
| `billing_payments` | provider, provider payment id, provider subscription id, amount (paise), currency, status, timestamps. `account_id` → `NULL`. | Record of money actually taken: tax/accounting, refunds and chargebacks arriving after deletion. Changed in billing schema 4 (`supabase/migrations/20261003000000_billing_payment_retention.sql`); before it, the cascade deleted the ledger. | *Proposed:* 8 years (Companies Act 2013 s.128(5); GST record-keeping). **No automated purge exists yet.** |
| `billing_refunds` | provider refund id, payment id, amount, status | Same ledger. Never had an account column. | As `billing_payments`. |
| `billing_events` | provider, event id, event type, verified flag, SHA-256 digest of the payload, timestamps. `account_id` → `NULL`. | Webhook idempotency (a replayed event must not re-apply) and an audit trail of what the provider told us. The payload itself is never stored. | As `billing_payments`. |
| `issue_reports` | category, content/question id, app and curriculum version, status. `account_id` → `NULL`; **`note` and `context_json` are cleared in the deletion transaction** (they can hold free text the student typed). | Content-quality: a "wrong answer" report about a question stays useful after the reporter leaves. | Until resolved/dismissed and pruned (no automated purge yet). |
| `audit_log` | action, target kind/id, non-personal metadata, timestamp. `actor_account_id` → `NULL`. One `account.delete` row whose `target_id` is the deleted (now unresolvable) account id and whose metadata is `{}`. | Security and billing audit trail; proof a deletion happened. Metadata never carries email, name or free text (checked by the PII scan). A child account erased under D18 (§5) leaves `account.erasure.scheduled` (metadata: reason and erase-after date), `account.erase` (metadata: reason) and, for a guardian's request, `guardian.erase-request` (metadata: which bearer, whether consent was withdrawn) instead. Besides `account.delete`, the account-security rows are `session.new-device` (a sign-in from a device the account had not used; metadata `{}`), `account.reauth` (fresh proof given for a sensitive action; metadata names the method only) and `account.export` (a data export; metadata is the format name and per-section row counts only). Some rows may carry the deleted account's opaque id as `target_id` or `studentId`; with the account row gone it resolves to nobody. **Append-only:** no server code updates or deletes a row, and on Postgres `pri_server` holds no UPDATE/DELETE on it (schema v9); the `SET NULL` on deletion is a referential action run as the table owner. | *Proposed:* 2 years. No automated purge yet (and a purge would need the migration owner, not the server role). |
| `teacher_invites.used_by`, `content_revisions.author/reviewer_account_id`, `feature_flags.updated_by` | Set to `NULL`. | Staff tooling history. | Indefinite. |

### Short-lived rows keyed by a hash, not by the account

| Table | Key | Lifetime |
| --- | --- | --- |
| `login_attempts` | SHA-256 of the submitted email | Purged by housekeeping after the lockout window |
| `rate_limits` | SHA-256 of account id or IP | Purged by housekeeping after 24 h |
| `oidc_nonces` | nonce hash | Purged by housekeeping after expiry |
| `tutor_cache` | SHA-256 of the tutor request content; no account column | 24 hours (`TUTOR_CACHE_TTL_MS`); not deleted per account because nothing in it names one |

### Not deleted by account deletion

- **Device data.** Local profiles, progress, ink and learned handwriting live in the device's own
  storage and are deleted from Settings on that device, not by the server.
- **Backups.** SQLite backups made by `server/tools/backup.mjs` (`--keep N`, default prune count set
  by the operator) and Supabase point-in-time backups contain deleted data until they age out.
  The retention of those backups is a deployment setting, not code; it must be stated in the
  release evidence for the exact deployment.
- **Logs.** The request log records method, path, status and latency only
  (`server/app.js requestLogger`, asserted by `security-headers-check.mjs`); the error log records
  request id, path, method, code and status. Neither records bodies, tokens, emails or images.
  Railway's own log retention applies to these lines.
- **Email provider.** Verification/reset/guardian emails already delivered sit in the
  recipient's mailbox and in the email provider's delivery logs under its own retention.

There are **no storage buckets**: the server writes no files other than the SQLite database and
its backups, and uses no Supabase Storage, S3 or similar.

---

## 3. Data export

`GET /v1/account/export` (`pri-account-export-v1`, `Cache-Control: no-store`) returns: the profile
(id, email, name, role, verification and timestamps), sign-in methods (provider + link time,
never the provider subject), learning events, sync entities, current class memberships,
assignment submissions, teacher feedback on the account's work (without the teacher's id), the
account's own allow-listed telemetry, the account's own issue reports, an entitlement summary (plan, status,
provider, period end) and, for an under-18 account, the consent state with the guardian address
masked, and the parent weekly report's link (recipient masked, status, times) and its per-week send record. It never contains password, token or user-agent hashes, delivery envelopes, the session
cookie, or anything of another account (teacher, classmates, guardian in full) — asserted on both
engines.

---

## 4. Handwriting, photos and working sent to the cloud

What is true in the code today:

- **Handwriting/photo reading is on by default for a signed-in account; the working check is
  opt-in.** A profile that never chose (`cloudHandwriting` unset) gets server reading only when it
  is linked to a cloud account and `/v1/handwriting/status` is usable (ADR-0001, online-first);
  an explicit off in Settings is always respected. `/transcribe` needs a verified email, and for
  an under-18 account a confirmed guardian (`/handwriting` and `/working` are behind
  `requireGuardianConsent`, so status is refused and reading stays off).
- **What is sent.** For ink, a PNG rasterised on the device from the student's own stroke
  coordinates (`client/src/ink/cloudRaster.js`) — no question, expected answer, name or profile;
  the server refuses any body carrying those fields (`HANDWRITING_NOT_ANSWER_BLIND`). For a photo
  of paper working, the camera image resized and re-encoded — whatever is in the frame. For the
  working check, the written lines and the question text, never the expected answer.
- **Pri's server does not persist it.** The image is held in memory for the length of the
  request (≤ 750,000 decoded bytes), forwarded to the configured provider, and dropped. It is not
  written to the database, to disk, to a bucket or to any log. The **image** is never stored.
  The **transcription text** is returned to the device and is kept server-side in two places,
  both in `idempotency_keys`, both per account and both deleted with the account: for 15 minutes
  under scope `recognition-read` (keyed by a keyed digest of the picture, so the same picture is
  not sent to the provider twice — `docs/operations/recognition-cost.md` §7), and, when the
  student submits a written answer, inside the reading receipt (`practice-recognition`).
- **The provider.** By default `https://api.openai.com/v1/responses` (configurable with
  `PRI_HANDWRITING_ENDPOINT`). Every request sets `store: false`
  (`server/platform/handwritingProvider.js`, `server/platform/workingProvider.js`).
  **What `store: false` does and does not mean:** it tells the Responses API not to keep the
  response object for later retrieval. It is *not* a zero-data-retention agreement: under the
  provider's standard API terms, inputs may be retained for a limited period (OpenAI states up to
  30 days) for abuse and misuse monitoring, and are not used for training by default (OpenAI,
  "Data controls in the OpenAI platform",
  https://developers.openai.com/api/docs/guides/your-data, retrieved 2026-11-02). No
  zero-data-retention arrangement is recorded for this deployment; if one is made, this section
  and the notice must say so. Earlier code comments said "nothing is retained by the provider";
  that overstated it and has been corrected.
- **Turning the setting off** stops the next request; nothing already sent can be recalled from
  the provider by Pri.

### Wording audit (V1 blocker #10)

Every in-app and legal sentence that claimed or implied handwriting never leaves the device, and
what was done:

| Where | Before | Now |
| --- | --- | --- |
| `strings.en.js` `app.dataStaysHere` (account menu) | "All data stays on this device — private by design." | Stored on this device; nothing sent unless a cloud account or server reading is switched on. |
| `strings.en.js` `login.heroPrivacy` | "…profiles, progress and handwriting stay on this device…" | Stored on this device; handwriting read on a server only if switched on. |
| `strings.en.js` `login.point4` | "…stays on this device unless you choose cloud sync" | "…unless you choose cloud sync or server reading". |
| `strings.en.js` `settings.cloudHandwritingCopy` | Did not say where the picture goes or what is kept. | Names the outside reading service, that Pri keeps no copy, and that the service may hold it briefly. |
| `docs/legal/privacy.md` handwriting/photo paragraph | "…is not kept after that, not used to train anyone's model" | Pri keeps no copy; the provider may for a limited period under its own policy. |
| `docs/legal/privacy.md` working-check paragraph | "…is not kept afterwards" | Same correction. |
| `docs/legal/privacy.md` Children | "does not ask for or record a parent's consent" (false since #210) | Describes the shipped confirmation flow and says plainly it is not verifiable parental consent. |
| `docs/legal/privacy.md` How long we keep it | "When you delete your account, we delete your data." | Immediate deletion, plus the three unlinked retentions above. |
| `docs/legal/README.md` | "Handwriting strokes are not uploaded by the shipped app." | Strokes stay; an opt-in raster/photo is sent. |
| `server/platform/handwritingProvider.js` header | "Nothing is retained by the provider (`store: false`)" | States what `store: false` does and does not do. |

Hindi counterparts (`strings.hi.js`, `privacy.hi.md`) were changed with them. Sentences that
remain and are accurate: `login.authFoot` (nothing leaves without a cloud account — server reading
requires one), `settings.accountsValue`, `settings.cloudOffFor`, `settings.handwritingBrowser`
("corrections stay local" — they do), `client/src/native/photo.js` (the on-device OCR path).

---

## 4a. AI feedback on a marked answer (the AI line check; off unless the server switch is on, Australian edition only)

Owner decisions 26 and 27 November and 1 December 2026 (ADR-0001 amendment 2026-12-01). When it is on, after a practice or task answer is submitted and marked, the app asks
`POST /v1/practice/:id/feedback` and the server sends the AI provider (OpenAI, the same provider and key as handwriting reading):

- **What leaves the server:** the question's text; the lines of the student's working (typed, or the text the reader read; never an image or a photo); the engine's verdict on
  each line (ticked, crossed, open) and its short reason; the question's worked solution and its answer (as a reference for checking); the engine's mark-allocation rows
  and totals. **Never:** a name, an email, an account, device or session identifier, a timestamp, an image, the student's history.
- **How:** `store: false` (not zero retention: the provider's own API terms apply, section 4), a strict JSON-schema answer, a timeout, the deployment's paid-call ceiling plus a
  per-account and a deployment daily limit for this feature (no default: unset means the feature does not run). No student content is written to logs or metrics
  (counts and latencies only).
- **When never:** Rush, Match, the placement check or review (sealed contexts); a question not yet marked; the India edition; with the switch off. Those requests are 404.
- **What is stored:** the guarded result (the AI's short comments, the page note, the mark sentences, the verified fix steps), with the attempt, in `idempotency_keys` under the
  scope `practice-ai-feedback`, owned by the account (`account_id ... ON DELETE CASCADE`). It is therefore **deleted with the account** (deletion is the cascade of section 2),
  **listed and its body exported** by `GET /v1/account/export` (`receipts`; `EXPORT_BODY_SCOPES` in `accounts.js`), and removed by housekeeping when it expires (the same age as
  the attempt's own reply). A failed attempt stores `{ "status": "none" }` for ten minutes so a failing provider is not re-asked on every page open.
- **Tests:** `server/test/ai-line-check-http-check.mjs` (stored with the attempt, in the export, gone after `deleteAccountRows`, owner only, 404 when sealed or off).
- **Marks:** never set or read by it. The reply to the submit is the engine's, identical with the feature on and off, and carries one flag.

## 5. Under-18 accounts

**Unconfirmed or withdrawn child accounts are erased (decision D18, provisional; counsel sets the
period).** `server/platform/childErasure.js`, run by housekeeping every six hours:

- **Who:** only a student account recorded as a child (`accounts.age_basis = 'child'`). Never
  confirmed counts from the account's creation (a re-request does not restart the clock; an account a guardian once confirmed, recorded as a `guardian.confirm` audit row, is never "never confirmed", even after a renewal clears `confirmed_at`);
  withdrawn counts from the withdrawal. An adult, a `legacy` account, an account with no age on
  record, a staff account, and a child whose guardian confirmed an older notice (renewal pending)
  are never selected.
- **When:** 30 days (`UNCONSENTED_CHILD_RETENTION_MS`), then a 7-day grace
  (`ERASURE_GRACE_MS`) between the soft delete and the erasure. The automatic rule acts only with
  `PRI_CHILD_ERASURE=enforce`; the default reports how many accounts it would schedule.
- **A guardian's request**, without the child's login: the withdrawal email carries a second link
  (`/account-action#action=guardian-erase`, the same bearer). Only that credential erases, and only the one issued for the current confirmation: a consent link (which a child's session can send to any address) or a superseded guardian's credential cannot.
  It is honoured in either mode. A parent who approves by email code is now sent the withdrawal
  credential as well (it used to go only to a parent who approved by link).
- **Trail:** `account.erasure.scheduled` (reason, erase-after date), `guardian.erase-request`
  (which bearer), `account.erase` (reason). No email, name or free text.
- **Enforced by:** `server/test/child-erasure-check.mjs` (SQLite and Postgres as `pri_server`) and
  `client/test/account-action-guardian-erase-check.mjs`.

The confirmation shows only that someone with access to the guardian's mailbox followed a link
(`guardian_consents.method = 'guardian-email-confirmation'`). It is not verifiable parental consent
under DPDP Rule 10 (commencing 14 May 2027) and must not be described as such. The consent notice
version was bumped to `2026-10-02` with this change, so consents given against the earlier notice
are distinguishable.

**Notice-version policy.** `guardian_consents.notice_version` records which notice a guardian
confirmed against, and since #622 it **is** a gate: `requireGuardianConsent` accepts a confirmation
only when its `notice_version` is in `ACCEPTED_CONSENT_NOTICE_VERSIONS` (`guardianConsent.js`;
today `2026-10-19` and the current `2026-10-22`). A confirmation given under an older version reads
as pending, and the learner asks again through the ordinary request flow; confirmation can never
clear a withdrawal. A version is added to the accepted list only when the change since it does not
alter what a guardian agreed to. The 2 November 2026 change to `signup.noticeWithdraw` (it now says
withdrawal stops marking, reading, exams and sync, not only sync) describes the existing behaviour
more completely and adds no processing, so the version was not bumped and no re-consent is asked.

**The parent weekly report is off (owner default D22).** Nothing below happens unless the deployment sets `PRI_PARENT_REPORT=on`, which waits for counsel's review of email about minors (`docs/privacy/parent-report-counsel-review.md`); until then its two tables exist and stay empty, and the published privacy notice and store disclosures do not describe it. When it is turned on, it is a separate consent, not a notice change. Emailing a child's
weekly summary is a new purpose, so it is not folded into the account notice: the guardian
confirms it separately, by following a link in an email that describes exactly what the report
contains (`parentReport.js parentReportConfirmMessage`), and nothing is sent before that. For an
under-18 account the only address that can be linked is the guardian whose account consent is
`given` (`recipientDecision`), and it is re-checked when the link is confirmed and before every
send; a withdrawal of the account consent stops the report link for good (`stopped_by =
'consent'`), and re-linking needs a fresh confirmation. Every report carries a one-click
unsubscribe (RFC 8058) that needs no sign-in. The report is data-minimised: chapter names,
counts and percentages, no question text, answers, ink, photos or the child's name.

---

## 6. Residual risks and open items

- **Real email delivery** (verification, reset, guardian) is not proven: the journey reads the
  outbox, which is exactly what the delivery worker sends, but no message reaches a real inbox in
  CI. `BLOCKED_EXTERNAL` (email provider credentials and a live deployment).
- **Legal review** of this document, the periods marked *proposed*, and both language versions of
  the notice: `BLOCKED_EXTERNAL`.
- **No automated purge** for retained billing ledger, issue reports or audit log rows.
- **Teacher deletion** removes the teacher's classes and, with them, their students' submissions
  and feedback in those classes. Students keep their own synced learning data.
- **Apple subscriptions** are not cancelled by deletion (the server cannot); the deletion UI and
  the public deletion page tell the student to cancel in Apple ID settings
  (`cloudSecurity.appleSubscriptionNote`, `deleteRequest.device`).
- **Phone-only accounts** (synthetic `@phone.invalid` address) cannot use the public email page;
  they delete in-app with a code to their phone. There is no signed-out path for them yet
  (an SMS variant of `/delete-request` is a candidate follow-up). SMS is off at launch (owner
  decision D3), so no such account can be created in the first release.
- **Coded crash reports** (`POST /v1/telemetry/error`) are `client-error` rows under the 90-day
  telemetry retention; they are forwarded to Sentry only if `PRI_SENTRY_DSN` is set, which it is
  not at launch.
- **Provider-side retention** of cloud-handwriting inputs is governed by the provider, not Pri.
- **Backups** retain deleted data until they age out; the period is per deployment.
