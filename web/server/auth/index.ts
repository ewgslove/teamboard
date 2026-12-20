import { Router, type Request, type Response } from 'express'
import type { Pool } from 'pg'
import { z } from 'zod'
import {
  coreResource,
  createOAuth,
  formHeaders,
  InvalidGrant,
  randomKey,
  requestOptions,
  type AuthOptions,
} from './oauth.ts'
import { createSessions } from './sessions.ts'
import { demoProfiles } from '../../shared/demoProfiles.ts'
import { demoProfile } from '../validation.ts'
import { ApiError } from '../../shared/model.ts'

export type { AuthOptions }

const messages = {
  invalid_request: 'Проверьте данные запроса.',
  invalid_user_code: 'Не удалось найти этот код. Проверьте его на устройстве.',
  expired_token: 'Код истёк. Запросите новый на устройстве.',
  unauthorized: 'Для продолжения войдите в аккаунт.',
  unavailable: 'Сервер авторизации временно недоступен.',
}

function fail(res: Response, code: keyof typeof messages) {
  const status = code === 'unauthorized' ? 401 : code === 'unavailable' ? 502 : 400
  res.status(status).json({ code, error: messages[code] })
}

const deviceResponse = z.union([
  z.object({
    status: z.literal('pending'),
    client_name: z.string(),
    resource: z.string(),
    scope: z.string(),
  }),
  z.object({ status: z.enum(['approved', 'denied', 'already_approved', 'already_denied']) }),
])

export async function createAuth(pool: Pool, options: AuthOptions) {
  if (options.mode !== 'demo' && options.mode !== 'live') throw new Error('Неизвестный режим входа')
  const router = Router()
  const oauth = options.mode === 'live' ? createOAuth(options) : undefined
  const sessions = await createSessions(pool, options, oauth)

  router.use(['/login', '/api/demo', '/api/logout', '/api/device'], (_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
    next()
  })

  router.post('/api/demo/profile', async (req, res) => {
    if (oauth) return fail(res, 'invalid_request')
    const profile = demoProfile.safeParse(req.body)
    if (!profile.success) {
      if (profile.error.issues.some((issue) => issue.path[0] === 'name')) {
        throw new ApiError(400, 'Введите имя длиной до 64 символов. В нём нужен хотя бы один видимый знак.')
      }
      return fail(res, 'invalid_request')
    }
    await sessions.addDemoUser(req, res, profile.data.name, profile.data.requestId)
    res.sendStatus(204)
  })

  router.post('/api/demo/login', async (req, res) => {
    if (oauth) return fail(res, 'invalid_request')
    const user = req.body?.userId
    if (typeof user !== 'string') return fail(res, 'invalid_request')
    const known =
      demoProfiles.some((p) => p.id === user) || (await sessions.demoUsers(req)).some((p) => p.id === user)
    if (!known) return fail(res, 'invalid_request')
    await sessions.start(req, res, user)
    res.sendStatus(204)
  })

  router.post('/api/logout', async (req, res) => {
    await sessions.end(req, res)
    res.sendStatus(204)
  })

  router.get('/login/callback', async (req, res) => {
    if (!oauth) return res.redirect('/?loginError=demo')
    const { state, code, error } = req.query
    if (typeof state !== 'string' || !state) return res.redirect('/?loginError=state')
    const verifier = await sessions.takeVerifier(req, res, state)
    if (!verifier) return res.redirect('/?loginError=state')
    if (error === 'access_denied' && code === undefined) return res.redirect('/?loginError=denied')
    if (error !== undefined || typeof code !== 'string' || !code) return res.redirect('/?loginError=invalid')
    try {
      const tokens = await oauth.login(code, verifier)
      await sessions.start(req, res, tokens.userId, tokens)
      res.redirect('/')
    } catch (reason) {
      res.redirect(reason instanceof InvalidGrant ? '/?loginError=invalid' : '/?loginError=unavailable')
    }
  })

  router.get('/login/:provider', async (req, res) => {
    const { provider } = req.params
    if (!oauth) return res.redirect('/?loginError=demo')
    if (provider !== 'github' && provider !== 'yandex') return res.redirect('/?loginError=invalid')
    try {
      const state = randomKey()
      const verifier = randomKey()
      const url = await oauth.authorize(provider, state, verifier)
      await sessions.beginLogin(res, state, verifier)
      res.redirect(url)
    } catch {
      res.redirect('/?loginError=unavailable')
    }
  })

  // AUT-26. Пользователь видит приложение и права перед решением.
  // В ядро отправляется только user_id из проверенной сессии.
  async function device(req: Request, res: Response) {
    const session = await sessions.session(req)
    if (!session) return fail(res, 'unauthorized')
    const expected = req.get('X-Teamboard-User')
    if (expected && expected !== session.userId) return fail(res, 'unauthorized')
    const post = req.method === 'POST'
    const code = post ? req.body?.user_code : req.query.user_code
    const action = post ? req.body?.action : undefined
    if (typeof code !== 'string' || !code) return fail(res, 'invalid_request')
    if (post && action !== 'approve' && action !== 'deny') return fail(res, 'invalid_request')
    const user_code = code.trim().toUpperCase()
    if (!/^[2-9BCDFGHJKLMNPQRSTVWXZ]{4}-[2-9BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(user_code)) {
      return fail(res, 'invalid_user_code')
    }
    if (!oauth) {
      if (user_code !== 'W7KD-Q3RT') return fail(res, 'invalid_user_code')
      const hash = sessions.sessionKey(req)
      if (post) {
        const status = action === 'approve' ? 'approved' : 'denied'
        const update = await pool.query(
          `
          UPDATE web_sessions SET device_decision = $2
          WHERE session_hash = $1 AND device_decision IS NULL AND expires_at > now()`,
          [hash, status]
        )
        if (update.rowCount) return res.json({ status })
      }
      const result = await pool.query(
        'SELECT device_decision FROM web_sessions WHERE session_hash = $1 AND expires_at > now()',
        [hash]
      )
      if (!result.rowCount) return fail(res, 'unauthorized')
      const decision = result.rows[0].device_decision
      if (decision) return res.json({ status: 'already_' + decision })
      return res.json({
        status: 'pending',
        client_name: 'Telegram (демо)',
        resource: coreResource,
        scope: 'core:read:write',
      })
    }

    try {
      const url = new URL(oauth.deviceUrl)
      if (!post) url.searchParams.set('user_code', user_code)
      const response = await fetch(url, {
        ...requestOptions(),
        ...(post && {
          method: 'POST',
          headers: formHeaders,
          body: new URLSearchParams({ user_code, action, user_id: session.userId }),
        }),
      })
      const data = await response.json()
      if (response.status === 400) {
        if (data.error === 'invalid_user_code' || data.error === 'expired_token') return fail(res, data.error)
        return fail(res, 'invalid_request')
      }
      if (!response.ok) return fail(res, 'unavailable')
      return res.json(deviceResponse.parse(data))
    } catch {
      return fail(res, 'unavailable')
    }
  }

  router.get('/api/device', device)
  router.post('/api/device', device)
  return { router, session: sessions.session, demoUsers: sessions.demoUsers }
}
