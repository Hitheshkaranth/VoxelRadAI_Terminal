import http from 'node:http'
import { createHash, randomInt, randomUUID } from 'node:crypto'
import pg from 'pg'
import { allowedOrigin, hashPassword, hashToken, newToken, normalizeEmail, readSessionCookie, sessionCookie, validEmail, validPassword, verifyPassword, needsRehash } from './security.mjs'
import { recipientCopy, sharedDocument, sharedStudy } from './share.mjs'
import { migrate } from './migrate.mjs'
import { expectedRevision, validStudy, writeStudy } from './studyValidation.mjs'
import { pagination } from './pagination.mjs'
import { createOperations } from './operations.mjs'
import { createOidcRoutes } from './oidc.mjs'
import { createObjectStorageRouter } from './objectStorage.mjs'
import { createDicomweb } from './dicomweb.mjs'
import { reviewRecord, summarizeReviews, toCsv } from './reviewExport.mjs'
import { ACCESS_STATUSES, parseAccessRequest } from './accessRequests.mjs'
import { createNotifier } from './notify.mjs'
import { createSignupRoutes, signInBlock } from './signup.mjs'
import { createPatientRoutes } from './patients.mjs'
import { parseProfile, readProfile, readUsage, writeProfile } from './profile.mjs'
import { MAX_TEMPLATES, TEMPLATE_BODY_LIMIT, validTemplate } from './reportTemplates.mjs'
import { createExamLibrary } from './examTemplates.mjs'
import { STT_BODY_LIMIT, parseSpeechRequest, transcribe } from './speech.mjs'
import { DICTATION_FEEDBACK_LIMIT, TRAINING_BODY_LIMIT, createTrainingCapture, parseCase, parseDictationFeedback, warnIfUnkeyed } from './trainingCapture.mjs'
import { createModelProxy } from './modelProxy.mjs'
import { createApiKeys, createKeyStore } from './apiKeys.mjs'
import { createPublicApi, createReadStore } from './publicApi.mjs'
import { metricsAuthorized, renderMetrics } from './metrics.mjs'
import { defaultQuota, ensureRoom, storageUsage, validQuota } from './storage.mjs'

const databaseDriver = process.env.DATABASE_DRIVER || 'postgres'
if (!['postgres', 'neon'].includes(databaseDriver)) throw new Error('DATABASE_DRIVER must be postgres or neon')
// Neon uses WebSockets over port 443, which is available from Hugging Face Spaces.
// Keep native PostgreSQL for Compose and existing deployments unless opted in.
const { Pool } = databaseDriver === 'neon' ? await import('@neondatabase/serverless') : pg
const port = Number(process.env.PORT || 8080)
const publicOrigin = new URL(process.env.PUBLIC_ORIGIN || 'http://localhost:5173').origin
const secureCookies = publicOrigin.startsWith('https:')
const localOverride = process.env.ALLOW_INSECURE_LOCALHOST === 'true' && ['localhost','127.0.0.1','[::1]'].includes(new URL(publicOrigin).hostname)
if (process.env.NODE_ENV === 'production' && !secureCookies && !localOverride) throw new Error('Production requires HTTPS PUBLIC_ORIGIN (or explicit loopback-only ALLOW_INSECURE_LOCALHOST=true).')
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required')
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DB_POOL_SIZE || 10), connectionTimeoutMillis: 5000, statement_timeout: 10000 })
let waitUntil = null
if (process.env.VERCEL) {
  const vercelFunctions = await import('@vercel/functions')
  vercelFunctions.attachDatabasePool(pool)
  waitUntil = vercelFunctions.waitUntil
}
pool.on('error', () => console.error('Database connection interrupted'))
const notifier = createNotifier({ origin: publicOrigin })
// Migrations run at start by default. Set MIGRATE_ON_START=false when a release step runs `npm run migrate`
// (recommended for serverless, where every cold start would otherwise take the migration lock).
if (process.env.MIGRATE_ON_START !== 'false') await migrate(pool)

// Bootstrap is opt-in and only allowed when the user table is empty. No shipped credentials.
if ((process.env.BOOTSTRAP_ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_PASSWORD) && !(await pool.query('SELECT 1 FROM users LIMIT 1')).rowCount) {
  const email = normalizeEmail(process.env.BOOTSTRAP_ADMIN_EMAIL)
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD
  if (!validEmail(email) || !validPassword(password)) throw new Error('Bootstrap requires a valid email and password of 12–256 characters')
  const passwordHash = await hashPassword(password)
  const client = await pool.connect()
  try { await client.query('BEGIN'); await client.query('LOCK TABLE users IN EXCLUSIVE MODE'); await client.query("INSERT INTO users (id,email,password_hash,role) SELECT $1,$2,$3,'admin' WHERE NOT EXISTS (SELECT 1 FROM users)", [randomUUID(), email, passwordHash]); await client.query('COMMIT') }
  catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
}
const dummyHash = await hashPassword(newToken())
const operations = createOperations()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function send(res, status, body, extra = {}) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...extra }); res.end(JSON.stringify(body)) }
async function body(req, limit = 8192) {
  // Vercel's Node runtime may parse JSON before invoking the exported handler.
  if (req.body !== undefined) {
    let data = req.body
    const raw = typeof data === 'string' ? data : Buffer.isBuffer(data) ? data.toString('utf8') : JSON.stringify(data)
    if (Buffer.byteLength(raw || '') > limit) throw Object.assign(new Error('Request exceeds the allowed size'), { status: 413 })
    if (typeof data === 'string' || Buffer.isBuffer(data)) {
      try { data = JSON.parse(raw) } catch { throw Object.assign(new Error('Request must contain a JSON object'), { status: 400 }) }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Object.assign(new Error('Request must contain a JSON object'), { status: 400 })
    return data
  }
  const chunks = []; let bytes = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) { bytes += chunk.length; if (bytes > limit) { req.resume(); const error = new Error('Request exceeds the allowed size'); error.status = 413; throw error } chunks.push(chunk) }
  try { const data = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(); return data } catch { const error = new Error('Request must contain a JSON object'); error.status = 400; throw error }
}
const sessionIdleMinutes = Math.min(480, Math.max(5, Number(process.env.SESSION_IDLE_MINUTES) || 60))
const audit = (actor, event, subject = null) => pool.query('INSERT INTO audit_events(actor_id,event_type,subject_id) VALUES ($1,$2,$3)', [actor, event, subject])
const AUDIT_TYPE = /^[a-z]+\.[a-z_]+$/
// Arrays of images and findings inside stored study payloads; malformed payloads contribute nothing.
const IMAGES = "jsonb_array_elements(CASE WHEN jsonb_typeof(s.payload->'images')='array' THEN s.payload->'images' ELSE '[]'::jsonb END)"
const FINDINGS = "jsonb_array_elements(CASE WHEN jsonb_typeof(i.img->'analysis'->'findings')='array' THEN i.img->'analysis'->'findings' ELSE '[]'::jsonb END)"
function auditFilter(params) {
  const type = params.get('type') || '', days = params.get('days') || '30'
  if (type && !AUDIT_TYPE.test(type)) throw Object.assign(new Error('Unknown event type.'), { status: 400 })
  if (!/^\d{1,3}$/.test(days) || Number(days) < 1 || Number(days) > 365) throw Object.assign(new Error('Choose 1 to 365 days.'), { status: 400 })
  return { where: "e.created_at>now()-make_interval(days=>$1::int) AND ($2::text='' OR e.event_type=$2::text)", values: [Number(days), type] }
}
async function userFor(req) {
  const token = readSessionCookie(req.headers.cookie)
  if (!token) return null
  // Idle sessions end after SESSION_IDLE_MINUTES. Reading is a plain SELECT; last_used_at is written at most once a
  // minute per session (an UPDATE on every request would create a dead tuple per request and serialise on the row).
  const tokenHash = hashToken(token)
  const result = await pool.query(`SELECT u.id,u.email,u.role,u.full_name,s.last_used_at<now()-interval '1 minute' AS stale FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND s.last_used_at>now()-make_interval(mins=>$2) AND NOT u.disabled`, [tokenHash, sessionIdleMinutes])
  const row = result.rows[0]
  if (!row) return null
  if (row.stale) await pool.query("UPDATE sessions SET last_used_at=now() WHERE token_hash=$1 AND last_used_at<now()-interval '1 minute'", [tokenHash])
  return { id: row.id, email: row.email, role: row.role, fullName: row.full_name || '' }
}
// Client address for abuse limits. Vercel and the bundled nginx set X-Real-IP themselves; elsewhere use the socket.
function clientIp(req) {
  const header = req.headers['x-real-ip']
  if ((process.env.VERCEL || process.env.TRUST_PROXY_HEADERS === 'true') && typeof header === 'string' && header.length <= 64) return header.trim()
  return req.socket?.remoteAddress || 'unknown'
}
const clearRateLimit = key => pool.query('DELETE FROM login_attempts WHERE key_hash=$1', [hashToken(key)])
async function confirmAdmin(user, password) {
  if (typeof password !== 'string' || !password || password.length > 256) return false
  if (await rateLimit(`admin-reauth:${user.id}`)) return false
  const result = await pool.query("SELECT password_hash FROM users WHERE id=$1 AND role='admin' AND NOT disabled", [user.id])
  return Boolean(result.rows[0]) && await verifyPassword(password, result.rows[0].password_hash)
}
async function rateLimit(key, max = 15) {
  const result = await pool.query("INSERT INTO login_attempts(key_hash,attempts,resets_at) VALUES ($1,1,now()+interval '15 minutes') ON CONFLICT(key_hash) DO UPDATE SET attempts=CASE WHEN login_attempts.resets_at<now() THEN 1 ELSE login_attempts.attempts+1 END,resets_at=CASE WHEN login_attempts.resets_at<now() THEN now()+interval '15 minutes' ELSE login_attempts.resets_at END RETURNING attempts", [hashToken(key)])
  return result.rows[0].attempts > max
}
async function issueSession(client, user) {
  const token = newToken()
  await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '8 hours')", [hashToken(token), user.id])
  return sessionCookie(token, secureCookies)
}
const oidc = createOidcRoutes({ pool, publicOrigin, secureCookies, userFor, body, send, rateLimit, clientIp, issueSession })
const patientRoutes = createPatientRoutes({ pool, body, send, audit })
const signup = createSignupRoutes({ pool, publicOrigin, secureCookies, body, send, rateLimit, clientIp, notifier, issueSession,
  schedule: task => { if (waitUntil) waitUntil(task); return task } })
