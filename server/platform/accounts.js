import { asyncHandler, asyncRouter } from './asyncRouter.js';
import { asStore, isDatabaseOverload, isUniqueViolation, sqliteHandle } from './store.js';
import bcrypt from 'bcryptjs';
import {
  REAUTH_FRESH_MS, clearSessionCookies, consumeRateLimit, createSession, freshProofAt, id, issueStepUp, opaqueToken, rateLimit,
  requireSession, sessionFromRequest, setSessionCookies, sha256
} from './security.js';
import { tagPolicy } from './routePolicy.js';
import { encryptDeliveryToken } from './deliveryCrypto.js';
import { verifyIdentityToken } from './oidc.js';
import { clearLoginFailures, loginLockStatus, recordLoginFailure } from './loginLockout.js';
import {
  acceptsCurrentNotice, ageDecision, confirmConsent, consentBlockerCode, consentState, recordConsentRequest, withdrawConsent
} from './guardianConsent.js';
import { consumeTeacherInvite, findLiveTeacherInvite } from './teacherInvites.js';
import { maybeBootstrapAdmin } from './bootstrapAdmin.js';
import { consumeOidcNonce } from './oidcNonce.js';
import { publicEntitlement } from './entitlements.js';
import { clipText } from './text.js';
import { createMfaRouter } from './mfa.js';
import { isCommonPassword } from './commonPasswords.js';
import { PHONE_ACCOUNT_EMAIL_DOMAIN, verifyReauthCode } from './otp.js';
import { maskPhone } from './otpCore.js';
import { ERASURE_REASONS, scheduleErasure } from './childErasure.js';
import { originalView } from './originalWork.js';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const TOKEN_MS = 1000 * 60 * 60;
/**
 * A guardian's withdrawal link must work for as long as the consent it ends.
 * The one-hour confirmation token is spent and purged; this separate bearer is
 * issued on confirmation, lives ten years (effectively the account's lifetime:
 * it goes with the account, housekeeping leaves it alone) and is revoked by the
 * withdrawal it performs. It can only ever reduce permission.
 */
export const WITHDRAW_CREDENTIAL_MS = 10 * 365 * 24 * 60 * 60 * 1000;
/** bcrypt reads at most 72 bytes; a longer password would silently be truncated. */
export const MAX_PASSWORD_BYTES = 72;
/**
 * Reset emails one mailbox may receive per hour, however many addresses ask.
 * The per-IP limit on the route bounds one caller; this bounds one victim, so a
 * botnet cannot turn the reset form into a mail bomb aimed at a student.
 */
export const RESET_MAILBOX_LIMIT = { limit: 3, windowMs: 60 * 60 * 1000 };
const BCRYPT_COST = 12;
// Compared against when no account (or no password) matches the submitted
// email, so an unknown address costs the same bcrypt work as a wrong password.
// Not a secret: nothing is ever authenticated against it.
const DUMMY_PASSWORD_HASH = '$2a$12$Vat.Y0eTJ6drWz5OyiVI1u8VH0sr/2wWJbDx2DmV44ZNEkyWFW0d2';

async function audit(db, actor, action, targetKind, targetId, metadata = {}, now = Date.now()) {
  await db.run('INSERT INTO audit_log(actor_account_id,action,target_kind,target_id,metadata_json,created_at) VALUES (?,?,?,?,?,?)', [actor, action, targetKind, targetId, JSON.stringify(metadata), now]);
}

function email(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized.length > 254 || !EMAIL.test(normalized)) return null;
  return normalized;
}

/**
 * Why a password is refused, or null. Length first (10 characters minimum,
 * 72 bytes maximum because bcrypt reads no further — a longer password would
 * be accepted and then silently matched on its first 72 bytes), then the
 * bundled common-password list.
 */
export function passwordProblem(value) {
  const text = String(value || '');
  if (text.length < 10) return { code: 'WEAK_PASSWORD', message: 'Password must be at least 10 characters.' };
  if (Buffer.byteLength(text, 'utf8') > MAX_PASSWORD_BYTES) return { code: 'PASSWORD_TOO_LONG', message: `Password must be at most ${MAX_PASSWORD_BYTES} bytes.` };
  if (isCommonPassword(text)) return { code: 'PASSWORD_TOO_COMMON', message: 'That password is on the list of most commonly guessed passwords. Choose something less predictable.' };
  return null;
}

function publicAccount(row) {
  // A session row is a JOIN of account_sessions and accounts, so its `id` is the
  // SESSION id; only `account_id` names the account. Account rows have `id` and
  // no `account_id`. Preferring account_id keeps /v1/account/me reporting a
  // stable account identity instead of one that changes with every sign-in.
  // An account that signed up by phone carries an undeliverable placeholder
  // address (otp.js); it is never shown as if it were the learner's email.
  const synthetic = String(row.email || '').endsWith('@phone.invalid');
  return {
    id: row.account_id || row.id,
    email: synthetic ? null : row.email,
    name: row.name,
    role: row.role,
    emailVerified: !!row.email_verified_at && !synthetic
  };
}

/** Enough for a student to recognise which mailbox was written to, no more. */
function maskEmail(value) {
  const text = String(value || '');
  const at = text.indexOf('@');
  if (at < 1) return null;
  return `${text[0]}${'•'.repeat(Math.max(1, at - 1))}${text.slice(at)}`;
}

function ensureDeliveryTable(db) {
  // SQLite builds its schema at boot; Postgres is migrated (supabase/migrations).
  const raw = sqliteHandle(db);
  if (!raw) return;
  raw.exec(`CREATE TABLE IF NOT EXISTS auth_delivery_outbox (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('verify-email','reset-password','guardian-consent','guardian-withdraw')),
    destination TEXT NOT NULL,
    token_id TEXT NOT NULL REFERENCES account_tokens(id) ON DELETE CASCADE,
    token_ciphertext TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    delivered_at INTEGER
  );`);
}

