import { loginAttempts } from './attempts.ts'
import { transaction } from '../transaction.ts'
import { randomUUID } from 'node:crypto'
import type { Request, Response } from 'express'
import type { Pool, PoolClient } from 'pg'
import { ApiError, type Person } from '../../shared/model.ts'
import { digest, InvalidGrant, randomKey, type AuthOptions, type Tokens, type createOAuth } from './oauth.ts'

type Session = { userId: string; accessToken?: string }

interface Row {
  user_id: string
  access_token: string | null
  refresh_token: string | null
  valid_until: Date | null
}

const lifetime = 7 * 24 * 60 * 60 * 1000
const browserLifetime = 90 * 24 * 60 * 60 * 1000

// Сам идентификатор сессии есть только у браузера. В БД используются хэши.
function cookie(req: Request, name: string) {
  const part = req.headers.cookie
    ?.split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(name + '='))
  const value = part?.slice(name.length + 1)
  return value && /^[a-zA-Z0-9_-]{43}$/.test(value) ? value : null
}

export async function createSessions(
  pool: Pool,
  options: AuthOptions,
  oauth?: ReturnType<typeof createOAuth>
) {
  // Два экземпляра Web могут стартовать одновременно на пустой БД.
  await pool.query(`
    SELECT pg_advisory_xact_lock(hashtext('web_sessions_init'));
    CREATE TABLE IF NOT EXISTS web_sessions (
      session_hash text PRIMARY KEY,
      user_id text NOT NULL,
      expires_at timestamptz NOT NULL,
      access_token text, refresh_token text, valid_until timestamptz,
      device_decision text
    );
    ALTER TABLE web_sessions
      ADD COLUMN IF NOT EXISTS realm text,
      ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN IF NOT EXISTS token_type text,
      ADD COLUMN IF NOT EXISTS expires_in integer,
      ADD COLUMN IF NOT EXISTS token_scope text,
      ADD COLUMN IF NOT EXISTS account_token text,
      ADD COLUMN IF NOT EXISTS account_until timestamptz;
    CREATE TABLE IF NOT EXISTS web_login_attempts (
      browser_hash text PRIMARY KEY,
      state_hash text NOT NULL,
      verifier text NOT NULL,
      expires_at timestamptz NOT NULL
    );
    ALTER TABLE web_login_attempts
      ADD COLUMN IF NOT EXISTS state_value text,
      ADD COLUMN IF NOT EXISTS device_code text,
      ADD COLUMN IF NOT EXISTS code_until timestamptz,
      ADD COLUMN IF NOT EXISTS poll_seconds integer,
      ADD COLUMN IF NOT EXISTS last_poll_at timestamptz;
  `)

  const flags = {
    httpOnly: true,
    secure: options.origin.startsWith('https:'),
    sameSite: 'lax' as const,
    path: '/',
  }
  const prefix = flags.secure ? '__Host-tb_' : 'tb_'
  const sessionName = oauth ? 'session_id' : prefix + 'session'
  const attemptName = 'auth_session_id'
  const attemptFlags = { ...flags, path: '/login' }
  const profilesName = prefix + 'demo_profiles'
  const environment = [options.mode, options.issuer, options.clientId, options.resource].join('|')
  const key = (id: string) => digest(environment + ':' + id)
  const sessionKey = (req: Request) => {
    const id = cookie(req, sessionName)
    return id ? key(id) : null
  }

  const attempts = loginAttempts(pool, key)
  const attemptId = (req: Request) => cookie(req, attemptName)
  function clearAttempt(res: Response) {
    res.cookie(attemptName, '', { ...attemptFlags, maxAge: 0 })
  }
  function clearSession(res: Response) {
    res.cookie(sessionName, '', { ...flags, maxAge: 0 })
  }
  async function beginLogin(req: Request, res: Response, device?: Parameters<typeof attempts.begin>[1], verifier?: string) {
    const attempt = await attempts.begin(attemptId(req), device, verifier)
    res.cookie(attemptName, attempt.browser, attemptFlags)
    return attempt
  }

  async function end(req: Request, res: Response, allForUser?: string) {
    const attempt = attemptId(req)
    if (attempt) await pool.query('DELETE FROM web_login_attempts WHERE browser_hash = $1', [key(attempt)])
    if (oauth) clearAttempt(res)
    const hash = sessionKey(req)
    const result = await pool.query(
      `DELETE FROM web_sessions WHERE session_hash = $1 OR (realm = $2 AND user_id = $3)
       RETURNING CASE WHEN session_hash = $1 THEN refresh_token END AS refresh_token`,
      [hash, digest(environment), allForUser]
    )
    clearSession(res)
    const refresh = result.rows.find((row) => row.refresh_token)?.refresh_token
    if (refresh && oauth) await oauth.revoke(refresh).catch(() => undefined)
  }

  async function issueSession(db: Pool | PoolClient, userId: string, tokens?: Tokens) {
    const id = randomKey()
    await db.query('DELETE FROM web_sessions WHERE expires_at <= now()')
    await db.query(
      `
      INSERT INTO web_sessions (session_hash, user_id, expires_at, access_token, refresh_token, valid_until,
                                 realm, token_type, expires_in, token_scope)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        key(id),
        userId,
        new Date(Date.now() + lifetime),
        tokens?.accessToken,
        tokens?.refreshToken,
        tokens?.validUntil,
        digest(environment),
        tokens && 'Bearer',
        tokens?.expiresIn,
        tokens?.scope,
      ]
    )
    return id
  }

  async function start(req: Request, res: Response, userId: string, tokens?: Tokens) {
    if (sessionKey(req)) await end(req, res)
    const id = await issueSession(pool, userId, tokens)
    res.cookie(sessionName, id, { ...flags, maxAge: lifetime })
  }

  // Принимаем только ключи, которые Web выдал до отправки формы.
  async function verifiedBrowser(req: Request) {
    const browser = cookie(req, profilesName)
    if (!browser || options.mode !== 'demo') return null
    const hash = key(browser)
    const result = await pool.query(
      'SELECT 1 FROM web_demo_browsers WHERE browser_hash = $1 AND expires_at > now()',
      [hash]
    )
    return result.rowCount ? hash : null
  }

  // Смена локального аккаунта не сбрасывает список профилей этого браузера.
  async function demoUsers(req: Request, res?: Response) {
    if (options.mode !== 'demo') return []
    const hash = await verifiedBrowser(req)
    if (!hash) {
      if (res) {
        const browser = randomKey()
        await pool.query('INSERT INTO web_demo_browsers (browser_hash, expires_at) VALUES ($1, $2)', [
          key(browser),
          new Date(Date.now() + browserLifetime),
        ])
        res.cookie(profilesName, browser, { ...flags, maxAge: browserLifetime })
      }
      return []
    }
    const { rows } = await pool.query<Person>(
      'SELECT id, name FROM web_demo_profiles WHERE browser_hash = $1 ORDER BY created_at, id',
      [hash]
    )
    return rows
  }

  async function addDemoUser(req: Request, res: Response, name: string, requestId: string) {
    const hash = await verifiedBrowser(req)
    if (!hash) throw new ApiError(400, 'Обновите страницу и повторите попытку.')
    // Профиль и смена сессии сохраняются вместе. При повторном запросе
    // выдаём новую сессию только тому же браузеру и для того же имени.
    const id = await transaction(pool, async (db) => {
      await db.query(
        `INSERT INTO web_demo_profiles (id, name, browser_hash, request_id)
         VALUES ($1, $2, $3, $4) ON CONFLICT (request_id) DO NOTHING`,
        [randomUUID(), name, hash, requestId]
      )
      const { rows } = await db.query<{ id: string }>(
        'SELECT id FROM web_demo_profiles WHERE request_id = $1 AND browser_hash = $2 AND name = $3',
        [requestId, hash, name]
      )
      if (!rows.length) throw new ApiError(409, 'Этот запрос уже использован для другого профиля.')
      await db.query('DELETE FROM web_sessions WHERE session_hash = $1', [sessionKey(req)])
      return issueSession(db, rows[0].id)
    })
    res.cookie(sessionName, id, { ...flags, maxAge: lifetime })
  }

  const select = `SELECT user_id, access_token, refresh_token, valid_until FROM web_sessions
                  WHERE session_hash = $1 AND expires_at > now()`

  async function session(req: Request, res?: Response): Promise<Session | null> {
    const actor = await readSession(req)
    if (!actor && res && oauth && req.headers.cookie?.split(';').some(c => c.trim().startsWith(sessionName + '='))) {
      clearSession(res)
    }
    return actor
  }

  async function readSession(req: Request): Promise<Session | null> {
    const hash = sessionKey(req)
    if (!hash) return null
    const row = (await pool.query<Row>(select, [hash])).rows[0]
    if (!row) return null
    if (!oauth) return { userId: row.user_id }
    if (row.valid_until && row.valid_until.getTime() > Date.now() && row.access_token) {
      return { userId: row.user_id, accessToken: row.access_token }
    }

    // AUT-29. Refresh-токен одноразовый. Пока один экземпляр обновляет его,
    // другой ждёт блокировку этой строки и затем читает уже новую пару.
    const db = await pool.connect()
    try {
      await db.query('BEGIN')
      const current = (await db.query<Row>(select + ' FOR UPDATE', [hash])).rows[0]
      if (!current?.refresh_token) throw new InvalidGrant()
      let accessToken = current.access_token
      if (!current.valid_until || current.valid_until.getTime() <= Date.now() || !accessToken) {
        const tokens = await oauth.refresh(current.refresh_token)
        if (tokens.userId !== current.user_id) throw new InvalidGrant()
        await db.query(
          `UPDATE web_sessions SET access_token = $2, refresh_token = $3, valid_until = $4,
             expires_in = $5, token_scope = $6, account_token = NULL, account_until = NULL
           WHERE session_hash = $1`,
          [hash, tokens.accessToken, tokens.refreshToken, tokens.validUntil, tokens.expiresIn, tokens.scope]
        )
        accessToken = tokens.accessToken
      }
      await db.query('COMMIT')
      return { userId: current.user_id, accessToken }
    } catch (error) {
      if (error instanceof InvalidGrant) {
        await db.query('DELETE FROM web_sessions WHERE session_hash = $1', [hash])
        await db.query('COMMIT')
        return null
      }
      await db.query('ROLLBACK')
      throw error
    } finally {
      db.release()
    }
  }

  // WEB-07.1. Для профиля нужен отдельный токен сервера авторизации.
  async function account(req: Request, actor: Session) {
    if (!oauth || !actor.accessToken) throw new InvalidGrant()
    const hash = sessionKey(req)
    return transaction(pool, async (db) => {
      const { rows } = await db.query(
        `SELECT account_token, account_until, access_token FROM web_sessions
         WHERE session_hash = $1 AND user_id = $2 AND expires_at > now() FOR UPDATE`,
        [hash, actor.userId]
      )
      const current = rows[0]
      if (!current) throw new InvalidGrant()
      let accountToken: string = current.account_token
      if (!accountToken || !(current.account_until > new Date())) {
        const grant = await oauth.exchangeAccount({ userId: actor.userId, accessToken: current.access_token })
        accountToken = grant.token
        await db.query('UPDATE web_sessions SET account_token = $2, account_until = $3 WHERE session_hash = $1',
          [hash, accountToken, grant.validUntil])
      } else {
        await oauth.verifyAccountToken(actor.userId, accountToken)
      }
      return { userId: actor.userId, accountToken }
    })
  }
  return {
    beginLogin, attempts, attemptId, clearAttempt, end, start, sessionKey,
    session, account, demoUsers, addDemoUser,
  }
}