const objectStorage = await createObjectStorageRouter({ pool, body, send, env: process.env, checkRoom: (client, userId, bytes) => ensureRoom(client, userId, bytes) })
const pacs = createDicomweb({ env: process.env })
const training = createTrainingCapture({ pool })
warnIfUnkeyed()
const examLibrary = createExamLibrary({ pool, body, send })
const modelProxy = createModelProxy({ pool, body, send })
const apiKeys = createApiKeys({ store: createKeyStore(pool), body, send, audit, confirmAdmin, apiAvailable: () => modelProxy.enabled })
// Key-authenticated /api/v1 model API. Async reads run after the 202: Vercel keeps the function alive with waitUntil
// (bounded by maxDuration); the long-running server simply runs them in-process. API reads are never training-captured.
// Every authenticated /api/v1 request also fails a few stuck reads and drops their images (readStore.sweep); the
// sampled cleanup below only deletes expired reads.
const publicApi = createPublicApi({ readStore: createReadStore(pool), body, send, modelProxy, apiKeys, publicOrigin,
  schedule: task => { const guarded = task.catch(() => {}); if (waitUntil) waitUntil(guarded) } })

/** Opens a share grant from a { token, passcode? } body: the link must be live and its owner enabled; a passcode link
 *  needs its 6-digit code, with attempts rate-limited per link and per address. Returns { grant } or { status, body }. */
async function unlockShare(req, data, columns) {
  const gone = { status: 404, body: { error: 'This share link is unavailable or expired.' } }
  if (typeof data?.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(data.token)) return gone
  const result = await pool.query(`SELECT g.id,g.passcode_hash,${columns} FROM share_grants g JOIN users u ON u.id=g.owner_id WHERE g.token_hash=$1 AND g.revoked_at IS NULL AND g.expires_at>now() AND NOT u.disabled`, [hashToken(data.token)])
  const grant = result.rows[0]
  if (!grant) return gone
  if (grant.passcode_hash) {
    if (data.passcode === undefined) return { status: 401, body: { error: 'Enter the passcode the sender gave you.', passcode: true } }
    // Eight tries per link (and sixty per address) every 15 minutes: a 6-digit code can't be guessed in the link's life.
    if (await rateLimit(`share-code:${grant.id}`, 8) || await rateLimit(`share-code-ip:${clientIp(req)}`, 60)) return { status: 429, body: { error: 'Too many passcode attempts. Try again in 15 minutes.', passcode: true }, headers: { 'Retry-After': '900' } }
    if (typeof data.passcode !== 'string' || !/^\d{6}$/.test(data.passcode) || !await verifyPassword(data.passcode, grant.passcode_hash)) {
      await audit(null, 'share.passcode_failed', grant.id)
      return { status: 401, body: { error: 'That passcode is not right.', passcode: true } }
    }
    await clearRateLimit(`share-code:${grant.id}`).catch(() => {})
  }
  return { grant }
}