export async function queueAccountToken(db, accountId, destination, purpose, now = Date.now(), { ttlMs = TOKEN_MS } = {}) {
  // Only a one-way token hash is used for verification. The delivery worker gets
  // an AES-GCM envelope bound to this token id; raw tokens are never persisted.
  const raw = opaqueToken(32);
  const tokenId = id('tok');
  const ciphertext = encryptDeliveryToken(raw, `${accountId}:${purpose}:${tokenId}`);
  const expiresAt = now + ttlMs;
  await db.run(`INSERT INTO account_tokens(id, account_id, purpose, token_hash, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)`, [tokenId, accountId, purpose, sha256(raw), now, expiresAt]);
  await db.run(`INSERT INTO auth_delivery_outbox(id, account_id, kind, destination, token_id, token_ciphertext, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, [id('mail'), accountId, purpose, destination, tokenId, ciphertext, now]);
  return tokenId;
}

export async function invalidatePendingTokens(db, accountId, purpose, now = Date.now()) {
  await db.run('DELETE FROM auth_delivery_outbox WHERE account_id = ? AND kind = ? AND delivered_at IS NULL', [accountId, purpose]);
  await db.run(`UPDATE account_tokens SET consumed_at = ?
    WHERE account_id = ? AND purpose = ? AND consumed_at IS NULL`, [now, accountId, purpose]);
}

async function revokeSession(db, req, now = Date.now()) {
  const session = await sessionFromRequest(db, req, now);
  if (session) await db.run('UPDATE account_sessions SET revoked_at = ? WHERE id = ?', [now, session.id]);
}

/**
 * Spend a one-time token. The SELECT that found it ran before any await, so
 * a concurrent request may have found it too: only the request whose UPDATE
 * flips consumed_at owns it. The caller's transaction rolls back otherwise.
 */
async function spendToken(db, tokenId, now) {
  const info = await db.run('UPDATE account_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL', [now, tokenId]);
  if (info.changes !== 1) throw Object.assign(new Error('Token already used.'), { code: 'TOKEN_ALREADY_USED' });
}

function reauthError(code, message, status = 401) {
  return Object.assign(new Error(message), { code, status });
}

/**
 * Fresh proof of the account's own authentication method — a password, a
 * one-time code to its own address, or a fresh Apple/Google identity token —
 * for an action a long-lived session cookie must not be enough for: deleting
 * the account, or (POST /reauth) a sensitive read inside REAUTH_FRESH_MS.
 * `action` only changes the words of a refusal.
 */
export async function authorizeFreshProof(db, accountId, body = {}, identityVerifier = verifyIdentityToken, { action = 'deleting the account' } = {}) {
  db = asStore(db);
  const row = await db.get('SELECT password_hash FROM accounts WHERE id = ? AND deleted_at IS NULL', [accountId]);
  if (!row) throw reauthError('ACCOUNT_NOT_FOUND', 'Account not found.', 404);

  if (row.password_hash) {
    const password = String(body?.password || '');
    if (!password || !(await bcrypt.compare(password, row.password_hash))) {
      throw reauthError('REAUTH_REQUIRED', `Confirm your password before ${action}.`);
    }
    return { method: 'password' };
  }

  // An account made with a one-time code has neither a password nor a linked
  // provider: a fresh code sent to its own phone or email is its proof.
  if (body?.otpChallengeId != null || body?.otpCode != null) {
    if (await verifyReauthCode(db, accountId, { otpChallengeId: body.otpChallengeId, otpCode: body.otpCode })) return { method: 'otp' };
    throw reauthError('OTP_REAUTH_FAILED', 'That code is not right, or it has expired. Ask for a new one.');
  }

  const provider = String(body?.provider || '');
  if (!['google', 'apple'].includes(provider)) {
    throw reauthError('SOCIAL_REAUTH_REQUIRED', `Confirm your Apple or Google identity again before ${action}.`);
  }
  const idToken = String(body?.idToken || '');
  if (!idToken) throw reauthError('SOCIAL_REAUTH_REQUIRED', `A fresh identity token is required before ${action}.`);

  let identity;
  try {
    identity = await identityVerifier(provider, idToken, {
      nonce: body?.nonce == null ? null : String(body.nonce)
    });
  } catch (error) {
    if (error?.code === 'OIDC_PROVIDER_NOT_CONFIGURED') throw reauthError(error.code, error.message, 503);
    throw reauthError(error?.code || 'SOCIAL_REAUTH_FAILED', error?.message || 'Identity confirmation failed.');
  }
  const linked = await db.get(`SELECT 1 FROM account_identities
    WHERE provider=? AND provider_subject=? AND account_id=?`, [provider, identity.subject, accountId]);
  if (!linked) throw reauthError('SOCIAL_IDENTITY_MISMATCH', 'The confirmed identity is not linked to this Pri Learning account.');
  return { method: provider, subject: identity.subject };
}

/**
 * Destructive account deletion always requires fresh proof of the account's
 * authentication method. A long-lived session cookie is not enough on its own.
 */
export function authorizeAccountDeletion(db, accountId, body = {}, identityVerifier = verifyIdentityToken) {
  return authorizeFreshProof(db, accountId, body, identityVerifier, { action: 'deleting the account' });
}

/**
 * The proofs an account can offer, by the same rule authorizeFreshProof
 * applies: an account with a password proves itself with that password only;
 * one without may use a linked provider or a one-time code to its own address.
 */
export async function proofMethods(db, accountId) {
  db = asStore(db);
  const row = await db.get('SELECT password_hash FROM accounts WHERE id = ? AND deleted_at IS NULL', [accountId]);
  if (row?.password_hash) return ['password'];
  const linked = await db.all("SELECT provider FROM account_identities WHERE account_id = ? AND provider IN ('google','apple') ORDER BY provider", [accountId]);
  return [...linked.map(identity => identity.provider), 'otp'];
}

/**
 * The credential proven on this session inside `freshMs` (security.js
 * freshProofAt): the sign-in itself, or a step-up cookie POST /reauth issued to
 * this very session. Otherwise 401 REAUTH_REQUIRED naming the proofs this
 * account can offer, so the client asks for the right one. Mounted after
 * requireSession; tagged so the route inventory states where it stands.
 */
export function requireRecentAuth(db, { freshMs = REAUTH_FRESH_MS } = {}) {
  db = asStore(db);
  const window = Math.max(1000, Math.floor(Number(freshMs)));
  return tagPolicy(asyncHandler(async (req, res, next) => {
    const session = req.platformSession;
    if (!session) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in is required.' } });
    const at = freshProofAt(req, session, Date.now(), { freshMs: window });
    if (at) {
      req.platformFreshProofAt = at;
      return next();
    }
    const proofs = await proofMethods(db, session.account_id);
    res.set('Cache-Control', 'no-store');
    return res.status(401).json({ error: { code: 'REAUTH_REQUIRED', message: 'Confirm it is you before continuing.', proofs, freshMs: window } });
  }), { recentAuth: { freshMs: window } });
}

/**
 * The one deletion transaction, shared by DELETE /v1/account (a signed-in
 * session with fresh proof) and the public web request (POST
 * /v1/account/otp/delete-confirm, proof by a code sent to the account's own
 * address). Whatever the proof, the rows go the same way: the cascade in the
 * schema, the retained-but-unlinked rows in docs/privacy/data-retention.md §2,
 * and one personal-data-free audit receipt. `beforeDelete` is the billing hook
 * (cancel a charging web subscription first; refuse if the provider cannot).
 *
 * The scheduled erasure of a child's account (childErasure.js, decision D18)
 * runs through here too, with two options the request paths never pass:
 * `softDeletedBefore` deletes only an account that was soft-deleted at or
 * before that time and still exists (another pass may have erased it first),
 * and `receipt` names its own audit action and personal-data-free metadata.
 * Resolves true when the account row was deleted by this call.
 */
export async function deleteAccountRows(db, accountId, { beforeDelete = null, request = null, softDeletedBefore = null, receipt = null } = {}) {
  db = asStore(db);
  if (typeof beforeDelete === 'function') await beforeDelete({ accountId, request });
  let deleted = false;
  await db.transaction(async () => {
    if (softDeletedBefore != null) {
      const due = await db.get('SELECT id FROM accounts WHERE id = ? AND deleted_at IS NOT NULL AND deleted_at <= ?', [accountId, softDeletedBefore]);
      if (!due) return;
    }
    // Retained rows (docs/privacy/data-retention.md) lose the account link
    // through ON DELETE SET NULL. An issue report is kept for content
    // quality, so the free text a student typed into it goes first: after
    // deletion it is a category and a question id, nothing they wrote.
    await db.run("UPDATE issue_reports SET note = NULL, context_json = '{}' WHERE account_id = ?", [accountId]);
    deleted = (await db.run('DELETE FROM accounts WHERE id = ?', [accountId])).changes > 0;
    if (softDeletedBefore != null && !deleted) return;
    // A receipt with no personal data: an opaque id that no longer resolves.
    await audit(db, null, receipt?.action || 'account.delete', 'account', accountId, receipt?.metadata || {}, Date.now());
  });
  return deleted;
}

// ── What of idempotency_keys an account export carries (P2, train 9) ─────────
// The table is the account's server-side record of its exam papers, answers
// and results and its practice questions, gradings and handwriting-reading
// receipts, so it belongs in the export. Every row is listed (scope, key and
// timestamps), but a row's body is exported only for the scopes below; the
// request digest (a hash) never is.
//   · EXPORT_BODY_SCOPES — what the student wrote or was already shown: their
//     answer snapshots, results, gradings, reading transcripts, completions,
//     reveals, hint rungs, tries, issue replies, the daily counter and the
//     tutor policy's offers.
//   · SEALED_SCOPES — the escrowed question/paper holds the answers, worked
//     steps and marking criteria. Its body is exported only once the question
//     is resolved (its completion/result row exists for the same key); an
//     unresolved one is listed as withheld, so an export can never be used to
//     read the answer to a question that is still open.
//   · anything else (exam-layout's seed, sync-push / exam-create replay
//     caches, a scope added later) is internal machinery: listed, body
//     withheld. A new scope is withheld until someone decides otherwise here.
const EXPORT_BODY_SCOPES = new Set([
  'exam-answers', 'exam-result', 'practice-grade', 'practice-recognition', 'recognition-read', 'practice-completion',
  'practice-reveal', 'practice-hints', 'practice-tries', 'practice-issue', 'practice-prepared', 'practice-daily', 'practice-content',
  // The tutor policy's offers on an item (helpPlan.js): what the student was shown.
  'practice-help-plan',
  // The AI line check's feedback on a marked practice attempt (aiLineCheck/service.js): comments and a note the student was shown, stored with the attempt.
  'practice-ai-feedback',
  // Sitting an exam paper in the app (paperAttempts.js): what the sitting was, what the student wrote and the result.
  // None holds a key or a sample answer: those are read from the content files, never stored with the sitting.
  'paper-sitting', 'paper-answers', 'paper-result'
]);
const SEALED_SCOPES = { 'exam-paper': 'exam-result', 'practice-question': 'practice-completion' };

function exportReceipts(rows) {
  const present = new Set(rows.map(row => row.scope + '\u0000' + row.key));
  return rows.map(row => {
    const base = { scope: row.scope, key: row.key, createdAt: Number(row.created_at), expiresAt: Number(row.expires_at) };
    let withheld = null;
    if (SEALED_SCOPES[row.scope]) {
      if (!present.has(SEALED_SCOPES[row.scope] + '\u0000' + row.key)) withheld = 'unresolved-question';
    } else if (!EXPORT_BODY_SCOPES.has(row.scope)) withheld = 'internal';
    if (withheld) return { ...base, body: null, withheld };
    let body;
    try { body = JSON.parse(row.response_json); } catch { body = null; }
    return { ...base, body };
  });
}

export function createAccountRouter(db, { beforeDelete = null } = {}) {
  db = asStore(db);
  ensureDeliveryTable(db);
  const router = asyncRouter();

  router.post('/register', rateLimit(db, 'register', { limit: 8, windowMs: 60 * 60 * 1000 }), async (req, res, next) => {
    try {
      const em = email(req.body?.email);
      const name = clipText(String(req.body?.name || '').trim(), 80);
      const password = String(req.body?.password || '');
      const deviceId = String(req.body?.deviceId || 'web').slice(0, 160);
      if (!em || !name || String(password).length < 10) {
        return res.status(400).json({ error: { code: 'INVALID_ACCOUNT', message: 'Use a valid name, email and password of at least 10 characters.' } });
      }
      const weak = passwordProblem(password);
      if (weak) return res.status(400).json({ error: weak });
      // One shared age rule (guardianConsent.js ageDecision): an explicit
      // declaration, and a child names a guardian whose address is not the
      // student's own (GUARDIAN_EMAIL_SAME_AS_STUDENT).
      const decision = ageDecision({ ...(req.body || {}), studentEmail: em });
      if (!decision.ok) return res.status(400).json({ error: { code: decision.code, message: decision.message } });
      const { basis, guardian } = decision;

      const now = Date.now();
      const inviteCode = req.body?.teacherInviteCode == null ? '' : String(req.body.teacherInviteCode).trim().slice(0, 64);
      const inviteInvalid = () => res.status(400).json({ error: { code: 'TEACHER_INVITE_INVALID', message: 'Teacher invite code is invalid, expired or already used.' } });
      if (inviteCode && !(await findLiveTeacherInvite(db, inviteCode, now))) return inviteInvalid();
      const role = inviteCode ? 'teacher' : 'student';
      const accountId = id('acct');
      const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
      try {
        await db.transaction(async () => {
          await db.run(`INSERT INTO accounts(id,email,name,password_hash,role,age_basis,created_at,updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [accountId, em, name, passwordHash, role, basis, now, now]);
          await db.run(`INSERT INTO account_identities(provider,provider_subject,account_id,email_at_link,linked_at)
            VALUES ('password', ?, ?, ?, ?)`, [em, accountId, em, now]);
          await db.run(`INSERT INTO entitlement_snapshots(account_id,plan,status,provider,source_version,updated_at)
            VALUES (?, 'free', 'free', 'none', 0, ?)`, [accountId, now]);
          await queueAccountToken(db, accountId, em, 'verify-email', now);
          if (guardian) {
            const tokenId = await queueAccountToken(db, accountId, guardian.email, 'guardian-consent', now);
            await recordConsentRequest(db, { accountId, name: guardian.name, email: guardian.email, tokenHash: tokenId, now });
          }
          if (inviteCode) {
            if (!(await consumeTeacherInvite(db, inviteCode, accountId, now))) {
              throw Object.assign(new Error('Teacher invite code is invalid, expired or already used.'), { code: 'TEACHER_INVITE_INVALID' });
            }
            await audit(db, accountId, 'teacher-invite.redeem', 'account', accountId, { role }, now);
          }
        });
      } catch (err) {
        if (err?.code === 'TEACHER_INVITE_INVALID') return inviteInvalid();
        if (isUniqueViolation(err)) return res.status(409).json({ error: { code: 'EMAIL_EXISTS', message: 'An account already exists for this email.' } });
        throw err;
      }
      await createSession(db, res, accountId, deviceId, req.get('user-agent') || '', now);
      const row = await db.get('SELECT * FROM accounts WHERE id = ?', [accountId]);
      res.status(201).json({ account: publicAccount(row), verificationRequired: true });
    } catch (err) { next(err); }
  });

  router.post('/login', rateLimit(db, 'login', { limit: 12, windowMs: 15 * 60 * 1000 }), async (req, res, next) => {
    try {
      const em = email(req.body?.email);
      const password = String(req.body?.password || '');
      const submitted = String(req.body?.email || '').trim().toLowerCase().slice(0, 254);
      const now = Date.now();
      const lock = await loginLockStatus(db, submitted, now);
      if (lock.locked) {
        res.set('Retry-After', String(Math.max(1, Math.ceil(lock.retryAfterMs / 1000))));
        return res.status(429).json({ error: { code: 'ACCOUNT_LOCKED', message: 'Too many failed sign-in attempts. Try again later.' } });
      }
      const row = em ? await db.get(`SELECT * FROM accounts WHERE ${db.emailEquals('email')} AND deleted_at IS NULL`, [em]) : null;
      const matched = await bcrypt.compare(password, row?.password_hash || DUMMY_PASSWORD_HASH);
      if (!row || !row.password_hash || !matched) {
        await recordLoginFailure(db, submitted, now);
        return res.status(401).json({ error: { code: 'BAD_CREDENTIALS', message: 'Incorrect email or password.' } });
      }
      await clearLoginFailures(db, submitted);
      await maybeBootstrapAdmin(db, row.id, now);
      await createSession(db, res, row.id, String(req.body?.deviceId || 'web').slice(0, 160), req.get('user-agent') || '', now);
      const account = await db.get('SELECT * FROM accounts WHERE id = ?', [row.id]);
      res.json({ account: publicAccount(account) });
    } catch (err) { next(err); }
  });

  router.get('/me', requireSession(db), (req, res) => {
    setSessionCookies(res, req.platformSession.rawToken, Math.max(1000, req.platformSession.expires_at - Date.now()));
    res.json({ account: publicAccount(req.platformSession) });
  });

  router.post('/logout', async (req, res) => {
    await revokeSession(db, req);
    clearSessionCookies(res);
    res.json({ ok: true });
  });

  // Sign out everywhere: every live session of this account, on every device,
  // stops authenticating at once — including the one making the request. The
  // per-device route above revokes one; password change and reset revoke all
  // but are not something a student whose iPad was lost should have to invent.
  router.post('/logout-all', requireSession(db), rateLimit(db, 'logout-all', { limit: 10, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    // The session cookie is device-wide and can change hands between the panel
    // being drawn and the click (another local profile or tab signs in). The
    // client names the account it means; a session for any other account is
    // refused before anything is revoked, as DELETE /v1/account does (#521).
    // The id never selects what is revoked — only the session does.
    const named = req.body?.accountId;
    if (named != null && String(named) !== String(req.platformSession.account_id)) {
      return res.status(409).json({ error: { code: 'ACCOUNT_MISMATCH', message: 'The signed-in account is not the one this profile is linked to. Nothing was signed out.' } });
    }
    const info = await db.run('UPDATE account_sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL',
      [Date.now(), req.platformSession.account_id]);
    clearSessionCookies(res);
    res.json({ ok: true, revoked: info.changes });
  });

  router.post('/email/verification-request', requireSession(db), rateLimit(db, 'verify-email-request', { limit: 5, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    const account = await db.get('SELECT id,email,email_verified_at FROM accounts WHERE id = ? AND deleted_at IS NULL', [req.platformSession.account_id]);
    if (!account) return res.status(404).json({ error: { code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' } });
    if (account.email_verified_at) return res.json({ ok: true, alreadyVerified: true });
    const now = Date.now();
    await db.transaction(async () => {
      await invalidatePendingTokens(db, account.id, 'verify-email', now);
      await queueAccountToken(db, account.id, account.email, 'verify-email', now);
    });
    res.json({ ok: true, alreadyVerified: false });
  });

  router.post('/email/verify', rateLimit(db, 'verify-email', { limit: 20, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    const raw = String(req.body?.token || '');
    const now = Date.now();
    const token = raw ? await db.get(`SELECT * FROM account_tokens
      WHERE token_hash = ? AND purpose = 'verify-email' AND consumed_at IS NULL AND expires_at > ?`, [sha256(raw), now]) : null;
    // A spent link whose own account is verified answers "already verified",
    // not "invalid". Mail scanners (e.g. Microsoft Safe Links) routinely open
    // the link before the person does, so the person's click finds the token
    // consumed and the account verified. Only the holder of a real, consumed
    // verify-email token for a live, verified account gets this answer; a
    // random, expired-unused, wrong-purpose or deleted-account token still
    // gets the one TOKEN_INVALID, so it reveals nothing about other accounts.
    const alreadyVerified = async () => raw ? !!(await db.get(`SELECT 1 FROM account_tokens t
      JOIN accounts a ON a.id = t.account_id
      WHERE t.token_hash = ? AND t.purpose = 'verify-email' AND t.consumed_at IS NOT NULL
        AND a.email_verified_at IS NOT NULL AND a.deleted_at IS NULL`, [sha256(raw)])) : false;
    const invalid = () => res.status(400).json({ error: { code: 'TOKEN_INVALID', message: 'Verification link is invalid or expired.' } });
    if (!token) {
      if (await alreadyVerified()) return res.json({ ok: true, alreadyVerified: true });
      return invalid();
    }
    try {
      await db.transaction(async () => {
        await spendToken(db, token.id, now);
        await db.run('UPDATE accounts SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?', [now, now, token.account_id]);
        await db.run('DELETE FROM auth_delivery_outbox WHERE token_id = ?', [token.id]);
      });
    } catch (err) {
      if (err?.code === 'TOKEN_ALREADY_USED') {
        if (await alreadyVerified()) return res.json({ ok: true, alreadyVerified: true });
        return invalid();
      }
      throw err;
    }
    await maybeBootstrapAdmin(db, token.account_id, now);
    res.json({ ok: true, alreadyVerified: false });
  });

  // Guardian confirmation and withdrawal intentionally have different authority
  // windows. A confirmation can only elevate sync permission for one hour and is
  // single-use. Confirming issues the guardian a SEPARATE long-lived withdrawal
  // bearer (purpose 'guardian-withdraw', emailed to the same address): the
  // confirmation token is spent and purged within days, so it could never have
  // honoured "withdraw at any time". The withdrawal bearer can only ever reduce
  // permission, is revoked by the withdrawal it performs, goes with the account,
  // and housekeeping never purges it while it is live (housekeeping.js).
  router.post('/guardian/confirm', rateLimit(db, 'guardian-confirm', { limit: 20, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    // Checked before the token is spent, so a page showing an older notice
    // (a tab left open over a deploy) costs the guardian nothing: they reload
    // and the same link still works.
    if (!acceptsCurrentNotice(req.body)) {
      return res.status(400).json({ error: { code: 'GUARDIAN_NOTICE_REQUIRED', message: 'Read and accept the current notice first.' } });
    }
    const raw = String(req.body?.token || '');
    const now = Date.now();
    const token = raw ? await db.get(`SELECT * FROM account_tokens
      WHERE token_hash = ? AND purpose = 'guardian-consent' AND consumed_at IS NULL
        AND created_at > ?`, [sha256(raw), now - TOKEN_MS]) : null;
    if (!token) return res.status(400).json({ error: { code: 'TOKEN_INVALID', message: 'This confirmation link is invalid or has expired.' } });
    let confirmed = false;
    try {
      await db.transaction(async () => {
        await spendToken(db, token.id, now);
        await db.run('DELETE FROM auth_delivery_outbox WHERE token_id = ?', [token.id]);
        confirmed = await confirmConsent(db, token.account_id, req.body.noticeVersion, now);
        if (confirmed) {
          const consent = await db.get('SELECT guardian_email FROM guardian_consents WHERE account_id = ?', [token.account_id]);
          // One live withdrawal bearer per account: a re-confirmation (a new
          // consent ceremony) replaces the previous one.
          await invalidatePendingTokens(db, token.account_id, 'guardian-withdraw', now);
          await queueAccountToken(db, token.account_id, consent.guardian_email, 'guardian-withdraw', now, { ttlMs: WITHDRAW_CREDENTIAL_MS });
        }
      });
    } catch (err) {
      if (err?.code === 'TOKEN_ALREADY_USED') return res.status(400).json({ error: { code: 'TOKEN_INVALID', message: 'This confirmation link is invalid or has expired.' } });
      throw err;
    }
    res.json({ ok: true, confirmed });
  });

  router.post('/guardian/withdraw', rateLimit(db, 'guardian-withdraw', { limit: 20, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    const raw = String(req.body?.token || '');
    const now = Date.now();
    // Two bearers withdraw. The long-lived 'guardian-withdraw' credential, while
    // unrevoked and unexpired; and the confirmation link itself, whatever its
    // state (a parent who wants to say no to a pending request should not need a
    // second email, and after confirmation the same link keeps its
    // permission-reducing authority for as long as it survives housekeeping).
    // Purpose+hash prevent either crossing accounts or action types; the
    // account FK deletes both with the account.
    const token = raw ? await db.get(`SELECT * FROM account_tokens
      WHERE token_hash = ? AND (purpose = 'guardian-consent'
        OR (purpose = 'guardian-withdraw' AND consumed_at IS NULL AND expires_at > ?))`, [sha256(raw), now]) : null;
    if (!token) return res.status(400).json({ error: { code: 'TOKEN_INVALID', message: 'This withdrawal link is invalid.' } });
    let withdrawn = false;
    await db.transaction(async () => {
      withdrawn = await withdrawConsent(db, token.account_id, now);
      // Withdrawal is terminal for the ceremony, so its credential is spent with
      // it: the link cannot be replayed, and housekeeping may purge it.
      await invalidatePendingTokens(db, token.account_id, 'guardian-withdraw', now);
      await audit(db, null, 'guardian.withdraw', 'account', token.account_id, { via: token.purpose, withdrawn }, now);
    });
    res.json({ ok: true, withdrawn });
  });

  // A guardian asks for the child's account and its data to be erased, without
  // the child's login (decision D18). The same two bearers as a withdrawal (the
  // confirmation link, and the long-lived withdrawal credential), because this
  // is the furthest a withdrawal can go: consent is withdrawn and the account
  // soft-deleted in one transaction (no sign-in, no session, no link), and the
  // erasure itself runs ERASURE_GRACE_MS later (childErasure.js). Only an
  // account recorded as a child: a credential minted for a child must not
  // erase an account that has since been corrected to an adult's.
  router.post('/guardian/erase', rateLimit(db, 'guardian-erase', { limit: 20, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    const raw = String(req.body?.token || '');
    const now = Date.now();
    // Only the long-lived withdrawal credential, which is issued solely when
    // a guardian themself confirms, and only the one issued for the current
    // confirmation. A consent link is not enough: a child's own session can
    // send one to any address it types (otp.js /guardian/request), and a
    // link to a guardian since superseded must not erase (review of #736).
    const token = raw ? await db.get(`SELECT * FROM account_tokens
      WHERE token_hash = ? AND purpose = 'guardian-withdraw' AND consumed_at IS NULL AND expires_at > ?`, [sha256(raw), now]) : null;
    if (!token) return res.status(400).json({ error: { code: 'TOKEN_INVALID', message: 'This link is invalid.' } });
    const consentRow = await db.get('SELECT requested_at, confirmed_at FROM guardian_consents WHERE account_id = ?', [token.account_id]);
    if (!consentRow || consentRow.confirmed_at == null || Number(token.created_at) < Number(consentRow.confirmed_at)
      || Number(consentRow.requested_at) > Number(token.created_at)) {
      return res.status(400).json({ error: { code: 'TOKEN_INVALID', message: 'This link is invalid.' } });
    }
    const account = await db.get('SELECT age_basis, deleted_at FROM accounts WHERE id = ?', [token.account_id]);
    if (!account) return res.status(400).json({ error: { code: 'TOKEN_INVALID', message: 'This link is invalid.' } });
    // Already scheduled (a second click, or the retention rule got there
    // first): the same answer, nothing changes and nothing is rescheduled.
    if (account.deleted_at != null) return res.json({ ok: true, erasure: 'scheduled', alreadyScheduled: true });
    if (account.age_basis !== 'child') {
      return res.status(409).json({ error: { code: 'GUARDIAN_ERASURE_NOT_AVAILABLE', message: 'This account is not recorded as a child’s, so it cannot be erased from this link.' } });
    }
    // A charging web subscription is cancelled at the provider first, outside
    // the transaction, as every deletion does: the parent is not billed for an
    // account that can no longer be used. A provider that refuses stops the
    // request here, with nothing changed, as it stops a deletion.
    if (typeof beforeDelete === 'function') {
      try { await beforeDelete({ accountId: token.account_id, request: req }); }
      catch (error) {
        if (isDatabaseOverload(error) || !error?.status) throw error;
        return res.status(error.status).json({ error: { code: error.code || 'GUARDIAN_ERASURE_FAILED', message: error.message } });
      }
    }
    let outcome = null;
    await db.transaction(async () => {
      const withdrawn = await withdrawConsent(db, token.account_id, now);
      await invalidatePendingTokens(db, token.account_id, 'guardian-withdraw', now);
      outcome = await scheduleErasure(db, token.account_id, { reason: ERASURE_REASONS.guardianRequest, now });
      await audit(db, null, 'guardian.erase-request', 'account', token.account_id, { via: token.purpose, withdrawn, scheduled: outcome.scheduled }, now);
    });
    if (!outcome?.scheduled) return res.json({ ok: true, erasure: 'scheduled', alreadyScheduled: true });
    res.json({ ok: true, erasure: 'scheduled', eraseAfter: outcome.eraseAfter });
  });

  // One statement binds WHO this session is and WHETHER it may enter: the
  // account id, the consent state and `eligible` (no consent blocker and a
  // verified contact) are computed for the same session in the same reply.
  // The client's activation gate refuses to combine two separate replies
  // (/me, then this) because a second tab can change the device-wide cookie
  // between them, which would let account B's "not required" admit account A.
  router.get('/guardian/state', requireSession(db), async (req, res) => {
    const state = await consentState(db, req.platformSession.account_id);
    // The account row was read with the session a moment ago, in this request
    // (security.js joins accounts into the session lookup), so `eligible` and
    // `emailVerified` describe exactly the account this reply names — with no
    // second read.
    const account = req.platformSession;
    const blockerCode = consentBlockerCode(state);
    res.set('Cache-Control', 'no-store');
    res.json({
      accountId: String(req.platformSession.account_id),
      required: state.required,
      state: state.state,
      ageBasis: state.ageBasis,
      blockerCode,
      eligible: blockerCode === null && !!account?.email_verified_at,
      emailVerified: !!account?.email_verified_at,
      guardianEmail: state.row ? maskEmail(state.row.guardian_email) : null,
      noticeVersion: state.row?.notice_version || null,
      renewalRequired: !!state.renewal,
      method: state.row?.method || null
    });
  });

  router.post('/password/reset-request', rateLimit(db, 'reset-request', { limit: 6, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    const em = email(req.body?.email);
    const row = em ? await db.get(`SELECT id,email FROM accounts WHERE ${db.emailEquals('email')} AND deleted_at IS NULL`, [em]) : null;
    // Over the mailbox cap the answer is still a plain ok: what the caller sees
    // must not depend on whether the address exists or how often it was asked.
    const mailbox = row ? await consumeRateLimit(db, `reset-mailbox:${sha256(row.id).slice(0, 24)}`, RESET_MAILBOX_LIMIT) : null;
    if (row && mailbox.allowed) {
      const now = Date.now();
      await db.transaction(async () => {
        await invalidatePendingTokens(db, row.id, 'reset-password', now);
        await queueAccountToken(db, row.id, row.email, 'reset-password', now);
      });
    }
    res.json({ ok: true });
  });

  router.post('/password/reset', rateLimit(db, 'reset', { limit: 10, windowMs: 60 * 60 * 1000 }), async (req, res, next) => {
    try {
      const raw = String(req.body?.token || '');
      const password = String(req.body?.password || '');
      const weak = passwordProblem(password);
      if (weak) return res.status(400).json({ error: weak });
      const now = Date.now();
      const token = raw ? await db.get(`SELECT * FROM account_tokens
        WHERE token_hash = ? AND purpose = 'reset-password' AND consumed_at IS NULL AND expires_at > ?`, [sha256(raw), now]) : null;
      if (!token) return res.status(400).json({ error: { code: 'TOKEN_INVALID', message: 'Reset link is invalid or expired.' } });
      const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
      try {
        await db.transaction(async () => {
          // Spent first: of two concurrent resets with one link, exactly one
          // sets the password; the other changes nothing.
          await spendToken(db, token.id, now);
          await db.run('UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?', [passwordHash, now, token.account_id]);
          await db.run('UPDATE account_sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL', [now, token.account_id]);
          await db.run('DELETE FROM auth_delivery_outbox WHERE token_id = ?', [token.id]);
        });
      } catch (err) {
        if (err?.code === 'TOKEN_ALREADY_USED') return res.status(400).json({ error: { code: 'TOKEN_INVALID', message: 'Reset link is invalid or expired.' } });
        throw err;
      }
      clearSessionCookies(res);
      res.json({ ok: true, signInRequired: true });
    } catch (err) { next(err); }
  });

  router.patch('/password', requireSession(db), rateLimit(db, 'password-change', { limit: 5, windowMs: 60 * 60 * 1000 }), async (req, res, next) => {
    try {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const weak = passwordProblem(newPassword);
      if (weak) return res.status(400).json({ error: weak });
      const account = await db.get('SELECT * FROM accounts WHERE id = ? AND deleted_at IS NULL', [req.platformSession.account_id]);
      if (!account?.password_hash) return res.status(409).json({ error: { code: 'PASSWORD_NOT_CONFIGURED', message: 'This account uses a linked identity provider and has no password to change.' } });
      if (!(await bcrypt.compare(currentPassword, account.password_hash))) {
        return res.status(401).json({ error: { code: 'REAUTH_REQUIRED', message: 'Current password is incorrect.' } });
      }
      if (await bcrypt.compare(newPassword, account.password_hash)) {
        return res.status(400).json({ error: { code: 'PASSWORD_UNCHANGED', message: 'Choose a different new password.' } });
      }

      const now = Date.now();
      const deviceId = req.platformSession.device_id;
      const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
      await db.transaction(async () => {
        await db.run('UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?', [passwordHash, now, account.id]);
        await db.run('UPDATE account_sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL', [now, account.id]);
      });
      await createSession(db, res, account.id, deviceId, req.get('user-agent') || '', now);
      res.json({ ok: true, account: publicAccount(account), sessionsRotated: true });
    } catch (err) { next(err); }
  });

  // A first password for a signed-in account that has none (made with a
  // one-time code, Apple or Google). PATCH above changes a password; this only
  // ever sets one where password_hash IS NULL, so it can never overwrite a
  // credential. A session cookie is not enough: the credential must have been
  // proven inside REAUTH_FRESH_MS (the sign-in itself, or POST /reauth with a
  // fresh code or provider token). The password signs in with the account's
  // email, so a phone account (synthetic, undeliverable address) or one whose
  // address was never verified is refused. Every other session is revoked and
  // this one rotated, as a password change does.
  router.post('/password', requireSession(db), requireRecentAuth(db), rateLimit(db, 'password-set', { limit: 5, windowMs: 60 * 60 * 1000 }), async (req, res, next) => {
    try {
      const newPassword = String(req.body?.newPassword || '');
      const weak = passwordProblem(newPassword);
      if (weak) return res.status(400).json({ error: weak });
      const account = await db.get('SELECT * FROM accounts WHERE id = ? AND deleted_at IS NULL', [req.platformSession.account_id]);
      if (!account) return res.status(404).json({ error: { code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' } });
      if (account.password_hash) return res.status(409).json({ error: { code: 'PASSWORD_ALREADY_SET', message: 'This account already has a password. Change it instead.' } });
      const em = String(account.email || '');
      if (!em || em.endsWith(`@${PHONE_ACCOUNT_EMAIL_DOMAIN}`) || !account.email_verified_at) {
        return res.status(409).json({ error: { code: 'PASSWORD_NEEDS_EMAIL', message: 'A password signs in with a verified email address, and this account has none.' } });
      }

      const now = Date.now();
      const deviceId = req.platformSession.device_id;
      const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
      try {
        await db.transaction(async () => {
          // Only the request that finds password_hash still NULL sets it.
          const info = await db.run('UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ? AND password_hash IS NULL AND deleted_at IS NULL', [passwordHash, now, account.id]);
          if (info.changes !== 1) throw Object.assign(new Error('Password already set.'), { code: 'PASSWORD_ALREADY_SET' });
          await db.run(`INSERT INTO account_identities(provider,provider_subject,account_id,email_at_link,linked_at)
            VALUES ('password', ?, ?, ?, ?)`, [em, account.id, em, now]);
          await db.run('UPDATE account_sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL', [now, account.id]);
          await audit(db, account.id, 'account.password-set', 'account', account.id, {}, now);
        });
      } catch (err) {
        if (err?.code === 'PASSWORD_ALREADY_SET' || isUniqueViolation(err)) {
          return res.status(409).json({ error: { code: 'PASSWORD_ALREADY_SET', message: 'This account already has a password. Change it instead.' } });
        }
        throw err;
      }
      await createSession(db, res, account.id, deviceId, req.get('user-agent') || '', now);
      res.json({ ok: true, account: publicAccount(account), sessionsRotated: true });
    } catch (err) { next(err); }
  });

  // Staff second factor (mfa.js): status, enrolment, confirmation, verification.
  router.use('/mfa', createMfaRouter(db));

  router.get('/devices', requireSession(db), async (req, res) => {
    const rows = await db.all(`SELECT id,device_id,created_at,last_seen_at,expires_at FROM account_sessions
      WHERE account_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC`, [req.platformSession.account_id, Date.now()]);
    res.json({ devices: rows.map(row => ({
      id: row.id,
      deviceId: row.device_id,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      expiresAt: row.expires_at,
      current: row.id === req.platformSession.id
    })) });
  });

  router.delete('/devices/:sessionId', requireSession(db), async (req, res) => {
    const sessionId = String(req.params.sessionId || '');
    const current = sessionId === req.platformSession.id;
    const info = await db.run('UPDATE account_sessions SET revoked_at = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL', [Date.now(), sessionId, req.platformSession.account_id]);
    if (current && info.changes === 1) clearSessionCookies(res);
    res.json({ revoked: info.changes === 1, current });
  });

  // Fresh proof of the credential for a sensitive read (the data export, #368
  // port): the same proofs deletion takes — the password, a one-time code sent
  // to the account's own address (POST /otp/reauth-request), or a fresh
  // Apple/Google token with the same nonce rule. Success sets the step-up
  // cookie bound to this session for REAUTH_FRESH_MS (security.js issueStepUp)
  // and leaves one audit row naming the method only. Bounded per account, and a
  // wrong password here counts toward the same lockout /login applies
  // (loginLockout.js, keyed by the account's address), so a stolen session is
  // not a second, unlocked place to guess the password: ten failures in the
  // window lock both doors for LOCKOUT_LOCK_MS.
  router.post('/reauth', requireSession(db), rateLimit(db, 'account-reauth', { limit: 10, windowMs: 15 * 60 * 1000 }), async (req, res, next) => {
    try {
      const body = req.body || {};
      if (body.provider && !(await consumeOidcNonce(db, body.nonce))) {
        return res.status(401).json({ error: { code: 'OIDC_NONCE_INVALID', message: 'Request a fresh sign-in nonce before confirming your identity.' } });
      }
      const accountId = req.platformSession.account_id;
      const lockKey = String(req.platformSession.email || '').trim().toLowerCase();
      const lock = await loginLockStatus(db, lockKey, Date.now());
      if (lock.locked) {
        res.set('Retry-After', String(Math.max(1, Math.ceil(lock.retryAfterMs / 1000))));
        return res.status(429).json({ error: { code: 'ACCOUNT_LOCKED', message: 'Too many failed attempts. Try again later.' } });
      }
      let proof;
      try {
        proof = await authorizeFreshProof(db, accountId, body, undefined, { action: 'continuing' });
      } catch (error) {
        // Only a wrong password is a guess at the credential /login guards.
        if (error?.code === 'REAUTH_REQUIRED' && body.password) await recordLoginFailure(db, lockKey, Date.now());
        throw error;
      }
      if (proof.method === 'password') await clearLoginFailures(db, lockKey);
      const now = Date.now();
      const freshUntil = issueStepUp(res, req.platformSession.id, now);
      await audit(db, accountId, 'account.reauth', 'account', accountId, { method: proof.method }, now);
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, method: proof.method, freshUntil });
    } catch (error) {
      if (isDatabaseOverload(error)) return next(error);
      if (error?.status) return res.status(error.status).json({ error: { code: error.code || 'REAUTH_REQUIRED', message: error.message } });
      next(error);
    }
  });

  // Everything the server holds that is this account's own, and nothing that is
  // a secret (password/token/session hashes, delivery envelopes) or another
  // person's (a guardian's address is masked exactly as /guardian/state masks it;
  // a class shows its name, never its teacher or classmates). See
  // docs/privacy/data-retention.md for the table-by-table account.
  // Bounded so a stolen session cannot be used to pull the whole learning
  // history over and over, and one account cannot monopolise the database — and
  // behind fresh proof of the credential (requireRecentAuth), so a stolen or
  // forgotten session cookie alone cannot pull it at all. The proof gate runs
  // before the limit: a 401 REAUTH_REQUIRED reads nothing and spends none of
  // the ten exports an hour, so a cold export (refusal, re-auth, export) costs
  // one credit, not two.
  router.get('/export', requireSession(db), requireRecentAuth(db), rateLimit(db, 'account-export', { limit: 10, windowMs: 60 * 60 * 1000 }), async (req, res) => {
    const accountId = req.platformSession.account_id;
    const account = await db.get('SELECT id,email,name,role,email_verified_at,created_at,updated_at FROM accounts WHERE id = ?', [accountId]);
    const identities = await db.all('SELECT provider,linked_at FROM account_identities WHERE account_id = ? ORDER BY linked_at', [accountId]);
    const events = await db.all('SELECT id,device_id,device_seq,kind,entity_id,occurred_at,payload_json,created_at FROM learning_events WHERE account_id = ? ORDER BY server_cursor', [accountId]);
    const entities = await db.all('SELECT kind,entity_id,version,body_json,tombstone,updated_at FROM sync_entities WHERE account_id = ?', [accountId]);
    const classes = await db.all(`SELECT c.id,c.name,cm.joined_at FROM class_members cm JOIN classes c ON c.id=cm.class_id
      WHERE cm.student_account_id=? AND cm.removed_at IS NULL`, [accountId]);
    const submissions = await db.all(`SELECT assignment_id,state,summary_json,started_at,submitted_at,updated_at
      FROM assignment_submissions WHERE student_account_id=? ORDER BY started_at`, [accountId]);
    const reports = await db.all(`SELECT id,category,content_id,question_id,note,status,created_at,resolved_at
      FROM issue_reports WHERE account_id=? ORDER BY created_at`, [accountId]);
    // Feedback a teacher wrote on this student's work is about them, so it is
    // theirs to see; the teacher's account id is not.
    const feedback = await db.all(`SELECT assignment_id,feedback_json,returned_at,updated_at
      FROM assignment_feedback WHERE student_account_id=? ORDER BY returned_at`, [accountId]);
    // On SQLite the telemetry router creates its table lazily; a deployment
    // that never mounted it has no telemetry to export. Postgres is migrated.
    const raw = sqliteHandle(db);
    const telemetryTable = !raw || !!raw.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='operational_events'").get();
    const telemetry = telemetryTable ? await db.all(`SELECT event_type,surface,metadata_json,created_at
      FROM operational_events WHERE account_id=? ORDER BY created_at`, [accountId]) : [];
    const receiptRows = await db.all(`SELECT scope,key,response_json,created_at,expires_at
      FROM idempotency_keys WHERE account_id=? ORDER BY created_at, scope, key`, [accountId]);
    const receipts = exportReceipts(receiptRows);
    // The account's own verified number, in full: it is the account's sign-in
    // identifier, exactly as its email is exported in full above. On SQLite
    // the OTP module creates the table lazily; Postgres is migrated.
    const phonesTable = !raw || !!raw.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_phones'").get();
    const phones = phonesTable ? await db.all('SELECT phone_e164,verified_at FROM account_phones WHERE account_id=?', [accountId]) : [];
    const entitlementRow = await db.get('SELECT * FROM entitlement_snapshots WHERE account_id=?', [accountId]);
    const entitlement = publicEntitlement(entitlementRow || { plan: 'free', status: 'free', provider: 'none' });
    const consent = await consentState(db, accountId);
    // The parent weekly report: who it goes to (masked, as the guardian's
    // address is) and when each week's report was sent. Never the tokens.
    const parentLink = await db.get('SELECT recipient_email,status,requested_at,confirmed_at,stopped_at,stopped_by FROM parent_report_links WHERE account_id=?', [accountId]);
    const parentSends = await db.all('SELECT week_start,status,skip_reason,sent_at FROM parent_report_sends WHERE account_id=? ORDER BY week_start', [accountId]);
    // Exam Desk attempts (desk.js): the student's own unmarked practice — the
    // paper, the server-stamped clock, flags, done and notes. Never the
    // idempotency key or request digests.
    const deskRows = await db.all(`SELECT id,edition,mode,origin,resource_id,paper_json,clock_json,questions_json,state,imported_from_json,created_at,updated_at,finished_at
      FROM desk_attempts WHERE account_id=? ORDER BY created_at, id`, [accountId]);
    // Teacher workspace (classroom.js): the papers this student handed in, the
    // items their teacher may judge, and every teacher mark on them — the whole
    // history, labelled as teacher marks. The teacher's account id is not
    // exported, as with assignment feedback.
    const handinRows = await db.all(`SELECT assignment_id,class_id,exam_id,paper_kind,score,total,questions_json,handed_in_at
      FROM assignment_handins WHERE student_account_id=? ORDER BY handed_in_at, assignment_id`, [accountId]);
    const reviewRows = await db.all(`SELECT id,assignment_id,exam_id,question_key,question_order,outcome_code,subtopic,marks_possible,engine_awarded,criterion,available,evidence_json,created_at
      FROM teacher_review_items WHERE student_account_id=? ORDER BY created_at, id`, [accountId]);
    const teacherMarkRows = await db.all(`SELECT id,review_item_id,assignment_id,criterion,decision,marks,comment,engine_awarded,ink_digest,supersedes,created_at
      FROM teacher_marks WHERE student_account_id=? ORDER BY created_at, id`, [accountId]);
    // The student's original work behind each mark (originalWork.js, #08): the
    // strokes or photographed page itself, its digest, each line's strokes and
    // the reading layer (what was read, what they confirmed, their edits).
    const originalRows = await db.all('SELECT * FROM attempt_originals WHERE account_id=? ORDER BY created_at, id', [accountId]);
    // The bytes as stored (gzip for strokes, `encoding` says so): not inflated here.
    const originals = originalRows.map(row => originalView(row, { stored: true }));
    // A receipt with no personal data: the format and how many rows each
    // section carried, so a bulk read of an account is visible in the audit
    // trail without copying any of it.
    await audit(db, accountId, 'account.export', 'account', accountId, {
      format: 'pri-account-export-v1',
      counts: {
        identities: identities.length, learningEvents: events.length, entities: entities.length, classes: classes.length,
        assignmentSubmissions: submissions.length, assignmentFeedback: feedback.length, telemetry: telemetry.length, issueReports: reports.length,
        receipts: receipts.length, phones: phones.length, originals: originals.length
      }
    }, Date.now());
    res.set('Cache-Control', 'no-store');
    res.json({
      format: 'pri-account-export-v1',
      exportedAt: Date.now(),
      account,
      identities: identities.map(row => ({ provider: row.provider, linkedAt: row.linked_at })),
      learningEvents: events,
      entities,
      classes,
      assignmentSubmissions: submissions,
      assignmentFeedback: feedback,
      telemetry,
      issueReports: reports,
      // Added within pri-account-export-v1: new top-level keys only, nothing
      // existing renamed or removed, so a reader of the earlier shape still works.
      receipts,
      phones: phones.map(row => ({ phone: row.phone_e164, verifiedAt: Number(row.verified_at) })),
      entitlement: {
        plan: entitlement.plan,
        status: entitlement.status,
        provider: entitlement.provider,
        currentPeriodEnd: entitlement.currentPeriodEnd ?? null
      },
      guardianConsent: consent.required
        // The guardian's phone is masked exactly as the guardian's email is (and
        // as /guardian/state shows them). The account typed it in, so the
        // masked form is enough to recognise which parent was asked; the full
        // number is another person's identifier, and an export file is easily
        // passed on from a shared device. Same reasoning as the email.
        ? { state: consent.state, guardianEmail: consent.row ? maskEmail(consent.row.guardian_email) : null,
          guardianPhone: consent.row?.guardian_phone ? maskPhone(consent.row.guardian_phone) : null,
          method: consent.row?.method || null, noticeVersion: consent.row?.notice_version || null }
        : null,
      parentReport: {
        link: parentLink ? { recipient: maskEmail(parentLink.recipient_email), status: parentLink.status,
          requestedAt: Number(parentLink.requested_at), confirmedAt: parentLink.confirmed_at == null ? null : Number(parentLink.confirmed_at),
          stoppedAt: parentLink.stopped_at == null ? null : Number(parentLink.stopped_at), stoppedBy: parentLink.stopped_by || null } : null,
        sends: parentSends.map(row => ({ weekStart: Number(row.week_start), status: row.status, skipReason: row.skip_reason || null,
          sentAt: row.sent_at == null ? null : Number(row.sent_at) }))
      },
      deskAttempts: deskRows.map(row => {
        const json = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
        return {
          id: row.id, mode: row.mode, edition: row.edition, origin: row.origin, resourceId: row.resource_id,
          paper: json(row.paper_json, null), clock: json(row.clock_json, null), questions: json(row.questions_json, {}),
          state: row.state, imported: row.imported_from_json ? json(row.imported_from_json, null) : null,
          createdAt: Number(row.created_at), updatedAt: Number(row.updated_at), finishedAt: row.finished_at == null ? null : Number(row.finished_at)
        };
      }),
      teacherWorkspace: (() => {
        const json = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
        return {
          handins: handinRows.map(row => ({ assignmentId: row.assignment_id, classId: row.class_id, examId: row.exam_id, paperKind: row.paper_kind,
            engine: { score: Number(row.score), total: Number(row.total) }, questions: json(row.questions_json, []), handedInAt: Number(row.handed_in_at) })),
          reviewItems: reviewRows.map(row => ({ id: row.id, assignmentId: row.assignment_id, examId: row.exam_id, questionKey: row.question_key,
            order: Number(row.question_order), outcomeCode: row.outcome_code || null, subtopic: row.subtopic || null,
            marksPossible: Number(row.marks_possible), engineAwarded: Number(row.engine_awarded), criterion: row.criterion,
            available: Number(row.available), evidence: json(row.evidence_json, {}), createdAt: Number(row.created_at) })),
          teacherMarks: teacherMarkRows.map(row => ({ id: row.id, label: 'teacher', reviewItemId: row.review_item_id, assignmentId: row.assignment_id,
            criterion: row.criterion, decision: row.decision, marks: Number(row.marks), comment: row.comment || null,
            engineAwardedAtDecision: Number(row.engine_awarded), inkDigest: row.ink_digest || null, supersedes: row.supersedes || null, decidedAt: Number(row.created_at) }))
        };
      })(),
      // Strokes are pri-ink-v1 bytes (client/src/engine/originalInk.js
      // documents the format), gzip when `encoding` says so; an image's bytes
      // are its own; both base64, with the SHA-256 of the canonical bytes.
      originals
    });
  });

  router.delete('/', requireSession(db), rateLimit(db, 'account-delete', { limit: 3, windowMs: 24 * 60 * 60 * 1000 }), async (req, res, next) => {
    try {
      const body = req.body || {};
      // The session cookie is device-wide and can change between the panel
      // being drawn and the click (another local profile signs in from a second
      // tab). The client names the account it means to delete; a session for
      // any other account is refused before any proof is spent (#521 item 3).
      // The id never selects what is deleted — only the session does.
      if (body.accountId != null && String(body.accountId) !== String(req.platformSession.account_id)) {
        return res.status(409).json({ error: { code: 'ACCOUNT_MISMATCH', message: 'The signed-in account is not the one this profile is linked to. Sign in to that account again before deleting it.' } });
      }
      if (body.provider && !(await consumeOidcNonce(db, body.nonce))) {
        return res.status(401).json({ error: { code: 'OIDC_NONCE_INVALID', message: 'Request a fresh sign-in nonce before confirming your identity.' } });
      }
      await authorizeAccountDeletion(db, req.platformSession.account_id, body);
      const accountId = req.platformSession.account_id;
      await deleteAccountRows(db, accountId, { beforeDelete, request: req });
      clearSessionCookies(res);
      res.json({ deleted: true });
    } catch (error) {
      if (isDatabaseOverload(error)) return next(error);
      if (error?.status) return res.status(error.status).json({ error: { code: error.code || 'REAUTH_REQUIRED', message: error.message } });
      next(error);
    }
  });

  return router;
}