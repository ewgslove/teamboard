import express, { type ErrorRequestHandler, type Request, type Response } from 'express'
import type { Pool } from 'pg'
import { ApiError, type Core } from '../shared/model.ts'
import { createAuth, type AuthOptions } from './auth/index.ts'
import { invitationPreview, parseChange } from './validation.ts'

export async function makeApp(pool: Pool, options: AuthOptions, core: Core) {
  const auth = await createAuth(pool, options)
  const app = express()
  app.locals.live = options.mode === 'live'
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': options.mode === 'live' && !req.path.startsWith('/api/') ? 'strict-origin' : 'no-referrer',
    })
    if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== options.origin) {
      return res.status(403).json({ error: 'Откройте приложение по его основному адресу.' })
    }
    next()
  })
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    next()
  })
  app.use('/api/changes', express.json({ limit: '35mb' }))
  app.use(express.json(), express.urlencoded({ extended: false }), auth.router)
  async function requireUser(req: Request, res: Response) {
    const actor = await auth.session(req, res)
    if (!actor) throw new ApiError(401, 'Сессия истекла. Войдите снова.')
    // В соседней вкладке могли сменить аккаунт между открытием формы и отправкой.
    // Доверяем только сессии. Заголовок может запретить устаревшую запись.
    const expected = req.get('X-Teamboard-User')
    if (expected && expected !== actor.userId) throw new ApiError(401, 'Аккаунт изменился. Войдите снова.')
    return actor
  }
  app.get('/api/session', async (req, res) => {
    const actor = await auth.session(req, res)
    const users =
      options.mode === 'demo'
        ? [...(await import('./seed.ts')).people, ...(await auth.demoUsers(req, res))]
        : []
    res.json({ mode: options.mode, signedIn: !!actor, users })
  })
  app.get('/api/workspace', async (req, res) => {
    const actor = await requireUser(req, res)
    const data = await core.read(actor)
    if (actor.userId !== data.me.id) throw new ApiError(502, 'Ядро вернуло другого пользователя.')
    res.json(data)
  })
  app.post('/api/invitations/preview', async (req, res) => {
    const actor = await requireUser(req, res)
    const preview = invitationPreview.safeParse(req.body)
    if (!preview.success) throw new ApiError(400, 'Проверьте ссылку приглашения.')
    res.json(await core.preview(actor, preview.data.token))
  })
  app.post('/api/changes', async (req, res) => {
    const actor = await requireUser(req, res)
    const result = await core.change(actor, parseChange(req.body))
    if (actor.userId !== result.workspace.me.id) throw new ApiError(502, 'Ядро вернуло другого пользователя.')
    res.json(result)
  })
  app.get('/api/files/:id', async (req, res) => {
    const actor = await requireUser(req, res)
    if (!/^[\w-]{1,128}$/.test(req.params.id)) throw new ApiError(404, 'Файл не найден.')
    const file = await core.attachment(actor, req.params.id)
    const bytes = Buffer.from(file.base64, 'base64')
    // Встраиваем только растровые изображения. Остальные файлы отдаются на скачивание.
    const head = bytes.subarray(0, 12).toString('hex')
    const mime = head.startsWith('ffd8ff')
      ? 'image/jpeg'
      : head.startsWith('89504e470d0a1a0a')
        ? 'image/png'
        : /^52494646.{8}57454250$/.test(head)
          ? 'image/webp'
          : head.startsWith('47494638')
            ? 'image/gif'
            : null
    res.set('Content-Security-Policy', "default-src 'none'; sandbox")
    if (mime) res.type(mime)
    else {
      // Учитываем кириллицу. WebKit предпочитает ASCII-заглушку имени, если она есть.
      // Имя дублирует атрибут download у ссылки в браузере.
      const utf8 = encodeURIComponent(file.name).replace(
        /['()*]/g,
        (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase()
      )
      res.set('Content-Disposition', "attachment; filename*=UTF-8''" + utf8).type('application/octet-stream')
    }
    res.send(bytes)
  })
  app.use('/api', (req, res) => {
    const methods: Record<string, string> = {
      '/session': 'GET', '/workspace': 'GET', '/changes': 'POST',
      '/invitations/preview': 'POST', '/logout': 'POST', '/device': 'GET, POST',
      '/demo/login': 'POST', '/demo/profile': 'POST',
    }
    const path = req.path.replace(/\/$/, '')
    const allow = /^\/files\/[^/]+$/.test(path) ? 'GET' : Object.hasOwn(methods, path) && methods[path]
    if (allow) return res.set('Allow', allow).status(405).json({ error: 'method_not_allowed' })
    res.status(404).json({ error: 'not_found' })
  })
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ApiError) {
      const message = options.mode === 'live' && error.status === 401 ? 'unauthorized' : error.message
      return res.status(error.status).json({ error: message })
    }
    if (error.type === 'entity.too.large')
      return res.status(413).json({ error: 'Слишком большой объём вложений.' })
    if (error.type === 'entity.parse.failed')
      return res.status(400).json({ error: 'Не удалось прочитать запрос.' })
    console.error('Ошибка Web', error.name, error.code)
    res.status(500).json({ error: 'Не удалось обработать запрос. Попробуйте ещё раз.' })
  }
  app.use(errors)
  return app
}