// Prune expired rows and abandoned uploads. Long-running servers use a timer; on Vercel a small share of requests schedules it after the response.
async function cleanup() {
  await Promise.allSettled([objectStorage.cleanupExpiredUploads(), pool.query('DELETE FROM sessions WHERE expires_at<now()'), pool.query('DELETE FROM login_attempts WHERE resets_at<now()'), pool.query('DELETE FROM password_recovery_tokens WHERE expires_at<now()'), pool.query('DELETE FROM email_verifications WHERE expires_at<now()'), pool.query("DELETE FROM users u WHERE u.signup_source='password' AND u.email_verified_at IS NULL AND u.approval='pending' AND u.last_login_at IS NULL AND u.created_at<now()-interval '7 days' AND NOT EXISTS (SELECT 1 FROM studies s WHERE s.owner_id=u.id)"), pool.query("DELETE FROM access_requests WHERE status<>'new' AND reviewed_at<now()-interval '180 days'"), training.cleanup(), publicApi.cleanup()])
}
export async function handler(req, res) {
  const requestId = operations.begin(res)
  if (waitUntil && Math.random() < 0.02) waitUntil(cleanup())
  try {
    const path = new URL(req.url, 'http://internal').pathname
    if (path === '/healthz' && req.method === 'GET') { await pool.query('SELECT 1'); return send(res, 200, { status: 'ok' }) }
    // Prometheus scrape for this replica; hidden unless METRICS_TOKEN is set. Not routed by the bundled nginx or Vercel.
    if (path === '/metrics' && req.method === 'GET') {
      if (!metricsAuthorized(req, process.env.METRICS_TOKEN)) return send(res, 404, { error: 'Endpoint not found.' })
      const queue = await publicApi.depth().catch(() => null)
      res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8', 'Cache-Control': 'no-store' })
      return res.end(renderMetrics({ role: 'api', operations, pool, upstreams: modelProxy.upstreams(), queue }))
    }
    // Server-to-server API: Bearer API keys only, before the browser Origin check (no cookies are read, so no CSRF).
    // Keys are accepted nowhere else; every other route below still requires a signed-in session.
    if (path === '/api/v1' || path.startsWith('/api/v1/')) return await publicApi.handle(req, res, path)
    if (['POST','PUT','PATCH','DELETE'].includes(req.method) && !allowedOrigin(req.headers.origin, publicOrigin)) return send(res, 403, { error: 'Request origin is not allowed' })
    // Internal durable-storage sync (Hugging Face Space only). Not proxied publicly; also requires a per-process token.
    if (path.startsWith('/internal/training/')) {
      const token = process.env.TRAINING_SYNC_TOKEN
      if (!token || req.headers['x-sync-token'] !== token) return send(res, 404, { error: 'Endpoint not found.' })
      if (path === '/internal/training/batch' && req.method === 'GET') return send(res, 200, await training.unsyncedBatch())
      if (path === '/internal/training/synced' && req.method === 'POST') { await training.markSynced(await body(req, 64 * 1024)); return send(res, 200, { ok: true }) }
      return send(res, 404, { error: 'Endpoint not found.' })
    }
    if (await oidc.route(req, res)) return
    if (await signup.route(req, res, path)) return
    if (path === '/api/password-recovery' && req.method === 'POST') {
      const data = await body(req)
      if (typeof data.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(data.token) || !validPassword(data.password)) return send(res, 400, { error: 'Supply a recovery token and a password of 12–256 characters.' })
      // Unknown random codes must not create unbounded persistent limiter buckets.
      // This indexed check is outside the transaction; validity is rechecked under lock below.
      const knownRecovery = await pool.query('SELECT user_id FROM password_recovery_tokens WHERE token_hash=$1', [hashToken(data.token)])
      if (!knownRecovery.rowCount) return send(res, 400, { error: 'Recovery token is invalid or expired.' })
      // Do not key this to socket.remoteAddress: every user behind our proxy shares it.
      if (await rateLimit(`recovery-token:${data.token}`)) return send(res, 429, { error: 'Too many attempts with this recovery code. Try again in 15 minutes.' }, { 'Retry-After': '900' })
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const lookup = await client.query('SELECT user_id FROM password_recovery_tokens WHERE token_hash=$1', [hashToken(data.token)])
        const target = lookup.rows[0]?.user_id
        if (!target) { await client.query('ROLLBACK'); return send(res, 400, { error: 'Recovery token is invalid or expired.' }) }
        // Same lock order as login/password reset: user first, then token.
        const account = await client.query('SELECT id,disabled FROM users WHERE id=$1 FOR UPDATE', [target])
        const token = await client.query('SELECT token_hash FROM password_recovery_tokens WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>now() FOR UPDATE', [hashToken(data.token)])
        if (!token.rowCount || !account.rows[0] || account.rows[0].disabled) { await client.query('ROLLBACK'); return send(res, 400, { error: 'Recovery token is invalid or expired.' }) }
        await client.query('UPDATE users SET password_hash=$2 WHERE id=$1', [target, await hashPassword(data.password)])
        await client.query('UPDATE password_recovery_tokens SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL', [target])
        await client.query('DELETE FROM sessions WHERE user_id=$1', [target])
        await client.query('INSERT INTO audit_events(actor_id,event_type,subject_id) VALUES ($1,$2,$3)', [target, 'account.recovered', target])
        await client.query('COMMIT')
        return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', secureCookies, 0) })
      } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
    }
    if (path === '/api/login' && req.method === 'POST') {
      const data = await body(req); const email = normalizeEmail(data.email)
      if (!validEmail(email) || typeof data.password !== 'string' || data.password.length > 256) return send(res, 401, { error: 'Email or password is incorrect.' })
      if (await rateLimit(`login-ip:${clientIp(req)}`, 60) || await rateLimit(`email:${email}`)) return send(res, 429, { error: 'Too many sign-in attempts. Try again in 15 minutes.' }, { 'Retry-After': '900' })
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        // Serialize with password-reset/disable so old credentials cannot mint a session after revocation.
        const result = await client.query('SELECT id,email,role,full_name,password_hash,disabled,approval,signup_source,email_verified_at FROM users WHERE email=$1 FOR UPDATE', [email])
        const account = result.rows[0]
        const valid = await verifyPassword(data.password, account?.password_hash || dummyHash)
        if (!account || !valid || account.disabled) { await client.query('ROLLBACK'); return send(res, 401, { error: 'Email or password is incorrect.' }) }
        // Self sign-ups wait for email confirmation and approval; told only after the password is proven.
        const blocked = signInBlock(account)
        if (blocked) { await client.query('ROLLBACK'); return send(res, blocked.status, { error: blocked.error, code: blocked.code }) }
        const token = newToken()
        await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '8 hours')", [hashToken(token), account.id])
        await client.query('UPDATE users SET last_login_at=now() WHERE id=$1', [account.id])
        await client.query('INSERT INTO audit_events(actor_id,event_type) VALUES ($1,$2)',[account.id,'login'])
        if (needsRehash(account.password_hash)) await client.query('UPDATE users SET password_hash=$2 WHERE id=$1', [account.id, await hashPassword(data.password)])
        await client.query('COMMIT')
        await clearRateLimit(`email:${email}`).catch(() => {})
        return send(res, 200, { user: { id: account.id, email: account.email, role: account.role, fullName: account.full_name || '' } }, { 'Set-Cookie': sessionCookie(token, secureCookies) })
      } catch(error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
    }
    if (path === '/api/shared' && req.method === 'POST') {
      // Token travels in the body so it never appears in request logs; the viewer page reads it from the URL fragment.
      const opened = await unlockShare(req, await body(req, 1024), 'g.snapshot_html,(g.snapshot_study IS NOT NULL) AS copyable')
      if (opened.status) return send(res, opened.status, opened.body, opened.headers)
      await audit(null, 'share.opened', opened.grant.id)
      return send(res, 200, { html: opened.grant.snapshot_html, copyable: opened.grant.copyable })
    }
    // Legacy path-token links stay readable until they expire (at most 168 hours after issue).
    if (path.startsWith('/api/shared/') && req.method === 'GET') {
      const token = path.slice('/api/shared/'.length)
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return send(res, 404, { error: 'This share link is unavailable or expired.' })
      // Passcode links only open through /shared, which asks for the code.
      const result = await pool.query('SELECT g.id,g.snapshot_html FROM share_grants g JOIN users u ON u.id=g.owner_id WHERE g.token_hash=$1 AND g.revoked_at IS NULL AND g.expires_at>now() AND NOT u.disabled AND g.passcode_hash IS NULL', [hashToken(token)])
      if (!result.rows[0]?.snapshot_html) return send(res, 404, { error: 'This share link is unavailable or expired.' })
      await audit(null, 'share.opened', result.rows[0].id)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" })
      return res.end(result.rows[0].snapshot_html)
    }
    if (path === '/api/access-requests' && req.method === 'POST') {
      const parsed = parseAccessRequest(await body(req, 4096))
      if (parsed.spam) return send(res, 202, { ok: true })
      if (parsed.error) return send(res, 400, { error: parsed.error })
      if (await rateLimit(`access-ip:${clientIp(req)}`, 5) || await rateLimit(`access-email:${parsed.value.email}`, 2)) return send(res, 429, { error: 'We already have your request. Try again in 15 minutes if you need to change it.' }, { 'Retry-After': '900' })
      const { name, email, organization, role, useCase } = parsed.value
      await pool.query('INSERT INTO access_requests(id,name,email,organization,role,use_case) VALUES ($1,$2,$3,$4,$5,$6)', [randomUUID(), name, email, organization, role, useCase])
      // Email the team after the request is stored; a mail failure is logged, never shown to the requester.
      if (notifier.enabled) {
        const sent = notifier.accessRequest(parsed.value).catch(error => console.error('Access request email failed:', error?.code || error?.message || 'unknown error'))
        if (waitUntil) waitUntil(sent)
      }
      return send(res, 202, { ok: true })
    }
    const user = await userFor(req)
    if (path === '/api/auth/check' && req.method === 'GET') return send(res, user ? 200 : 401, user ? { ok: true } : { error: 'Sign in to continue.' })
    if (path === '/api/session' && req.method === 'GET') return send(res, 200, { user })
    if (path === '/api/logout' && req.method === 'POST') {
      const token = readSessionCookie(req.headers.cookie)
      if (token) await pool.query('DELETE FROM sessions WHERE token_hash=$1', [hashToken(token)])
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', secureCookies, 0) })
    }
    if (!user) return send(res, 401, { error: 'Sign in to continue.' })
    if (await modelProxy.handle(req, res, path, user)) return
    if (await objectStorage.handle({ req, res, path, user })) return
    if (await pacs.handle(req, res, user, { audit })) return
    if (path === '/api/account/password' && req.method === 'POST') {
      const data = await body(req)
      if (!validPassword(data.password) || typeof data.currentPassword !== 'string' || data.currentPassword.length > 256) return send(res, 400, { error: 'Supply your current password and a new password of 12–256 characters.' })
      if (await rateLimit(`password-change:${user.id}`)) return send(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' }, { 'Retry-After': '900' })
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const result = await client.query('SELECT password_hash,disabled FROM users WHERE id=$1 FOR UPDATE', [user.id])
        if (result.rows[0]?.disabled !== false || !await verifyPassword(data.currentPassword, result.rows[0]?.password_hash)) { await client.query('ROLLBACK'); return send(res, 403, { error: 'Current password is incorrect.' }) }
        if (data.currentPassword === data.password) { await client.query('ROLLBACK'); return send(res, 400, { error: 'Choose a different password.' }) }
        await client.query('UPDATE users SET password_hash=$2 WHERE id=$1', [user.id, await hashPassword(data.password)])
        await client.query('DELETE FROM sessions WHERE user_id=$1', [user.id])
        await client.query('UPDATE password_recovery_tokens SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL', [user.id])
        await client.query('INSERT INTO audit_events(actor_id,event_type) VALUES ($1,$2)', [user.id, 'account.password_changed'])
        await client.query('COMMIT')
        return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', secureCookies, 0) })
      } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
    }
    if (path === '/api/speech/transcribe' && req.method === 'POST') {
      if (await rateLimit(`speech:${user.id}`, 400)) return send(res, 429, { error: 'Dictation limit reached. Try again in 15 minutes.' }, { 'Retry-After': '900' })
      const clip = parseSpeechRequest(await body(req, STT_BODY_LIMIT))
      // Failed and empty transcriptions are kept (with audio) for improving recognition.
      const keep = (kind, error = '') => training.saveDictation(user.id, { kind, language: clip.language, error, audio: clip.audio, mime: clip.mime }).catch(() => {})
      let result
      try { result = await transcribe(clip, { apiKey: process.env.SARVAM_API_KEY, ...(process.env.SARVAM_STT_URL ? { endpoint: process.env.SARVAM_STT_URL } : {}) }) }
      catch (error) { if (error.status !== 503) await keep('error', error.message); throw error }
      if (!result.transcript) await keep('empty')
      return send(res, 200, result)
    }
    // Capture needs the operator switch and this user's own consent; status reports both separately.
    if (path === '/api/training/status' && req.method === 'GET') return send(res, 200, { enabled: await training.enabledFor(user.id), serverEnabled: training.enabled() })
    if (path === '/api/training/consent' && req.method === 'GET') return send(res, 200, { ...await training.consent(user.id), serverEnabled: training.enabled() })
    if (path === '/api/training/consent' && req.method === 'PUT') {
      const data = await body(req, 1024)
      if (typeof data.consent !== 'boolean' || (data.volumes !== undefined && typeof data.volumes !== 'boolean')) return send(res, 400, { error: 'Send consent (and optionally volumes) as true or false.' })
      const before = await training.consent(user.id)
      const result = await training.setConsent(user.id, data.consent, data.volumes)
      await audit(user.id, data.consent ? 'training.consent_given' : 'training.consent_withdrawn')
      if (result.volumes !== before.volumes) await audit(user.id, result.volumes ? 'training.volume_consent_given' : 'training.volume_consent_withdrawn')
      return send(res, 200, { ...result, serverEnabled: training.enabled() })
    }
    if (path === '/api/training/cases' && req.method === 'POST') {
      if (await rateLimit(`training:${user.id}`, 2000)) return send(res, 429, { error: 'Too many capture requests.' })
      const data = await body(req, TRAINING_BODY_LIMIT)
      if (!await training.enabledFor(user.id)) return send(res, 200, { saved: false })
      const parsed = parseCase(data, user.id)
      // Server studies only take captures from their owner; browser-local IDs are keyed per user in parseCase.
      if (!await training.studyAllowed(user.id, data.studyId)) return send(res, 404, { error: 'Study not found.' })
      const saved = await training.saveCase(parsed, user.id)
      return send(res, saved ? 201 : 200, { saved })
    }
    if (path === '/api/training/dictation' && req.method === 'POST') {
      if (await rateLimit(`training-dictation:${user.id}`, 400)) return send(res, 429, { error: 'Too many capture requests.' })
      const saved = await training.saveDictation(user.id, parseDictationFeedback(await body(req, DICTATION_FEEDBACK_LIMIT)))
      return send(res, saved ? 201 : 200, { saved })
    }
    if (path === '/api/speech/status' && req.method === 'GET') return send(res, 200, { configured: Boolean(process.env.SARVAM_API_KEY), provider: 'sarvam' })
    if (await examLibrary.route(req, res, user, path)) return
    if (path === '/api/report-templates' && req.method === 'GET') {
      const result = await pool.query('SELECT id,name,content,is_default AS "isDefault",updated_at AS "updatedAt" FROM report_templates WHERE owner_id=$1 ORDER BY is_default DESC,updated_at DESC', [user.id])
      return send(res, 200, { templates: result.rows.map(({ content, ...row }) => ({ ...row, ...content })) })
    }
    const templateMatch = path.match(/^\/api\/report-templates(?:\/([a-f0-9-]+))?(\/default)?$/i)
    if (templateMatch && (!templateMatch[1] || UUID.test(templateMatch[1])) && ['POST', 'PUT', 'DELETE'].includes(req.method)) {
      const id = templateMatch[1]
      if (templateMatch[2]) {
        // PUT /api/report-templates/:id/default sets the preference; DELETE clears it.
        if (!id || !['PUT', 'DELETE'].includes(req.method)) return send(res, 404, { error: 'Endpoint not found.' })
        const client = await pool.connect()
        try {
          await client.query('BEGIN')
          await client.query('UPDATE report_templates SET is_default=false WHERE owner_id=$1 AND is_default', [user.id])
          const result = req.method === 'PUT' ? await client.query('UPDATE report_templates SET is_default=true WHERE id=$1 AND owner_id=$2 RETURNING id', [id, user.id]) : { rowCount: 1 }
          if (!result.rowCount) { await client.query('ROLLBACK'); return send(res, 404, { error: 'Template not found.' }) }
          await client.query('COMMIT')
        } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
        return send(res, 200, { ok: true })
      }
      if (req.method === 'DELETE') {
        if (!id) return send(res, 404, { error: 'Endpoint not found.' })
        const result = await pool.query('DELETE FROM report_templates WHERE id=$1 AND owner_id=$2', [id, user.id])
        return result.rowCount ? send(res, 200, { ok: true }) : send(res, 404, { error: 'Template not found.' })
      }
      const data = await body(req, TEMPLATE_BODY_LIMIT)
      if (!validTemplate(data)) return send(res, 400, { error: 'Template has invalid fields. Logos must be PNG, JPEG or WebP under 400 KB.' })
      if (req.method === 'POST' && !id) {
        const count = await pool.query('SELECT count(*)::int AS n FROM report_templates WHERE owner_id=$1', [user.id])
        if (count.rows[0].n >= MAX_TEMPLATES) return send(res, 400, { error: `You can keep up to ${MAX_TEMPLATES} templates.` })
        const newId = randomUUID()
        await pool.query('INSERT INTO report_templates(id,owner_id,name,content) VALUES ($1,$2,$3,$4)', [newId, user.id, data.name.trim(), JSON.stringify(data)])
        return send(res, 201, { id: newId })
      }
      if (req.method === 'PUT' && id) {
        const result = await pool.query('UPDATE report_templates SET name=$3,content=$4,updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING id', [id, user.id, data.name.trim(), JSON.stringify(data)])
        return result.rowCount ? send(res, 200, { id }) : send(res, 404, { error: 'Template not found.' })
      }
      return send(res, 404, { error: 'Endpoint not found.' })
    }
    if (path.startsWith('/api/admin/') && user.role !== 'admin') return send(res, 403, { error: 'Administrator access is required.' })
    if (await apiKeys.handleAdmin(req, res, path, user)) return
    if (path === '/api/admin/operations' && req.method === 'GET') {
      await pool.query('SELECT 1')
      return send(res, 200, { ...operations.snapshot(), generatedAt: new Date().toISOString(), database: { status: 'ready', connections: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount }, memory: { rssBytes: process.memoryUsage().rss }, features: { accountRecovery: 'administrator-issued-token', mfa: false, sso: oidc.enabled, multiTenant: false, volumeStorage: objectStorage.enabled, durableInferenceJobs: modelProxy.enabled, readExecution: publicApi.settings.mode, modelUpstreams: modelProxy.upstreams().map(({ host, up, inFlight }) => ({ host, up, inFlight })) } })
    }
    const recoveryMatch = path.match(/^\/api\/admin\/users\/([a-f0-9-]+)\/recovery$/i)
    if (recoveryMatch && UUID.test(recoveryMatch[1]) && req.method === 'POST') {
      const data = await body(req), target = recoveryMatch[1]
      if (typeof data.currentPassword !== 'string' || data.currentPassword.length > 256) return send(res, 400, { error: 'Confirm your administrator password.' })
      if (await rateLimit(`recovery-issue:${user.id}`)) return send(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' }, { 'Retry-After': '900' })
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const accounts = await client.query('SELECT id,role,disabled,password_hash FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[user.id, target]])
        const actor = accounts.rows.find(row => row.id === user.id), account = accounts.rows.find(row => row.id === target)
        if (!actor || actor.disabled || actor.role !== 'admin' || !await verifyPassword(data.currentPassword, actor.password_hash)) { await client.query('ROLLBACK'); return send(res, 403, { error: 'Administrator password is incorrect.' }) }
        if (!account || account.disabled) { await client.query('ROLLBACK'); return send(res, 404, { error: 'Active user not found.' }) }
        const token = newToken(), expiresAt = new Date(Date.now() + 15 * 60000)
        await client.query('UPDATE password_recovery_tokens SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL', [target])
        await client.query('INSERT INTO password_recovery_tokens(token_hash,user_id,created_by,expires_at) VALUES ($1,$2,$3,$4)', [hashToken(token), target, user.id, expiresAt])
        await client.query('INSERT INTO audit_events(actor_id,event_type,subject_id) VALUES ($1,$2,$3)', [user.id, 'account.recovery_issued', target])
        await client.query('COMMIT')
        return send(res, 201, { token, expiresAt: expiresAt.toISOString() })
      } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
    }
    if (path === '/api/admin/access-requests' && req.method === 'GET') {
      let limit,offset
      try { ({limit,offset}=pagination(new URL(req.url, 'http://internal').searchParams)) } catch(error) { return send(res,400,{error:error.message}) }
      const [result,count] = await Promise.all([pool.query('SELECT id,name,email,organization,role,use_case AS "useCase",status,created_at AS "createdAt",reviewed_at AS "reviewedAt" FROM access_requests ORDER BY (status=\'new\') DESC,created_at DESC,id LIMIT $1 OFFSET $2',[limit,offset]),pool.query("SELECT count(*)::int AS total, count(*) FILTER (WHERE status='new')::int AS pending FROM access_requests")])
      return send(res, 200, { requests: result.rows, total: count.rows[0].total, pending: count.rows[0].pending })
    }
    if (path.startsWith('/api/admin/access-requests/') && req.method === 'PATCH') {
      const id = path.slice('/api/admin/access-requests/'.length)
      if (!UUID.test(id)) return send(res, 404, { error: 'Request not found.' })
      const data = await body(req)
      if (!ACCESS_STATUSES.includes(data.status)) return send(res, 400, { error: 'Status must be new, approved or declined.' })
      const result = await pool.query("UPDATE access_requests SET status=$2,reviewed_at=CASE WHEN $2='new' THEN NULL ELSE now() END WHERE id=$1 RETURNING id", [id, data.status])
      if (!result.rowCount) return send(res, 404, { error: 'Request not found.' })
      await audit(user.id, 'access.reviewed', id)
      return send(res, 200, { ok: true })
    }
    if (path === '/api/admin/users' && req.method === 'GET') {
      const params = new URL(req.url, 'http://internal').searchParams
      let limit,offset
      try { ({limit,offset}=pagination(params)) } catch(error) { return send(res,400,{error:error.message}) }
      const [result,count] = await Promise.all([pool.query(`SELECT u.id,u.email,u.role,u.disabled,u.approval,u.signup_source AS "signupSource",(u.email_verified_at IS NOT NULL OR u.signup_source='admin') AS "emailVerified",u.full_name AS "fullName",u.organization,u.job_role AS "jobRole",u.created_at AS "createdAt",u.last_login_at AS "lastSeenAt",COALESCE(u.storage_quota_bytes,$3)::bigint AS "storageQuotaBytes",(COALESCE((SELECT sum(payload_bytes) FROM studies WHERE owner_id=u.id),0)+COALESCE((SELECT sum(size_bytes) FROM volume_objects WHERE owner_id=u.id AND state<>'pending'),0))::bigint AS "storageUsedBytes" FROM users u ORDER BY (u.approval='pending') DESC,u.created_at DESC,u.id LIMIT $1 OFFSET $2`,[limit,offset,defaultQuota()]),pool.query('SELECT count(*)::int AS total FROM users')])
      // Storage figures here leave out dictation feedback (pseudonymous); the account view includes it.
      return send(res, 200, { users: result.rows.map(row => ({ ...row, storageQuotaBytes: Number(row.storageQuotaBytes), storageUsedBytes: Number(row.storageUsedBytes) })), total: count.rows[0].total })
    }
    if (path === '/api/admin/users' && req.method === 'POST') {
      const data = await body(req); const email = normalizeEmail(data.email)
      if (!validEmail(email) || !validPassword(data.password) || !['admin','clinician'].includes(data.role)) return send(res, 400, { error: 'Use a valid email, a 12–256 character password, and admin or clinician role.' })
      if (!await confirmAdmin(user, data.currentPassword)) return send(res, 403, { error: 'Administrator password is incorrect.' })
      const result = await pool.query('INSERT INTO users(id,email,password_hash,role) VALUES ($1,$2,$3,$4) RETURNING id,email,role', [randomUUID(), email, await hashPassword(data.password), data.role])
      await audit(user.id, 'user.created', result.rows[0].id); return send(res, 201, { user: result.rows[0] })
    }
    const userMatch = path.match(/^\/api\/admin\/users\/([a-f0-9-]+)$/i)
    if (userMatch && UUID.test(userMatch[1]) && req.method === 'PATCH') {
      const data = await body(req), target = userMatch[1]
      if (target === user.id && data.disabled === true) return send(res,400,{error:'You cannot disable your own account.'})
      if ('approval' in data) {
        if (Object.keys(data).some(field => field !== 'approval') || data.approval !== 'approved') return send(res,400,{error:'Set approval to "approved" on its own.'})
        const result = await pool.query("UPDATE users SET approval='approved' WHERE id=$1 AND approval='pending' RETURNING email,full_name", [target])
        if (!result.rowCount) return send(res,404,{error:'No pending account with that id.'})
        await audit(user.id,'user.approved',target)
        const approved = notifier.signupApproved({ name: result.rows[0].full_name, email: result.rows[0].email }).catch(error => console.error('Approval email failed:', error?.code || error?.message || 'unknown error'))
        if (waitUntil) waitUntil(approved)
        return send(res,200,{ user: { id: target, approval: 'approved' } })
      }
      if ('storageQuotaBytes' in data) {
        // Storage allowance only: bytes up to 1 TiB, or null for the server default (STORAGE_QUOTA_GB, 10 GiB).
        if (Object.keys(data).some(field => field !== 'storageQuotaBytes') || !validQuota(data.storageQuotaBytes)) return send(res,400,{error:'Set storageQuotaBytes on its own: whole bytes up to 1 TiB, or null for the default.'})
        const result = await pool.query('UPDATE users SET storage_quota_bytes=$2 WHERE id=$1 RETURNING id',[target,data.storageQuotaBytes])
        if (!result.rowCount) return send(res,404,{error:'User not found.'})
        await audit(user.id,'user.storage_quota',target)
        return send(res,200,{ user: { id: target }, storage: await storageUsage(pool,target) })
      }
      if (typeof data.disabled !== 'boolean' && !validPassword(data.password)) return send(res,400,{error:'Supply disabled true/false or a 12–256 character password.'})
      if ('password' in data && !validPassword(data.password)) return send(res,400,{error:'Password must contain 12–256 characters.'})
      if ('password' in data && target === user.id) return send(res,400,{error:'Change your own password from account security.'})
      if ('password' in data && !await confirmAdmin(user, data.currentPassword)) return send(res,403,{error:'Administrator password is incorrect.'})
      const passwordHash = data.password ? await hashPassword(data.password) : null
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        // Administrative lifecycle mutations must not race two administrators into disabling each other.
        const locked = await client.query('SELECT id,disabled FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[[user.id,target]])
        if (locked.rows.find(row=>row.id===user.id)?.disabled !== false) { await client.query('ROLLBACK'); return send(res,401,{error:'Sign in to continue.'}) }
        const result = await client.query('UPDATE users SET disabled=COALESCE($2,disabled),password_hash=COALESCE($3,password_hash) WHERE id=$1 RETURNING id,email,role,disabled',[target,typeof data.disabled === 'boolean' ? data.disabled : null,passwordHash])
        if (!result.rowCount) { await client.query('ROLLBACK'); return send(res,404,{error:'User not found.'}) }
        if (data.disabled === true || passwordHash) await client.query('DELETE FROM sessions WHERE user_id=$1',[target])
        if (data.disabled === true || passwordHash) await client.query('UPDATE password_recovery_tokens SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL',[target])
        if (data.disabled === true) await client.query('UPDATE share_grants SET revoked_at=now() WHERE owner_id=$1 AND revoked_at IS NULL',[target])
        await client.query('INSERT INTO audit_events(actor_id,event_type,subject_id) VALUES ($1,$2,$3)',[user.id,passwordHash ? 'user.password_reset' : data.disabled ? 'user.disabled' : 'user.enabled',target])
        await client.query('COMMIT'); return send(res,200,{user:result.rows[0]})
      } catch(error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
    }
    if (path === '/api/admin/training/summary' && req.method === 'GET') {
      const [cases, dictation, images] = await Promise.all([
        pool.query("SELECT kind,modality,count(*)::int AS n FROM training_cases GROUP BY kind,modality ORDER BY kind,modality"),
        pool.query("SELECT kind,count(*)::int AS n,count(audio)::int AS with_audio FROM dictation_events GROUP BY kind ORDER BY kind"),
        pool.query("SELECT count(*)::int AS n,coalesce(sum(octet_length(bytes)),0)::bigint AS bytes FROM training_images"),
      ])
      return send(res, 200, { enabled: training.enabled(), cases: cases.rows, dictation: dictation.rows, images: images.rows[0] })
    }
    if (path === '/api/admin/training/cases' && req.method === 'GET') {
      let limit, offset
      try { ({ limit, offset } = pagination(new URL(req.url, 'http://internal').searchParams)) } catch (error) { return send(res, 400, { error: error.message }) }
      const result = await pool.query('SELECT id,kind,study_ref AS "studyRef",image_ref AS "imageRef",image_sha256 AS "imageSha256",modality,model,payload,created_at AS "createdAt" FROM training_cases ORDER BY created_at,id LIMIT $1 OFFSET $2', [limit + 1, offset])
      if (offset === 0) await audit(user.id, 'training.exported')
      return send(res, 200, { records: result.rows.slice(0, limit), nextOffset: result.rows.length > limit ? offset + limit : null })
    }
    const trainingImage = path.match(/^\/api\/admin\/training\/images\/([a-f0-9]{64})$/)
    if (trainingImage && req.method === 'GET') {
      const result = await pool.query('SELECT mime,bytes FROM training_images WHERE sha256=$1', [trainingImage[1]])
      if (!result.rows[0]) return send(res, 404, { error: 'Image not found.' })
      res.writeHead(200, { 'Content-Type': result.rows[0].mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); return res.end(result.rows[0].bytes)
    }
    if (path === '/api/admin/training/dictation' && req.method === 'GET') {
      let limit, offset
      try { ({ limit, offset } = pagination(new URL(req.url, 'http://internal').searchParams)) } catch (error) { return send(res, 400, { error: error.message }) }
      const result = await pool.query('SELECT id,kind,user_ref AS "userRef",language,transcript,corrected,error,audio IS NOT NULL AS "hasAudio",audio_mime AS "audioMime",created_at AS "createdAt" FROM dictation_events ORDER BY created_at,id LIMIT $1 OFFSET $2', [limit + 1, offset])
      return send(res, 200, { records: result.rows.slice(0, limit), nextOffset: result.rows.length > limit ? offset + limit : null })
    }
    const dictationAudio = path.match(/^\/api\/admin\/training\/dictation\/(\d{1,18})\/audio$/)
    if (dictationAudio && req.method === 'GET') {
      const result = await pool.query('SELECT audio,audio_mime FROM dictation_events WHERE id=$1 AND audio IS NOT NULL', [dictationAudio[1]])
      if (!result.rows[0]) return send(res, 404, { error: 'Audio not found.' })
      res.writeHead(200, { 'Content-Type': result.rows[0].audio_mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); return res.end(result.rows[0].audio)
    }
    if (path === '/api/admin/metrics' && req.method === 'GET') {
      const [users, studies, shares, events] = await Promise.all([
        pool.query("SELECT count(*)::int AS total,count(*) FILTER (WHERE last_login_at>now()-interval '30 days')::int AS active FROM users"),
        pool.query('SELECT count(*)::int AS total,COALESCE(sum(image_count),0)::int AS images,count(*) FILTER (WHERE has_report)::int AS reports,count(*) FILTER (WHERE report_signed)::int AS signed FROM studies'),
        pool.query('SELECT count(*) FILTER (WHERE revoked_at IS NULL AND expires_at>now())::int AS active,count(*) FILTER (WHERE revoked_at IS NOT NULL)::int AS revoked FROM share_grants'),
        pool.query("SELECT count(*)::int AS total FROM audit_events WHERE created_at>now()-interval '30 days'")])
      const s = studies.rows[0]
      return send(res, 200, { scope: 'organization', generatedAt: new Date().toISOString(), browserLocalExcluded: true, users: { total: users.rows[0].total, active30d: users.rows[0].active }, studies: { total: s.total }, images: { total: s.images }, reports: { total: s.reports, signed: s.signed }, shares: shares.rows[0], jobs: { queued: 0, running: 0, failed: 0, available: false }, events: { total30d: events.rows[0].total } })
    }
    if (path === '/api/admin/audit' && req.method === 'GET') {
      const params = new URL(req.url, 'http://internal').searchParams
      let limit, offset
      try { ({ limit, offset } = pagination(params)) } catch (error) { return send(res, 400, { error: error.message }) }
      const filter = auditFilter(params)
      const [events, count, types] = await Promise.all([
        pool.query(`SELECT e.id::text,e.event_type AS "eventType",u.email AS "actorEmail",e.subject_id AS "subjectId",e.created_at AS "createdAt" FROM audit_events e LEFT JOIN users u ON u.id=e.actor_id WHERE ${filter.where} ORDER BY e.created_at DESC,e.id DESC LIMIT $3 OFFSET $4`, [...filter.values, limit, offset]),
        pool.query(`SELECT count(*)::int AS total FROM audit_events e WHERE ${filter.where}`, filter.values),
        pool.query("SELECT DISTINCT event_type FROM audit_events WHERE created_at>now()-interval '365 days' ORDER BY 1")])
      return send(res, 200, { events: events.rows, total: count.rows[0].total, types: types.rows.map(row => row.event_type) })
    }
    if (path === '/api/admin/audit.csv' && req.method === 'GET') {
      const filter = auditFilter(new URL(req.url, 'http://internal').searchParams)
      const result = await pool.query(`SELECT e.created_at,e.event_type,u.email,e.actor_id,e.subject_id FROM audit_events e LEFT JOIN users u ON u.id=e.actor_id WHERE ${filter.where} ORDER BY e.created_at DESC,e.id DESC LIMIT 10000`, filter.values)
      await audit(user.id, 'audit.exported')
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="radgenis-audit-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' })
      return res.end(toCsv(['time_utc', 'event', 'actor_email', 'actor_id', 'subject_id'], result.rows.map(row => [row.created_at.toISOString(), row.event_type, row.email, row.actor_id, row.subject_id])))
    }
    if (path === '/api/admin/reviews' && req.method === 'GET') {
      const [findings, reports] = await Promise.all([
        pool.query(`SELECT i.img->>'sourceModality' AS source_modality,i.img->'analysis'->>'modality' AS modality,f.item->>'category' AS category,i.img->'analysis'->>'model' AS model,f.item->>'review' AS review,count(*)::int AS n FROM studies s CROSS JOIN LATERAL ${IMAGES} AS i(img) CROSS JOIN LATERAL ${FINDINGS} AS f(item) GROUP BY 1,2,3,4,5`),
        pool.query("SELECT count(*) FILTER (WHERE report_signed)::int AS signed,count(*) FILTER (WHERE report_signed AND payload->'report'->>'edited'='true')::int AS edited FROM studies")])
      return send(res, 200, { generatedAt: new Date().toISOString(), ...summarizeReviews(findings.rows), reports: reports.rows[0] })
    }
    if (path === '/api/admin/reviews/export' && req.method === 'GET') {
      const params = new URL(req.url, 'http://internal').searchParams
      let limit, offset
      try { ({ limit, offset } = pagination(params)) } catch (error) { return send(res, 400, { error: error.message }) }
      const result = await pool.query(`SELECT s.id AS study_id,i.img->>'id' AS image_id,i.img->>'sourceModality' AS source_modality,(i.img->'analysis') - 'rawText'::text - 'heatmaps'::text - 'classifierProbs'::text AS analysis,s.payload->'report'->>'signed' AS signed,s.payload->'report'->>'edited' AS edited FROM studies s CROSS JOIN LATERAL ${IMAGES} WITH ORDINALITY AS i(img,ord) WHERE jsonb_typeof(i.img->'analysis')='object' ORDER BY s.created_at,s.id,i.ord LIMIT $1 OFFSET $2`, [limit + 1, offset])
      if (offset === 0) await audit(user.id, 'reviews.exported')
      return send(res, 200, { records: result.rows.slice(0, limit).map(reviewRecord), nextOffset: result.rows.length > limit ? offset + limit : null })
    }
    // The signed-in user's storage allowance and what uses it (shown in Settings and the sidebar).
    // Account profile: name (printed on signed reports), centre, location, machines, photo and centre logo, plus usage.
    if (path === '/api/account/profile' && req.method === 'GET') {
      const [profile, usage, storage] = await Promise.all([readProfile(pool, user.id), readUsage(pool, user.id), storageUsage(pool, user.id)])
      return send(res, 200, { profile, usage, storage, plan: { name: 'Research preview', price: 'Free during the preview', readsPerDay: modelProxy.enabled ? modelProxy.limit : 0 } })
    }
    if (path === '/api/account/profile' && req.method === 'PATCH') {
      const parsed = parseProfile(await body(req, 1024 * 1024))
      if (parsed.error) return send(res, 400, { error: parsed.error })
      await writeProfile(pool, user.id, parsed.value)
      await audit(user.id, 'account.profile_updated')
      const profile = await readProfile(pool, user.id)
      return send(res, 200, { user: { ...user, fullName: profile.fullName }, profile })
    }
    if (path.startsWith('/api/patients') && await patientRoutes(req, res, path, user)) return
    // The signed-in user's profile photo as an image (for the avatar in page headers); 404 when none is set.
    if (path === '/api/account/avatar' && req.method === 'GET') {
      const row = (await pool.query('SELECT avatar FROM users WHERE id=$1', [user.id])).rows[0]
      const m = row?.avatar && /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(row.avatar)
      if (!m) return send(res, 404, { error: 'No profile photo.' })
      const bytes = Buffer.from(m[2], 'base64')
      const etag = `"${createHash('sha256').update(bytes).digest('hex').slice(0, 20)}"`
      const headers = { ETag: etag, 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" }
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end() }
      res.writeHead(200, { ...headers, 'Content-Type': m[1], 'Content-Length': bytes.length })
      return res.end(bytes)
    }
    if (path === '/api/account/storage' && req.method === 'GET') return send(res, 200, await storageUsage(pool, user.id))
    if (path === '/api/studies' && req.method === 'GET') {
      const params = new URL(req.url,'http://internal').searchParams
      let limit,offset
      try { ({limit,offset}=pagination(params)) } catch(error) { return send(res,400,{error:error.message}) }
      // ?patientId= narrows to one patient (patient history); matching ignores surrounding spaces, as the app does.
      const patientId = (params.get('patientId') ?? '').trim()
      if (patientId.length > 64) return send(res,400,{error:'patientId must be 64 characters or fewer.'})
      const where = patientId ? "owner_id=$1 AND btrim(payload->'patient'->>'patientId')=$4" : 'owner_id=$1'
      const args = patientId ? [user.id,limit,offset,patientId] : [user.id,limit,offset]
      const [result,count] = await Promise.all([pool.query(`SELECT id,payload->>'title' AS title,payload->'patient'->>'name' AS "patientName",payload->'patient'->>'patientId' AS "patientId",payload->'patient'->>'studyDate' AS "studyDate",image_count AS "imageCount",has_report AS "hasReport",report_signed AS "reportSigned",revision,updated_at AS "updatedAt" FROM studies WHERE ${where} ORDER BY updated_at DESC,id LIMIT $2 OFFSET $3`, args),pool.query(`SELECT count(*)::int AS total FROM studies WHERE ${where.replace('$4','$2')}`, patientId ? [user.id,patientId] : [user.id])])
      return send(res, 200, { studies: result.rows, total:count.rows[0].total })
    }
    if (path === '/api/studies' && req.method === 'POST') {
      const data = await body(req, (process.env.VERCEL ? 4 : 25) * 1024 * 1024)
      if (!validStudy(data)) return send(res, 400, { error: 'The study has invalid patient, image, analysis or report fields. Export a valid Skanda study and retry.' })
      const expected = expectedRevision(req.headers['x-study-revision'])
      if (expected === null) return send(res, 400, { error: 'X-Study-Revision must be "new" or a positive integer.' })
      // Lock the row so the revision check and the write cannot interleave with another save.
      const client = await pool.connect()
      let outcome
      try { outcome = await writeStudy(client, user.id, data, expected) } finally { client.release() }
      if (outcome.status !== 200) return send(res, outcome.status, outcome.body)
      const { revision } = outcome.body
      if (revision === 1) {
        const first = Array.isArray(data.images) ? data.images[0] : undefined
        const modality = String(first?.sourceModality || first?.analysis?.modality || '').slice(0, 16)
        pool.query("INSERT INTO usage_events(user_id,kind,modality) VALUES ($1,'study_created',$2)", [user.id, modality]).catch(() => {})
      }
      await audit(user.id, 'study.saved', data.id); return send(res, 200, { id: data.id, revision })
    }
    if (path === '/api/shared/import' && req.method === 'POST') {
      // A signed-in recipient copies the shared scans into their own account as a new study they fully control.
      const opened = await unlockShare(req, await body(req, 1024), 'g.snapshot_study')
      if (opened.status) return send(res, opened.status, opened.body, opened.headers)
      if (!opened.grant.snapshot_study) return send(res, 409, { error: 'This share does not include the scans, so there is nothing to report on. Ask the sender to share again with scans included.' })
      const copy = recipientCopy(opened.grant.snapshot_study, randomUUID(), Date.now())
      if (!validStudy(copy)) return send(res, 422, { error: 'This shared study could not be copied into your workspace.' })
      const client = await pool.connect()
      let outcome
      try { outcome = await writeStudy(client, user.id, copy, 'new') } finally { client.release() }
      if (outcome.status !== 200) return send(res, outcome.status, outcome.body)
      await audit(user.id, 'share.imported', opened.grant.id)
      return send(res, 201, { id: copy.id })
    }
    const shareMatch = path.match(/^\/api\/studies\/([a-f0-9-]+)\/shares$/i)
    if (shareMatch && UUID.test(shareMatch[1]) && ['GET','POST'].includes(req.method)) {
      const study = await pool.query('SELECT payload FROM studies WHERE id=$1 AND owner_id=$2', [shareMatch[1],user.id])
      if (!study.rows[0]) return req.method === 'GET' ? send(res, 200, { shares: [] }) : send(res, 404, { error: 'Study not found.' })
      if (req.method === 'GET') {
        const result = await pool.query(`SELECT g.id,g.expires_at AS "expiresAt",g.revoked_at AS "revokedAt",g.created_at AS "createdAt",(g.passcode_hash IS NOT NULL) AS passcode,o.opens::int AS "openCount",o.last AS "lastOpenedAt" FROM share_grants g LEFT JOIN LATERAL (SELECT count(*) AS opens,max(created_at) AS last FROM audit_events WHERE event_type='share.opened' AND subject_id=g.id::text) o ON true WHERE g.study_id=$1 AND g.owner_id=$2 ORDER BY g.created_at DESC`, [shareMatch[1],user.id])
        return send(res, 200, { shares: result.rows })
      }
      const data = await body(req)
      if (!Number.isInteger(data.expiresInHours) || data.expiresInHours < 1 || data.expiresInHours > 168 || typeof data.includeIdentity !== 'boolean' || typeof data.includeImages !== 'boolean' || (data.passcode !== undefined && typeof data.passcode !== 'boolean')) return send(res, 400, { error: 'Choose expiry from 1 to 168 hours and explicit identity/image options.' })
      const token = newToken(), id = randomUUID(), expiresAt = new Date(Date.now() + data.expiresInHours * 3600000)
      // A server-generated 6-digit code: shown to the sharer once, stored only as a hash.
      const passcode = data.passcode ? String(randomInt(0, 1000000)).padStart(6, '0') : null
      await pool.query('INSERT INTO share_grants(id,owner_id,study_id,token_hash,expires_at,snapshot_html,passcode_hash,snapshot_study) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [id,user.id,shareMatch[1],hashToken(token),expiresAt,sharedDocument(study.rows[0].payload,data),passcode ? await hashPassword(passcode) : null,sharedStudy(study.rows[0].payload,data)])
      await audit(user.id, 'share.created', id)
      return send(res, 201, { share: { id, expiresAt: expiresAt.toISOString(), url: `${publicOrigin}/shared#${token}`, ...(passcode ? { passcode } : {}) } })
    }
    if (path.startsWith('/api/shares/') && req.method === 'DELETE') {
      const id = path.slice('/api/shares/'.length)
      if (!UUID.test(id)) return send(res, 400, { error: 'Invalid share ID.' })
      const result = await pool.query('UPDATE share_grants SET revoked_at=COALESCE(revoked_at,now()) WHERE id=$1 AND owner_id=$2 RETURNING id', [id,user.id])
      if (!result.rowCount) return send(res, 404, { error: 'Share not found.' })
      await audit(user.id, 'share.revoked', id); return send(res, 200, { ok: true })
    }
    if (path.startsWith('/api/studies/') && req.method === 'GET') {
      const id = path.slice('/api/studies/'.length)
      if (!UUID.test(id)) return send(res,400,{error:'Invalid study ID.'})
      const result = await pool.query('SELECT payload,revision FROM studies WHERE id=$1 AND owner_id=$2',[id,user.id])
      return result.rows[0] ? send(res,200,{study:result.rows[0].payload,revision:result.rows[0].revision}) : send(res,404,{error:'Study not found.'})
    }
    if (path.startsWith('/api/studies/') && req.method === 'DELETE') {
      const id = path.slice('/api/studies/'.length)
      if (!UUID.test(id)) return send(res, 400, { error: 'Invalid study ID.' })
      const result = await pool.query('DELETE FROM studies WHERE id=$1 AND owner_id=$2', [id,user.id])
      if (!result.rowCount) return send(res, 404, { error: 'Study not found.' })
      await audit(user.id, 'study.deleted', id); return send(res, 200, { ok: true })
    }
    return send(res, 404, { error: 'Endpoint not found.' })
  } catch (error) {
    if (error.code === '23505') return send(res, 409, { error: 'This record already exists.' })
    if (error.status) return send(res, error.status, { error: error.message })
    // Vercel's lazy body parser reports malformed or oversized bodies with statusCode.
    if (error.statusCode === 400 || error.statusCode === 413) return send(res, error.statusCode, { error: error.statusCode === 413 ? 'Request exceeds the allowed size' : 'Request must contain a JSON object' })
    console.error(JSON.stringify({ event: 'http.error', requestId, code: error.code || error.name }))
    if (!res.headersSent) send(res, 503, { error: 'Service unavailable. Please retry.' })
  }
}
if (!process.env.VERCEL) {
const server = http.createServer(handler)
server.requestTimeout = 30000
server.headersTimeout = 15000
server.listen(port, '0.0.0.0', () => console.log(`RadGenis API listening on ${port}`))
const cleanupTimer = setInterval(() => { cleanup().catch(() => {}) }, 3600000).unref()
for (const signal of ['SIGTERM','SIGINT']) process.on(signal, () => { clearInterval(cleanupTimer); server.close(() => { pool.end().then(() => process.exit(0)) }); setTimeout(() => process.exit(1), 10000).unref() })
}
