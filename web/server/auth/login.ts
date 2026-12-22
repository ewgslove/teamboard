import { Router, type Request, type Response } from 'express'
import { createAccounts } from './accounts.ts'
import type { deviceRequests } from './device.ts'
import { digest, InvalidGrant, InvalidToken, randomKey, validCode, type createOAuth } from './oauth.ts'
import { renderAuthPage, type AuthPage } from './pages.ts'
import type { createSessions } from './sessions.ts'

type Sessions = Awaited<ReturnType<typeof createSessions>>

function page(res: Response, view: AuthPage, status = 200) {
  res.set('Referrer-Policy', 'strict-origin')
  res.set('Content-Security-Policy',
    "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  return res.status(status).type('html').send(renderAuthPage(view))
}

function problem(res: Response, message: string, status = 200) {
  return page(res, { kind: 'message', title: 'Не удалось войти', message, href: '/login', label: 'Ко входу' }, status)
}

function only(res: Response, methods: string) {
  return res.set('Allow', methods).status(405).end()
}

export function loginRouter(
  oauth: ReturnType<typeof createOAuth>,
  sessions: Sessions,
  device: ReturnType<typeof deviceRequests>
) {
  const router = Router()
  const accounts = createAccounts(oauth)
  const unavailable = 'Сервер авторизации временно недоступен. Повторите попытку позже.'

  router.get('/home', async (req, res, next) => {
    if (await sessions.session(req, res)) return next()
    res.redirect('/login')
  })
  // Старые закладки ведут на тот же вход, без второго обработчика OAuth.
  router.get(['/login/github', '/login/yandex'], (req, res) => {
    res.redirect('/login?type=' + req.path.split('/').pop())
  })
  router.get('/login', async (req, res) => {
    if (await sessions.session(req, res)) return res.redirect('/home')
    const keys = Object.keys(req.query)
    if (!keys.length) {
      if (req.headers.cookie?.split(';').some(part => part.trim() === 'logout_notice=local')) {
        res.clearCookie('logout_notice', { path: '/login' })
        return page(res, {
          kind: 'message', title: 'Вы вышли на этом устройстве',
          message: 'Не удалось подтвердить выход на остальных устройствах. Войдите и повторите попытку.',
          href: '/login', label: 'Ко входу',
        })
      }
      return page(res, { kind: 'login' })
    }
    const { type } = req.query
    if (keys.length !== 1 || (type !== 'github' && type !== 'yandex' && type !== 'code')) {
      return res.redirect('/login')
    }
    try {
      if (type === 'code') {
        const verifier = randomKey()
        const challenge = await oauth.startDevice(verifier)
        await sessions.beginLogin(req, res, challenge, verifier)
        const { userCode, verificationUri, interval } = challenge
        return page(res, { kind: 'code', userCode, verificationUri, interval })
      }
      const attempt = await sessions.beginLogin(req, res)
      if (!attempt.state) throw new InvalidGrant()
      res.redirect(await oauth.authorize(type, attempt.state, attempt.verifier))
    } catch {
      return problem(res, unavailable, type === 'code' ? 500 : 502)
    }
  })

  router.get('/login/callback', async (req, res) => {
    const { state, code, error } = req.query
    const attempt = await sessions.attempts.consume(sessions.attemptId(req))
    sessions.clearAttempt(res)
    if (!attempt) return problem(res, 'Срок действия запроса истёк. Начните вход заново.', 400)
    if (typeof state !== 'string' || !state || digest(state) !== attempt.state_hash) {
      return problem(res, 'Не удалось подтвердить запрос на вход. Начните заново.')
    }
    if (error === 'access_denied' && code === undefined) return problem(res, 'Вы отменили вход.')
    if (error !== undefined || typeof code !== 'string' || !code) return problem(res, 'Начните вход заново.')
    try {
      const tokens = await oauth.login(code, attempt.verifier)
      await sessions.start(req, res, tokens.userId, tokens)
      res.redirect('/home')
    } catch (reason) {
      if (reason instanceof InvalidToken) return problem(res, 'Не удалось подтвердить аккаунт.', 500)
      return problem(res, reason instanceof InvalidGrant ? 'Начните вход заново.' : unavailable)
    }
  })

  router.get('/login/code/poll', async (req, res) => {
    const browser = sessions.attemptId(req)
    try {
      const result = browser ? await sessions.attempts.poll(browser, oauth) : 'unauthorized'
      if (result === 'invalid_request') return res.status(400).json({ error: result })
      if (result === 'slow_down') return res.json({ status: result })
      if (result === 'authorization_pending') return res.json({ status: 'pending' })
      sessions.clearAttempt(res)
      if (result === 'unauthorized') return res.status(401).json({ error: result })
      if (result === 'expired_token' || result === 'access_denied') {
        return res.json({ status: result === 'expired_token' ? 'expired' : 'denied', redirect: '/login' })
      }
      await sessions.start(req, res, result.userId, result)
      res.json({ status: 'success', redirect: '/home' })
    } catch {
      res.status(500).json({ error: 'server_error' })
    }
  })

  async function confirm(req: Request, res: Response, deciding: boolean) {
    if (req.method === 'POST' && req.get('content-type') !== 'application/x-www-form-urlencoded') {
      return res.status(400).json({ error: 'invalid_request' })
    }
    const actor = await sessions.session(req, res)
    if (!actor) return res.redirect('/login')
    const input = req.method === 'POST' ? req.body?.user_code : req.query.user_code
    const code = typeof input === 'string' ? input.trim().toUpperCase().slice(0, 64) : ''
    if (req.method === 'GET') return page(res, { kind: 'device', code: validCode.test(code) ? code : '' })
    const action = deciding ? req.body?.action : undefined
    if (deciding && (!validCode.test(code) || (action !== 'approve' && action !== 'deny'))) {
      return page(res, { kind: 'message', title: 'Не удалось подтвердить вход', message: 'Проверьте код и повторите попытку.',
        href: '/login/device', label: 'Ввести код' }, 400)
    }
    if (!validCode.test(code)) {
      return page(res, { kind: 'device', code, error: 'Проверьте код. Нужен формат XXXX-XXXX.' })
    }
    try {
      const result = await device(req, actor, code, action)
      if (result.status === 'invalid_user_code' || result.status === 'expired_token') {
        const error = result.status === 'expired_token'
          ? 'Срок действия кода истёк. Запросите новый код на устройстве.'
          : 'Код не найден. Проверьте ввод или запросите новый код на устройстве.'
        return page(res, { kind: 'device', code, error })
      }
      if (result.status === 'pending') {
        return page(res, { kind: 'confirm', code, client: result.client_name, resource: result.resource, scope: result.scope })
      }
      const approved = result.status === 'approved' || result.status === 'already_approved'
      const title = 'Вход ' + (result.status.startsWith('already_') ? 'уже ' : '') + (approved ? 'одобрен' : 'отклонён')
      const message = approved ? 'Вернитесь на устройство, где вы запросили вход.' : 'Устройство не получило доступ к аккаунту.'
      return page(res, { kind: 'message', title, message, href: '/home', label: 'Готово' })
    } catch {
      return page(res, { kind: 'device', code, error: 'Не удалось подтвердить запрос. Повторите попытку.' }, 500)
    }
  }
  router.head('/login/device', (_req, res) => only(res, 'GET, POST'))
  router.get('/login/device', (req, res) => confirm(req, res, false))
  router.post('/login/device', (req, res) => confirm(req, res, false))
  router.post('/login/device/confirm', (req, res) => confirm(req, res, true))
  router.all('/login/device', (_req, res) => only(res, 'GET, POST'))
  router.all('/login/device/confirm', (_req, res) => only(res, 'POST'))

  router.post(['/logout', '/logout/all'], async (req, res) => {
    let confirmedUser: string | undefined
    if (/^\/logout\/all\/?$/i.test(req.path)) {
      try {
        const actor = await sessions.session(req)
        if (actor) {
          await accounts.logoutAll(await sessions.account(req, actor))
          confirmedUser = actor.userId
        }
      } catch {
        // Без подтверждения сервера гарантирован только выход на этом устройстве.
        res.cookie('logout_notice', 'local', { httpOnly: true, sameSite: 'lax', path: '/login', maxAge: 60000 })
      }
    }
    await sessions.end(req, res, confirmedUser)
    res.redirect('/login')
  })
  router.all(['/logout', '/logout/all'], (_req, res) => only(res, 'POST'))
  return router
}
