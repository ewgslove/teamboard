import type { Pool } from 'pg'
import { transaction } from '../transaction.ts'
import { digest, randomKey, type createOAuth } from './oauth.ts'

type OAuth = ReturnType<typeof createOAuth>
type Device = Awaited<ReturnType<OAuth['startDevice']>>
type Attempt = {
  state_value: string | null
  verifier: string
  device_code: string | null
  expired: boolean
  early: boolean
}

// WEB-05–09. Два экземпляра Web могут продолжить один вход.
// Ключ из cookie и код, который видит пользователь, не сохраняются в открытом виде.
export function loginAttempts(pool: Pool, key: (browser: string) => string) {
  async function begin(previous: string | null, device?: Device, verifier = randomKey()) {
    await pool.query('DELETE FROM web_login_attempts WHERE expires_at <= now()')
    const state = randomKey()
    const values = [digest(state), verifier, device ? null : state, device?.deviceCode,
      device?.interval, device?.expiresIn]
    if (previous) {
      // Для провайдера продолжаем незаконченный вход. Для нового кода меняем и verifier.
      const { rows } = await pool.query<Attempt>(
        `UPDATE web_login_attempts SET
           expires_at = now() + interval '10 minutes',
           state_hash = CASE WHEN state_value IS NOT NULL AND $3::text IS NOT NULL THEN state_hash ELSE $1 END,
           verifier = CASE WHEN state_value IS NOT NULL AND $3 IS NOT NULL THEN verifier ELSE $2 END,
           state_value = COALESCE(CASE WHEN $3 IS NOT NULL THEN state_value END, $3),
           device_code = $4, poll_seconds = $5, last_poll_at = NULL,
           code_until = now() + $6 * interval '1 second'
         WHERE browser_hash = $7 AND expires_at > now() RETURNING state_value, verifier`,
        [...values, key(previous)]
      )
      if (rows.length) return { browser: previous, state: rows[0].state_value, verifier: rows[0].verifier }
    }
    const browser = randomKey()
    await pool.query(
      `INSERT INTO web_login_attempts
       (state_hash, verifier, state_value, device_code, poll_seconds, code_until, browser_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + $6 * interval '1 second', $7, now() + interval '10 minutes')`,
      [...values, key(browser)]
    )
    return { browser, state: device ? null : state, verifier }
  }

  async function consume(browser: string | null) {
    if (!browser) return
    // Одноразовая попытка завершается и при неверном state.
    const { rows } = await pool.query<{ state_hash: string; verifier: string }>(
      `DELETE FROM web_login_attempts WHERE browser_hash = $1 AND expires_at > now()
       AND state_value IS NOT NULL RETURNING state_hash, verifier`,
      [key(browser)]
    )
    return rows[0]
  }

  async function poll(browser: string, oauth: OAuth) {
    const hash = key(browser)
    return transaction(pool, async (db) => {
      // Блокируется одна попытка. Параллельный опрос не сможет обменять тот же код.
      const { rows } = await db.query<Attempt>(
        `SELECT verifier, device_code, code_until <= clock_timestamp() AS expired,
          last_poll_at + poll_seconds * interval '1 second' > clock_timestamp() AS early
         FROM web_login_attempts WHERE browser_hash = $1 AND expires_at > now() FOR UPDATE`,
        [hash]
      )
      const attempt = rows[0]
      if (!attempt) return 'unauthorized' as const
      if (!attempt.device_code) return 'invalid_request' as const
      const result = attempt.expired ? 'expired_token' : attempt.early ? 'slow_down'
        : await oauth.pollDevice(attempt.device_code, attempt.verifier)
      if (result === 'slow_down' || result === 'authorization_pending') {
        await db.query(
          `UPDATE web_login_attempts SET last_poll_at = clock_timestamp(),
             poll_seconds = poll_seconds + $2 WHERE browser_hash = $1`,
          [hash, result === 'slow_down' ? 5 : 0]
        )
      } else {
        await db.query('DELETE FROM web_login_attempts WHERE browser_hash = $1', [hash])
      }
      return result
    })
  }
  return { begin, consume, poll }
}
