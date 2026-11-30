# Pri Learning V1 — threat model

Status: engineering threat model for V1 release blocker #14 ("Final security acceptance",
`docs/release/PRI_V1_RELEASE_SCOPE.md`). It describes the `/v1` server as it exists on `main`
together with the runtime decided in `docs/architecture/adr-0001-online-first-runtime.md`
(Railway + Supabase Postgres in Mumbai + OpenAI). It is evidence for review, not a claim that the
product is secure: no external penetration test, legal/privacy sign-off or production configuration
review is represented here.

Companion documents:

- `docs/security/route-inventory.json` — every `/v1` route with its authentication, roles,
  ownership rule, rate limit, CSRF/origin treatment and body limits (machine-checked).
- `docs/security/acceptance.md` — the automated suite, what it proves and what it does not.
- `docs/security/accepted-risks.md` — dependency audit result and residual risks awaiting owner
  acceptance.

## 1. System boundary

```
iPad (WKWebView shell, native cookie jar)  ─┐
Browser (built client, same origin)        ─┼─ HTTPS ─ Railway edge ─ /v1 Express app ─┬─ Postgres (Supabase, pri_server role)
Payment providers (Razorpay / App Store)   ─┘   webhooks (signed)                      ├─ OpenAI (handwriting, working check)
                                                                                         └─ Resend (verification / reset / guardian mail)
Guardian (email link only, no account)
```

Trust boundaries: (1) the internet → the `/v1` app; (2) the app → Postgres; (3) the app → paid
providers (outbound, key-bearing); (4) payment providers → the app (inbound webhooks); (5) the
guardian's mailbox → the app (bearer links).

## 2. Assets

| Asset | Why it matters | Where it lives |
|---|---|---|
| Accounts and sessions | Takeover gives a child's learning record, billing and class access | `accounts`, `account_sessions` (token stored as SHA-256 only), cookies `pri_cloud_session` (HttpOnly) + `pri_csrf` |
| Student learning data (minors, DPDP Act) | Personal data of children; cross-account read is release-blocking (ADR-0001) | `learning_events`, `sync_entities`, exports |
| Handwriting images | Biometric-adjacent child data; must stay answer-blind | Transit only: `/v1/handwriting/transcribe` → provider with `store: false`; never persisted server-side |
| Payment and entitlement state | Fraudulent Premium, refunds, cancellation abuse | `entitlement_snapshots`, `billing_*`; provider webhooks |
| Exam / marking integrity | A model output must never turn a wrong answer right | Deterministic marker on the client; `/v1/working/check` returns hints, not marks |
| Teacher / guardian access | Teachers see rosters and aggregate progress; guardians control consent | `classes`, `class_members`, `assignment_*`, `guardian_consents` |
| Provider secrets | OpenAI, Razorpay, Resend, Supabase service credentials, CSRF/delivery keys | Railway environment only (ADR-0001 §7) |
| Content authority | Published curriculum content reaches every student | `content_revisions` with independent review |

## 3. Actors

Anonymous internet client (including a guest-trial visitor with a sealed anonymous token, ADR-0003); signed-in student (adult, or child with pending/given/withdrawn guardian
consent); teacher; support; admin; guardian (bearer link, no session); payment provider; a
compromised or malicious paid AI provider; a script holding a stolen session cookie.

## 4. Threats and controls

