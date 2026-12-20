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
const loginWindow = 5 * 60 * 1000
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
    CREATE TABLE IF NOT EXISTS web_login_attempts (
      browser_hash text PRIMARY KEY,
      state_hash text NOT NULL,
      verifier text NOT NULL,
      expires_at timestamptz NOT NULL
    );
  `)

  const flags = {
    httpOnly: true,
    secure: options.origin.startsWith('https:'),
    sameSite: 'lax' as const,
    path: '/',
  }
  const prefix = flags.secure ? '__Host-tb_' : 'tb_'
  const sessionName = prefix + 'session'
  const attemptName = prefix + 'login'
  const profilesName = prefix + 'demo_profiles'
  const environment = [options.mode, options.issuer, options.clientId, options.resource].join('|')
  const key = (id: string) => digest(environment + ':' + id)
  const sessionKey = (req: Request) => {
    const id = cookie(req, sessionName)
    return id ? key(id) : null
  }

  async function beginLogin(res: Response, state: string, verifier: string) {
    const browser = randomKey()
    await pool.query('DELETE FROM web_login_attempts WHERE expires_at <= now()')
    await pool.query(`INSERT INTO web_login_attempts VALUES ($1, $2, $3, $4)`, [
      key(browser),
      digest(state),
      verifier,
      new Date(Date.now() + loginWindow),
    ])
    res.cookie(attemptName, browser, { ...flags, maxAge: loginWindow })
  }

  async function takeVerifier(req: Request, res: Response, state: string): Promise<string | null> {
    const browser = cookie(req, attemptName)
    if (!browser) return null
    // DELETE RETURNING не позволит двум обработчикам использовать один callback.
    const result = await pool.query(
      `
      DELETE FROM web_login_attempts
      WHERE browser_hash = $1 AND state_hash = $2 AND expires_at > now()
      RETURNING verifier`,
      [key(browser), digest(state)]
    )
    if (result.rowCount) res.clearCookie(attemptName, flags)
    return result.rows[0]?.verifier ?? null
  }

  async function end(req: Request, res: Response) {
    const attempt = cookie(req, attemptName)
    if (attempt) {
      await pool.query('DELETE FROM web_login_attempts WHERE browser_hash = $1', [key(attempt)])
      res.clearCookie(attemptName, flags)
    }
    const result = await pool.query(
      'DELETE FROM web_sessions WHERE session_hash = $1 RETURNING refresh_token',
      [sessionKey(req)]
    )
    res.clearCookie(sessionName, flags)
    // Выход из Web уже состоялся. Поддержка отзыва в ядре пока необязательна.
    const refresh = result.rows[0]?.refresh_token
    if (refresh && oauth) await oauth.revoke(refresh).catch(() => undefined)
  }

  async function issueSession(db: Pool | PoolClient, userId: string, tokens?: Tokens) {
    const id = randomKey()
    await db.query('DELETE FROM web_sessions WHERE expires_at <= now()')
    await db.query(
      `
      INSERT INTO web_sessions (session_hash, user_id, expires_at, access_token, refresh_token, valid_until)
      VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        key(id),
        userId,
        new Date(Date.now() + lifetime),
        tokens?.accessToken,
        tokens?.refreshToken,
        tokens?.validUntil,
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

  // Смена учебного аккаунта не сбрасывает список профилей этого браузера.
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
    const { transaction } = await import('../demo/index.ts')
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

  async function session(req: Request): Promise<Session | null> {
    const hash = sessionKey(req)
    if (!hash) return null
    const row = (await pool.query<Row>(select, [hash])).rows[0]
    if (!row) return null
    if (!oauth) return { userId: row.user_id }
    if (row.valid_until && row.valid_until.getTime() > Date.now() && row.access_token) {
      return { userId: row.user_id, accessToken: row.access_token }
    }

    // AUT008. Refresh-токен одноразовый. Пока один экземпляр обновляет его,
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
          `UPDATE web_sessions SET access_token = $2, refresh_token = $3, valid_until = $4
                        WHERE session_hash = $1`,
          [hash, tokens.accessToken, tokens.refreshToken, tokens.validUntil]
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

  return { beginLogin, takeVerifier, end, start, sessionKey, session, demoUsers, addDemoUser }
}