| # | Threat | Control | Automated evidence |
|---|---|---|---|
| T1 | Unauthenticated access to account-scoped routes | `requireSession` on every account-scoped route; session token looked up by hash, `revoked_at IS NULL`, `expires_at > now`, account not deleted | `security-acceptance-check` A1 (no / forged / oversized cookie on all session routes); `route-inventory-check` (guard really mounted) |
| T2 | Stolen / stale session reuse | Server-side revocation on logout, per-device revoke, sign-out-everywhere (`POST /v1/account/logout-all`), password change (rotates all), password reset (revokes all), deletion; 30-day sliding expiry | `security-acceptance-check` B |
| T3 | Broken object-level authorization (BOLA / IDOR) | No account id is ever taken from the request for self-scoped data; class/assignment routes check ownership or active membership and answer 404 otherwise; session ids revoked only within the account; sync device bound to the session; idempotency keys scoped per account | `security-acceptance-check` C; `platform-sync-pagination-check` |
| T4 | Privilege escalation (wrong role) | `requireRole` gates; role read from the account row on every request; `__proto__`/extra fields ignored; teacher role only via single-use invite | `security-acceptance-check` A2 (every role against every gate that excludes it), D (prototype pollution) |
| T5 | Unverified-email abuse (filling an account it may not own, paid features) | `requireVerifiedEmail` on sync push, class create/join, checkout, handwriting, working | `security-acceptance-check` A3; `verification-enforcement-check` |
| T6 | Child data leaving without guardian consent | `requireGuardianConsent` on sync, billing, handwriting, working (fail-closed) | `security-acceptance-check` A4; `guardian-consent-*` checks |
| T7 | CSRF on cookie-authenticated mutations | Double-submit HMAC token bound to the session + `Origin` must equal `PRI_PUBLIC_ORIGIN` in production; native exception only without browser Fetch-Metadata; SameSite=Lax | `security-acceptance-check` A5 (missing/wrong/cross-session on every mutation); `security-production-mode-check` (foreign, look-alike, downgraded, null, missing Origin on every mutation); `native-origin-csrf-check` |
| T8 | Cross-origin reads | No CORS policy is ever emitted | `security-production-mode-check` (preflight + credentialed request on every route) |
| T9 | Credential stuffing / brute force | Login 12/15 min per IP + per-email lockout (10 failures); bcrypt cost 12 with equal-cost dummy compare; 256-bit one-time tokens | `abuse-limits-check`; `login-lockout-check` |
| T10 | Mail bombing / enumeration via reset and verification | Reset request answers `ok` for every address; 6/h per IP **and 3/h per mailbox**; verification resend 5/h per account and replaces the pending mail | `abuse-limits-check` |
| T11 | Paid AI cost abuse | Per-account limits (240/h handwriting, 120/h working) + one deployment-wide paid-call ceiling, required whenever a key is set. **Per region (plan H7):** each regional edition is its own deployment with its own ceiling; it is required with no default in every edition (a Prithagoras deployment with a key and no ceiling refuses to start), a refusal never falls back to another region's key or model, every unit spent, refused or refunded is counted under the edition, and `PAID_CEILING_HIGH` names the edition and region. One region's abuse exhausts only its own ceiling, but while both deployments hold the same provider key (a separate Australian key is the owner's, with H1) they still share the provider's own rate limit and bill. No residency claim is made for model processing (`docs/operations/ai-budgets-per-region.md`) | `abuse-limits-check`; `spend-ceiling-check`; `edition-ai-budgets-check`; `residency-claims-check` |
| T12 | Injection (SQL) | Every request value is a bound parameter; the only SQL interpolations are reviewed constant fragments | `sql-parameterisation-check` (static); `security-acceptance-check` D (SQL-ish logins, names, join codes, admin search, sync cursors) |
| T13 | Malformed / hostile input crashing handlers | 1 MiB transport cap; coded 400 `MALFORMED_JSON`, 413 `REQUEST_BODY_TOO_LARGE`; NUL refused with 400 `INVALID_TEXT`; cursors clamped | `security-acceptance-check` D; `request-size-contract-check` |
| T14 | Prototype pollution | JSON.parse own-property semantics; handlers copy allow-listed fields; plain-object checks | `security-acceptance-check` D asserts `Object.prototype` untouched and role unchanged |
| T15 | Open redirect / phishing | No route redirects; static hosting never redirects off-site | `security-acceptance-check` E; `security-production-mode-check` |
| T16 | Secret disclosure (responses, logs, repository, shipped bundles) | Secrets only in environment; health exposes booleans only; error bodies are `{code, message}`; request log is method/path/status/latency; provider error bodies are never relayed; repository + iOS bundle + built client scanned | `security-acceptance-check` F (hostile provider echoes the bearer; nothing reaches the client or the log); `tools/secret-scan.mjs` in CI |
| T17 | Forged payment events | Webhooks verified by provider signature inside the apply transaction; restore/transaction results must bind to the session account | `razorpay-billing-check`, `apple-billing-check`, `billing-webhook-router-check` |
| T18 | Content tampering | Support drafts, an independent reviewer approves, only admin publishes/rolls back | `content-review-contract-check`; `security-acceptance-check` C |
| T19 | Clickjacking / script injection in the client; a same-origin child frame reaching the parent's native bridge (`parent.webkit.messageHandlers.*`, #260) | Enforced CSP (`script-src 'self'`, `frame-ancestors 'none'`, `frame-src 'none'`, `object-src 'none'`) on the server and in both native shells, X-Frame-Options DENY, HSTS in production. On iOS, WKWebView does not apply `frame-src 'none'` to an `about:srcdoc` child, and a call a child makes on the parent's handler object is attributed to the main frame, so `WebShell` cancels every non-main-frame navigation: no child document loads at all. | `security-headers-check` (incl. real-browser CSP run); `security-production-mode-check`; `native-shell-csp-check` (pins the subframe-navigation guard in both packages); iOS `--bridge-selfcheck` (debug builds) gates `subframeRefused` / `subframeReachThroughRefused` / `subframeHasNoHost` and logs `info subframeBlockedByCsp` |
| T20 | Vulnerable dependencies | `npm audit --omit=dev` floor fails CI on any runtime advisory | `tools/runtime-audit-floor.mjs` (client + server jobs) |
| T21 | Answer leakage to the handwriting model | Transcription requests carry the ink image and at most a bare list of single symbols from the PUBLIC stem (ADR-0001 §6, 2026-11-18); never the expected answer, solution, marks, numbers or stem text | `handwriting-transcription-check` |
| T22 | Staff account compromise (phished or reused admin/support password) | TOTP second factor (RFC 6238, `node:crypto`) for `admin` and `support`: an unenrolled staff account reaches only `/me`, logout-all and the enrolment routes; a session must present a code before any staff route answers; role promotion and Premium grant need one presented within 15 minutes; secrets encrypted at rest under `PRI_MFA_KEY`, recovery codes hashed, each TOTP step accepted once; reset only by operator CLI | `mfa-check`; `route-inventory-check` (every staff-only route carries `mfa`) |
| T23 | A long-lived or copied session kept alive by replay | Absolute lifetime `PRI_SESSION_MAX_AGE_DAYS` (default 90) on top of the 30-day slide; admin/support idle limit 12 hours; a session past either is revoked, not merely refused | `security-hardening-check` M1; `mfa-check` |
| T24 | A child's account created by an identity provider sign-in with nobody asked | A NEW account via Google/Apple must declare age like the form (428 `CONSENT_DECLARATION_REQUIRED`, nonce unspent so the client can retry); a child must name a guardian (not their own address) and gets the same consent row and email as registration; existing accounts sign in unchanged | `oidc-consent-check` |
| T25 | A guardian who cannot withdraw because the emailed link died | Separate long-lived `guardian-withdraw` bearer issued on confirmation, exempt from housekeeping, permission-reducing only, revoked by use; email copy states both windows accurately | `security-hardening-check` H2; `guardian-consent-lifecycle-check` |
| T26 | Storage exhaustion by one account (runaway or hostile device) | Per-account quota on stored sync rows and bytes (`PRI_SYNC_MAX_BYTES_PER_ACCOUNT`, `PRI_SYNC_MAX_EVENTS`), checked inside the push transaction before any write; 413 `SYNC_QUOTA_EXCEEDED` with the figures | `security-hardening-check` M4 |
| T27 | A handler bug reading or writing another account's rows | Defence in depth under the handlers' own filters: every pri table fails closed without a declared `pri.scope`; inside `transaction({ accountScope })` RESTRICTIVE policies on the 19 account-owned tables hide every other account's row and refuse writes for it (`42501`). Since 2026-10-19 the 15 account-bearing shared tables carry the same policy; tables with no account column, system-scope handlers and a compromised `pri_server` credential are **not** covered (§7) | `rls-account-coverage-check`; `rls-fail-closed-check` (Postgres: unscoped sees nothing; per owned table read/update/delete/re-home/insert across accounts refused; shared-table behaviour pinned); `security-hardening-check` M5; `postgres-schema-live-check` / `postgres-schema-mutation-check` |
| T28 | Audit trail tampering through the server's database role | No server code updates or deletes `audit_log`; on Postgres `pri_server` has no UPDATE/DELETE on it | `security-hardening-check` M5; `postgres-schema-live-check` |
| T29 | Weak or silently truncated passwords | ≥10 characters, ≤72 bytes (bcrypt truncation → `PASSWORD_TOO_LONG`), bundled top-1000 list with digit/punctuation stems (`PASSWORD_TOO_COMMON`) at registration, reset and change | `security-hardening-check` M6 |
| T30 | Reconnaissance from the public liveness endpoint | Anonymous `/v1/health` carries ok, release identity, schema versions, engine, reachability and the two quota limits only; provider configuration flags, backlog counts and housekeeping go to `PRI_METRICS_TOKEN` holders and `/v1/admin/health` | `security-hardening-check` L3; `production-runtime-image-check` |
| T31 | Stored assignment or feedback JSON carrying unvalidated content to children | Assignment PATCH runs the same curriculum validator as POST; teacher feedback is a closed schema (`note`, `nextSteps`, `grade`, `score`, `rubric[]`) with bounded text, unknown keys refused | `security-hardening-check` M2; `platform-http-journeys-check` |
| T32 | Clear class join codes read out of a database copy | Join codes stored only encrypted (AES-GCM under the delivery key, bound to the class id); legacy clear codes encrypted by housekeeping and on reveal | `security-hardening-check` L1; `security-acceptance-check` C |
| T33 | One edition's students served under the other's identity: a mis-set `PRI_EDITION`, a server shipping the other edition's client, or an app pointed at the other edition's server (ADR-0002) | The edition is **deployment identity, never tenant selection**: one deployment serves one edition, fixed at start from `PRI_EDITION`. An unknown value stops the process; so does a built client whose `features.json` names another edition, in every environment, and one that names none in production (`assertEditionAgreement`, before the database is opened). A client may declare its build's edition in `X-Pri-Edition`, which the server uses **only to refuse** (409 `EDITION_MISMATCH` on every `/v1` route except `/v1/health` and `/v1/ready`); no header, body field or query parameter selects an edition, its data, brand, currency or authorization. The header is self-declared, so it is a guard against an honest mismatched app, not an access control: a caller who omits it is served exactly as before, by this deployment's one edition, and data isolation between editions rests on separate deployments and databases (plan H2). Known limits: the native shells' own HTTP stacks do not send the header yet, so a native app is stopped by the client comparing `/v1/health`'s `edition` once per start, after the first paint, and a sign-in sent before that reply (or a start on which that one read fails) is not refused by the server; the staging-only `/v1/diag/client-ip` probe is mounted outside the router and is not refused; the web app's link pages (account action, guardian consent, deletion request, parent email) are refused by the server but show that page's own error, not the blocking screen. | `edition-agreement-check` (start-up matrix, real process exit, 409 on every route family, `edition` in a body or query changes no reply); `edition-client-check`; `verify-deployment.test` (`--edition`) |
| T34 | A payment event or purchase of one regional edition applied by the other's server (plan E5) | Each edition lists its payment providers (`client/edition.config.mjs` `billing`); a purchase, restore, cancel or webhook route of an unlisted provider answers 404 `BILLING_NOT_AVAILABLE_IN_EDITION` before the billing router's own session check, rate limit, adapter or verifier, signed or not, and is counted as rejected (the guardian-consent gate mounted in front runs first and refuses a child awaiting consent with its own code); in production the server refuses to start with an unlisted provider's variables or another edition's display currency. Data isolation between editions is otherwise separate deployments (plan H2) | `billing-edition-check` (SQLite and Postgres) |
| T35 | The guest trial (ADR-0003) used as an open marking oracle, a free paid-provider path, an account-data path, or a way around the signed-in rule that nothing is marked signed out | A guest is a sealed, expiring anonymous token (random id and two times) in an HttpOnly SameSite=Strict cookie scoped to `/v1/guest`; there is no account, session, child-data or learning row. Every state-changing guest route needs `X-Pri-Guest-CSRF`, an HMAC of that cookie's own token, besides the origin guard. At most 5 questions per token per day, 15 per address bucket (IPv6 collapsed to /64) across rotating tokens, 6 tokens minted per address per day, and for IPv6 also 60 questions and 24 tokens a day per /48 (a /56 or /48 holder cannot rotate /64 buckets past it); all counters are spent together or refunded, so an address or process refusal costs the visitor nothing; every counter name, the route limit's included, is keyed with the guest key (no unkeyed address hash is stored); a lost verdict can be re-fetched by the same token with the same answer for 2 minutes from one keyed right-or-wrong counter (no second marking), a process-wide daily ceiling (`PRI_GUEST_TRIAL=off` switches the feature off), a per-address route limit, one verdict per issued question, a minimum think time, and 3 retries of an unreadable entry. Typed and multiple-choice only: no handwriting, photo, tutor, premium or archive content is reachable; a guest token is no session and every account route answers it 401. The question travels as an encrypted ticket bound to the token; the answer key is released only with the verdict, after which the question is closed. Marking is the server's deterministic engine; nothing is marked on a device and signed-in rules are unchanged. Residual risk, named: a visitor who changes address (mobile data, a VPN) gets another 15 questions per address; the process ceiling is the backstop, and no CAPTCHA is used. | `guest-trial-check` (forgery, tamper, expiry, replay, CSRF, limit, rotation, /48 rotation, refusals that cost nothing, keyed route counter, lost-verdict re-fetch, ceiling, think time, no key before verdict, no account/paid route reachable, no rows written); `route-inventory-check`; `security-acceptance-check` |
| T36 | A confident or doubtful MISREAD of the student's handwriting turning into a verdict they never saw (owner decision 19 Nov 2026: the student no longer confirms the reading before marking; ADR-0001 amendment) | The server, not the client, enforces the reading floor in `POST /v1/practice/:id/submit` section 1b (`server/platform/readingFloor.js`): a line read below `PRI_HANDWRITING_CONFIDENCE_FLOOR` (never lowered), flagged uncertain or blank is excluded from step checking and from the final answer and returns as not read (no tick, no cross); an unreadable or absent final answer replies 200 `FINAL_ANSWER_UNREADABLE` and records no attempt, no receipt and no try. The attempt records `studentConfirmed: false`, the excluded line indexes and the reading used (reply, reading receipt, kept original, account export). The reader stays answer-blind and the engine alone decides. **Residual:** a misread at or above the floor can yield a verdict on a line the student did not preview; mitigated by an on-demand reading, one-tap correction and re-mark, and the measured reader error rate. | `reading-floor-check`, `reading-floor-http-check`, `provider-answer-blind-check` |

## 5. Findings fixed by this acceptance work

| Finding | Impact | Fix | Regression test |
|---|---|---|---|
| An admin reading `GET /v1/classes/<id>` for an id with no class crashed with a TypeError → 500 | Server error on a crafted id (availability, noisy alerts) | 404 `CLASS_NOT_FOUND` | `security-acceptance-check` C |
| NUL (`\u0000`) in any stored text (name, email, device id, class name, report note, telemetry surface, an id in the URL) reached Postgres, which refuses it → 500 on sign-up/sign-in/etc. on the production engine (SQLite stored it) | Any caller could make core routes fail on Postgres; inconsistent engines | `rejectUnsafeText` refuses NUL in the URL, query and JSON body with 400 `INVALID_TEXT` (sync push payloads and signed provider webhooks exempt — stored JSON-escaped, or never stored as text) | `security-acceptance-check` D (fails with 500 on Postgres without the fix) |
| Name clipping (`slice(0, 80)`) could cut an emoji in half, storing a lone surrogate (rewritten to U+FFFD by the driver) | Silent data corruption of student/guardian names | `clipText` never splits a surrogate pair; OIDC names cleaned with `storableText` | `security-acceptance-check` D |
| `GET /v1/sync/pull/99999999999999999999` (or `1e400`) reached Postgres as a bigint out of range → 500 | Crafted cursor forced a server error | Cursor clamped to the safe-integer range | `security-acceptance-check` C (Postgres) |
| Malformed or non-object JSON answered with an uncoded `{ error: "Something went wrong on the server." }` under a 400 | Clients could not distinguish a client mistake from a server fault | Coded `MALFORMED_JSON` (and other body-parser codes) | `security-acceptance-check` D |
| Password-reset mail was limited per IP only | A distributed caller could mail-bomb one student's inbox | Additional cap of 3 reset emails per mailbox per hour; caller sees an identical `ok` | `abuse-limits-check` |
| `GET /v1/account/export` had no rate limit | A stolen session could pull the full history repeatedly; one account could monopolise the database | 10 exports per account per hour | `route-inventory-check`, `abuse-limits-check` |

## 6. Findings closed by the hardening set (2026-10-02)

| Finding | Severity | Fix | Regression test |
|---|---|---|---|
| Google/Apple sign-in created a student with no `guardian_consents` row, which the consent gate reads as an adult | High | Age declaration required for a NEW identity account; child path writes the consent row and email exactly as registration; nonce unspent on refusal | `oidc-consent-check` |
| Guardian withdrawal link died: 1 h token, consumed, purged by housekeeping, while the email promised "at any time" | High | Separate long-lived `guardian-withdraw` credential, housekeeping-exempt, revoked on use; accurate email copy | `security-hardening-check` H2, `guardian-consent-lifecycle-check` |
| Admin/support had no second factor or step-up | High | TOTP enrolment/verification/step-up, enrolment-gated staff access, encrypted secrets, hashed recovery codes, CLI reset | `mfa-check` |
| No absolute session lifetime; staff sessions slid for 30 days | Medium | `PRI_SESSION_MAX_AGE_DAYS` cap; 12 h staff idle | `security-hardening-check` M1, `mfa-check` |
| Assignment PATCH stored unvalidated JSON; feedback was any object | Medium | Validator on PATCH; feedback schema | `security-hardening-check` M2 |
| Guardian email could equal the student's | Medium | `GUARDIAN_EMAIL_SAME_AS_STUDENT` on both registration paths | `security-hardening-check` M3, `oidc-consent-check` |
| No per-account sync quota | Medium | Rows + bytes quota, 413 with figures | `security-hardening-check` M4 |
| `audit_log` writable by the server role; no per-account RLS | Medium | UPDATE/DELETE revoked; restrictive account-scope policies + store plumbing | `security-hardening-check` M5, Postgres schema gates |
| Passwords >72 bytes silently truncated by bcrypt; common passwords accepted | Medium | `PASSWORD_TOO_LONG`, `PASSWORD_TOO_COMMON` | `security-hardening-check` M6 |
| Clear join code stored beside its hash | Low | Encrypted at rest | `security-hardening-check` L1 |
| `PRI_CSRF_SECRET` accepted at any length | Low | ≥32 characters in production | `security-hardening-check` L2 |
| Anonymous `/v1/health` listed configured providers and backlog counts | Low | Operator detail behind `PRI_METRICS_TOKEN` / admin health | `security-hardening-check` L3 |
| TOTP confirmation spent a step unconditionally: two sessions of one account confirming with one code at once were both accepted on Postgres (SERIALIZABLE retry re-ran the write), verifying two sessions by one step, writing two `mfa.enrol` audits and replacing the first session's recovery codes (#445) | High | Confirmation is the same compare-and-set as verification: only a still-pending enrolment of the secret that matched is confirmed, the loser writes nothing and gets `MFA_CODE_INVALID`; every spend (confirm and verify) is bound to the secret that matched | `mfa-check` forced and simultaneous two-session races on SQLite and Postgres |
| `/totp/enrol` read `confirmed_at`, then upserted `confirmed_at = NULL` unconditionally: a confirm from another session committing between the read and the write was overwritten, the factor reset to pending under the enrolling session's secret while the confirming session stayed verified against a factor no longer the account's | High | The upsert's `DO UPDATE … WHERE account_mfa.confirmed_at IS NULL` replaces only a pending row; no row written → 409 `MFA_ALREADY_ENROLLED`, no secret shown | `mfa-check` forced enrol-vs-confirm race on SQLite and Postgres |

## 7. Row-level security: exactly what is and is not covered (schema 12)

The handlers' own authorization — `WHERE account_id = ?` filters, role checks, class
membership checks — is the **primary** control on every table and every engine
(`security-acceptance-check` C proves it). Postgres row-level security
(`supabase/migrations/20261016000000_rls_fail_closed.sql`, schema 12) is defence in depth with
the precise scope below. `server/test/rls-fail-closed-check.mjs` pins each line on a live
Postgres as a `pri_server` member.

**How the scope is declared.** Every pri table carries a RESTRICTIVE `pri_scope_required` policy:
a statement sees and writes nothing unless `pri.scope` is `system` or `account`. The store
(`server/platform/store.js`) puts each of its own pooled sessions in `pri.scope = 'system'` once,
in `sessionSetup()`, before the session's first statement. A transaction opened with
`transaction({ accountScope })` declares `pri.scope = 'account'` and `pri.account_id` with
`SET LOCAL` in its `BEGIN`; every other transaction re-declares `system` the same way. `SET LOCAL`
reverts to the session's system scope at COMMIT/ROLLBACK, so one request's account never reaches
the next. The account id must match `^[A-Za-z0-9_.:-]{1,200}$` (server ids are `acct_<uuid>`) or
the transaction is refused (`STORE_ACCOUNT_SCOPE_INVALID`) before any SQL is sent.

- **Covered — fail closed for connections outside the store.** A `pri_server` connection that is
  not one of the store's sessions (psql with the role, a script, another service) declares no
  scope and sees no row of any pri table; its inserts fail `42501`. A misspelt or empty scope is
  the same as none.
- **Covered — account-owned tables in account scope.** The 19 tables with a `NOT NULL account_id`
  (`account_identities`, `account_sessions`, `account_tokens`, `auth_delivery_outbox`,
  `guardian_consents`, `account_phones`, `account_mfa`, `account_mfa_recovery_codes`,
  `entitlement_snapshots`, `entitlement_support_grants`, `billing_subscriptions`,
  `billing_trial_claims`, `billing_apple_accounts`, `billing_google_accounts`,
  `billing_google_purchases`, `idempotency_keys`, `learning_events`, `sync_entities`,
  `operational_events`): in an account-scope transaction another account's rows are invisible,
  updates and deletes reach none of them, re-homing an own row to another account fails `42501`,
  and **inserting a row for another account fails `42501`** — per table, whatever the SQL says.
  Today account scope is opened by sync push and pull, practice issue, recognize, recognition
  confirm, reveal and submit, the examination routes, and the recognition receipt.
- **Covered since 2026-10-19 — the account-bearing shared tables** (migration
  `20261019000000_rls_account_coverage.sql`, train-9 review P2 #3). The 15 tables that name an
  account but had no account policy — `accounts`, `classes`, `class_members`, `assignments`,
  `assignment_submissions`, `assignment_feedback`, `issue_reports`, `otp_challenges`, `audit_log`,
  `billing_payments`, `billing_events`, `billing_apple_signed_events`, `content_revisions`,
  `teacher_invites`, `feature_flags` — now carry the same RESTRICTIVE `pri_account_scope` policy:
  inside account scope only the caller's own rows (by each table's owner column or columns) are
  visible or writable; cross-account rows and ownerless rows are visible in system scope only.
  Cross-account relations (a student reading a class, a teacher a submission) are therefore
  system-scope paths, authorized in the handler. `rls-account-coverage-check` enumerates every
  account-bearing table from the catalogue and fails if one lacks the policy.
- **Not covered — tables with no account column.** `login_attempts` (keyed by an email hash),
  `oidc_nonces`, `platform_meta`, `rate_limits`, `sync_cursors`, `tutor_cache`,
  `billing_refunds` and `billing_google_notifications` (check `rls-account-coverage-check` for the
  current list) are readable and writable from account scope as from system scope; only grants
  limit them.
- **Not covered — system scope.** Every statement outside an account-scope transaction runs in
  system scope and sees every row. That includes **all authentication, session, MFA, OTP,
  guardian-consent, billing, entitlement, teacher/class, admin and housekeeping handlers**, and
  the session lookup that identifies the caller on every request. Their isolation rests entirely
  on server authorization in the handler.
- **Not a boundary against a compromised `pri_server` credential or server process.** `pri.scope`
  is an ordinary setting the connection declares for itself: anyone holding the `pri_server`
  login (or code execution in the server) can `SET pri.scope = 'system'` and read or write every
  row. It protects against handler bugs and against connections that forget to declare a scope,
  not against an attacker with the database credential. Credential secrecy (Railway sealed
  variables, `docs/architecture/adr-0001-online-first-runtime.md`) is that control.
- **Not covered — SQLite.** One process, one file; the scope is recorded but nothing enforces it.

**How this meets AGENTS.md's "Row-Level Security plus server authorization on every
client-reachable record".** Every pri table has RLS enabled and fails closed for an undeclared
scope, and server authorization covers every client-reachable record. Per-account *RLS* isolation
is narrower than that sentence might be read to say: it applies to the 19 account-owned tables and the 15
account-bearing shared tables, inside account-scope transactions only. The sentence is unchanged; this note records what it
means in the code today. Extending account scope to more handlers, or giving the shared tables
their own policies, is tracked as R-15 in `accepted-risks.md`.

**Teacher workspace (schema 18).** `assignment_handins`, `teacher_review_items` and `teacher_marks`
carry `pri_scope_required` + a RESTRICTIVE `pri_account_scope` policy on the student or teacher
column; `classroom.js` serves them in system scope behind server authorization, as the class
tables are (T3): the class must be the teacher's and not archived, the student an active member
of an undeleted account whose guardian-consent state allows the cloud, re-checked on every read
and write. Student work reaches a teacher only when the student hands in a finished,
server-marked paper for that teacher's assignment; notes, tutor/AI conversations, practice
working and pictures of handwriting are never read by that module. A TEACHER mark is a separate,
append-only row (pri_server holds INSERT/SELECT only) with who, when, criterion, the engine's mark
at the time and the row it supersedes, audited in `audit_log`; it never writes the exam result or
a graded-attempt event, and no model is consulted (`classroom-check`).

**Exam Desk attempts (schema 16, plan F4a).** `desk_attempts` is account-owned under the same
`pri_scope_required` + RESTRICTIVE `pri_account_scope` policies, and `desk.js` reads and writes it only
inside `transaction({ accountScope })`, keyed on (account, id, edition). Its notes are the student's
own account data, not marking input: nothing on the desk is marked, no handwriting is read, and
`desk-isolation-check` proves `desk.js` reaches none of the marking path (exams, practice, the
marker, content-seen, recognition, handwriting, the learning-event writer). The clock accepts only
an intent and a revision; the server stamps every time, so a device clock cannot extend or invent a
sitting. An imported prithagoras-web file is validated by the server against its own edition's
library and never carries its timer across (`desk-check`).

**Resource publishing (schema 17, plan F3).** `resource_revisions` and `resource_assets` are global tables under the
fail-closed `pri_scope_required` policy only; authorisation is the server's (`resourcePublishing.js`): a staff session,
role and MFA on every route, an admin plus a five-minute step-up for publish, withdraw and rollback, and the author of a
revision can never approve it (also a table CHECK). The write routes exist only while `PRI_RESOURCE_PUBLISHING=on`.
*Upload abuse:* no route carries more than the 1 MiB transport limit; a file arrives in 512 KiB parts and is assembled on
the server, which requires `%PDF-` at byte 0 (so an HTML/PDF polyglot is refused), `%%EOF` in the last KiB, no script,
launch action or embedded file, at most 25 MiB, and equal declared and computed length and sha256. No caller-supplied
name reaches storage: keys are server-made and pattern-checked. *Stored-file XSS:* files are never served from the app's
origin; students get a 5-minute signed URL that forces `attachment` and `application/pdf`, and the storage key never
leaves the server. *Rights:* a revision cannot leave draft without a rights basis; a hosted file whose source names NESA
needs a recorded permission reference; the software records permission and cannot obtain it. *Residency:* storage refuses
to start in a region outside the edition's own.

## 7a. Edition and region boundary (plan H2)

Each edition is its own deployment with its own database, storage, secrets and budgets (ADR-0002 §9). The boundary between them is separate infrastructure, not code inside one server: a cookie, token or idempotency key from one deployment is unknown to the other because the other has a different database and delivery key. Two controls hold it in software. `bindDatabaseEdition` (`server/platform/edition.js`) records the edition in `platform_meta` and stops a server pointed at the other edition's database before it listens. The edition is deployment identity (`PRI_EDITION`); a client-supplied edition is read only by the E2 middleware and only ever refuses. `server/test/region-isolation-check.mjs` proves both with two instances over separate databases, and a static scan of `server/`. Not covered by one server: secrets reused across the two deployments, and storage, backup and admin separation. Those are checked by hand in `docs/operations/region-isolation-verification.md`, which stays unverified until the Australian region exists.

## 7b. The anonymous public resource catalogue (plan F6a)

`GET /v1/public/resources` and `/v1/public/resources/:id` are the only routes of the resource library an anonymous caller can reach, and they ship dark: unless `PRI_PUBLIC_CATALOGUE=on` the router is not mounted and the server answers as it did before. What is public is exactly what the signed-in library already serves, in the same `resourcePublic` shape: rows in review state `published`, with an https external link, offered to **this server's** edition (`PRI_EDITION`, never a request field). A draft, a withdrawn row, a `hosted` row and the other edition's rows are never read by the query, and an id that is not served answers the same 404 as an unknown one. The reply carries no account data, no signed URL for a hosted file, and no review or edition internals; the route reads no cookie and sets none, so a session on the request changes nothing. It accepts no query, so there is no filter or search input to abuse. Cross-origin reads: `Access-Control-Allow-Origin` is sent only for an exact origin listed in `PRI_PUBLIC_CATALOGUE_ORIGINS` (https origins; a wildcard, path, credential or malformed entry stops the server at start-up), never with credentials, and GET/HEAD only. Abuse: a per-IP rate limit (300 list reads and 600 single reads an hour), `Cache-Control: public, max-age=300` with an ETag, at most 100 rows and 256 KB per reply. Residual risk: the catalogue is public by design, so a resource must not be `published` until its rights note and disclaimer are reviewed (plan F3's publishing states). Proven by `server/test/public-catalogue-check.mjs`.

## 7c. The AI line check: a second model-provider call (1 December 2026)

A new server-side call to the model provider, made AFTER a practice or task answer is marked, from `POST /v1/practice/:id/feedback`
(`server/platform/aiLineCheck/`). Off unless `PRI_FEATURE_AI_LINE_CHECK=1`; only the Prithagoras edition; 404 otherwise.

| Threat | Control |
|---|---|
| The model sets or changes a mark | The submit handler cannot reach the layer (a test pins that `practice.js` imports and calls nothing provider-facing); the reply is the engine's and is identical on and off (HTTP suite, and 2,400 corpus pages with hostile provider outputs). The feedback route only folds comments into the displayed report |
| The mark waits for, or is delayed by, the provider | The call is a follow-up request after the commit; a hanging provider is tested not to change the submit's latency; the follow-up has its own 25 s timeout and returns `none` |
| Prompt injection through the student's lines or the question | The text is JSON string data in the user message, never in the instructions; the answer is parsed against a strict closed schema (unknown verdicts, extra keys, unasked or repeated indices are discarded); no field can carry a mark; page text asking for marks is tested |
| A false or harmful sentence reaches a student | Every text field passes, sentence by sentence: the sanitiser (plain text, no links, markup, praise, hedges, marks, instructions except maths study advice with a maths verb); a content filter (insults, requests for personal details, selling, contact, health, legal, self-harm); the anti-hallucination guard (numbers and relations must be on the page, in the question, the worked solution or be engine values); and statement verification (maths a sentence states is evaluated by the engine in the page's context; a false statement, or one the engine cannot verify and the page does not contain, drops the sentence). Failure shows today's page |
| The model contradicts the engine | An AI "correct" the engine can refute (equalities, the function in force, assignments, the line above, the key, the worked solution) is dropped; a line the engine can prove becomes an engine tick with the engine's reason; an engine tick or cross is never overridden; an AI "incorrect" is advisory, never a cross |
| Cost or abuse | The deployment paid-call ceiling, a per-account daily limit and a deployment daily limit (both required, no default), one call per attempt (stored; concurrent requests share one call), a timeout |
| Data leaves the server | Section 4a of `docs/privacy/data-retention.md`: question text, worked solution and the student's lines only; no identifiers; `store:false`; not for sealed contexts; ADR-0001 amendment 2026-12-01 |
| Another account reads the feedback | The route is behind the student session and reads only this account's rows; another account gets 404 (tested) |
| Credentials | The provider key is read only from the server environment (the same variable as handwriting); never in the client, the repository, a log or a response |

## 8. Out of scope here

External penetration testing; Supabase project configuration (RLS on the hosted project, network
restrictions, backups) beyond the migration-text parity check; Railway edge/WAF configuration;
iOS binary hardening and App Store review; legal/DPDP sign-off; human review of guardian identity
(the guardian link establishes mailbox access only — see `server/platform/guardianConsent.js`).
