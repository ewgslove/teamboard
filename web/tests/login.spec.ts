import { test, expect, type Page } from '@playwright/test'
import express from 'express'
import { once } from 'node:events'
import { Pool } from 'pg'
import { makeApp } from '../server/app.ts'
import { liveCore } from '../server/live.ts'
import { serveBuild } from '../server/static.ts'
import { configureIssuer, userCode } from './issuer.ts'
import { button, capture } from './helpers.ts'
import type { Card, Change, Workspace } from '../shared/model.ts'

async function localServer() {
  const app = express()
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Нет локального порта')
  return { app, origin: 'http://127.0.0.1:' + address.port, close: () => server.close() }
}

async function openProfile(page: Page) {
  if (page.viewportSize()!.width < 741) await button(page, 'Открыть меню').click()
  await page.locator('.profile').click()
  await expect(page.getByRole('dialog', { name: 'Аккаунт' })).toBeVisible()
}

// Браузер проходит реальный код Web в режиме live. Внешние стороны заменены тестовым HTTP-сервером.
test('Вход через GitHub и Яндекс, подтверждение устройства и повторный вход с черновиком и файлом', async ({ page }) => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
  const web = await localServer()
  const core = await localServer()
  try {
    const { user, options, tracking } = await configureIssuer(core.app, core.origin, web.origin)
    const me = { id: user, name: 'Валерия Орлова' }
    const cards: Card[] = []
    const workspace: Workspace = {
      me,
      people: [me],
      invites: [],
      projects: [
        {
          id: 'team',
          name: 'Команда разработки',
          members: [{ ...me, role: 'owner' }],
          boards: [
            { id: 'sprint', name: 'Проверка API', columns: [{ id: 'first', name: 'В работе', cards }] },
          ],
        },
      ],
    }
    let outage = false
    let receivedFile = ''
    core.app.use(express.json(), (req, res, next) => {
      if (!req.get('Authorization')?.startsWith('Bearer ')) return res.sendStatus(401)
      if (outage) return res.sendStatus(503)
      next()
    })
    core.app.get('/workspace', (_req, res) => res.json(workspace))
    core.app.post('/changes', (req, res) => {
      const { command, files }: Change = req.body
      if (command.type !== 'createCard') return res.sendStatus(400)
      const id = 'from-core'
      receivedFile = Buffer.from(files?.[0]?.base64 || '', 'base64').toString()
      cards.push({ ...command.fields, id, version: 1, attachments: [] })
      res.json({ workspace, id })
    })
    const actual = await makeApp(pool, options, liveCore(core.origin))
    serveBuild(actual)
    web.app.use(actual)

    await page.goto(web.origin + '/login/device?user_code=' + userCode)
    await expect(page).toHaveURL(web.origin + '/login')
    await expect(page.getByRole('link', { name: /GitHub/ })).toBeVisible()
    await capture(page, 'live-providers')
    await page.getByRole('link', { name: /GitHub/ }).click()
    await expect(page).toHaveURL(web.origin + '/home')
    expect(tracking.provider).toBe('github')
    await page.goto(web.origin + '/login/device?user_code=' + userCode)
    await expect(page.getByLabel('Код устройства')).toHaveValue(userCode)
    await button(page, 'Продолжить').click()
    await expect(page.locator('h1')).toHaveText('Подтвердите вход')
    await expect(page.getByText(/Telegram/)).toBeVisible()
    await expect(page.locator('input[type=hidden][name=user_code]')).toHaveValue(userCode)
    await button(page, 'Одобрить').click()
    await expect(page.locator('h1')).toHaveText('Вход одобрен')
    expect(tracking.deviceUser).toBe(user)
    await page.getByRole('link', { name: 'Готово' }).click()
    await expect(page.locator('h1')).toHaveText('Проверка API')
    await expect(page.locator('.profile')).not.toContainText('Демо')
    const cookies = await page.context().cookies()
    expect(cookies.map((c) => c.name)).toEqual(['session_id'])
    expect(cookies[0].httpOnly).toBe(true)
    const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie]))
    expect(stored).not.toContain(cookies[0].value)
    expect(stored).not.toContain('access_token')

    outage = true
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('ядра')
    await expect(page.locator('.workspace')).toHaveCount(0)
    await capture(page, 'live-outage')
    outage = false
    await button(page, 'Повторить').click()
    await expect(page.locator('h1')).toHaveText('Проверка API')
    await button(page, 'Новая задача').click()
    await page.getByPlaceholder('Название задачи').fill('Отчёт после повторного входа')
    await page.getByPlaceholder('Описание').fill('Текст сохранён в форме')
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'Отчёт.txt', mimeType: 'text/plain', buffer: Buffer.from('Файл остался') })
    await pool.query('UPDATE web_sessions SET expires_at=now() WHERE user_id=$1', [user])
    await expect(page.getByRole('dialog', { name: 'Сессия истекла' })).toBeVisible()
    await capture(page, 'live-expired')
    const opening = page.context().waitForEvent('page')
    await page.getByRole('link', { name: /Яндекс ID/ }).click()
    const other = await opening
    await expect(other.locator('h1')).toHaveText('Проверка API')
    expect(tracking.provider).toBe('yandex')
    await other.close()
    await page.bringToFront()
    const check = button(page, 'Проверить вход')
    if (await check.isVisible()) await check.click({ timeout: 1500 }).catch(() => {})
    await expect(page.getByRole('dialog', { name: 'Сессия истекла' })).toHaveCount(0)
    await expect(page.getByPlaceholder('Описание')).toHaveValue('Текст сохранён в форме')
    await expect(page.getByText('Отчёт.txt')).toBeVisible()
    await button(page, 'Создать задачу').click()
    await expect(button(page, 'Отчёт после повторного входа')).toBeVisible()
    expect(receivedFile).toBe('Файл остался')
    expect(cards).toHaveLength(1)
    await pool.query('UPDATE web_sessions SET valid_until=now() WHERE user_id=$1', [user])
    await page.reload()
    await expect(page.locator('h1')).toHaveText('Проверка API')
    expect(tracking.refreshes).toBe(1)
    await page.locator('.profile').click()
    await button(page, 'Выйти').click()
    await expect(page.getByRole('link', { name: /GitHub/ })).toBeVisible()
    expect(tracking.revoked).toBe(true)
    const res = await page.request.get(web.origin + '/api/workspace')
    expect(res.status()).toBe(401)
  } finally {
    web.close()
    core.close()
    await pool.end()
  }
})

for (const colorScheme of ['light', 'dark'] as const) {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const mobile = viewport.width === 390
    const size = viewport.width + '-' + colorScheme
    test('Код в другом браузере, отказ, вход и выход со всех устройств · ' + size, async ({
      browser, page,
    }) => {
      const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
      const web = await localServer()
      const core = await localServer()
      const second = await browser.newPage({ viewport, colorScheme, hasTouch: mobile })
      try {
        await page.setViewportSize(viewport)
        await page.emulateMedia({ colorScheme })
        const { user, options, tracking } = await configureIssuer(core.app, core.origin, web.origin)
        const me = { id: user, name: 'Валерия Орлова' }
        core.app.get('/workspace', (_req, res) => res.json({
          me, invites: [], people: [me],
          projects: [{
            id: 'team', name: 'Команда разработки', members: [{ ...me, role: 'owner' }],
            boards: [{ id: 'sprint', name: 'План', columns: [{ id: 'todo', name: 'На неделе', cards: [] }] }],
          }],
        }))
        const app = await makeApp(pool, options, liveCore(core.origin))
        serveBuild(app)
        web.app.use(app)
        await page.goto(web.origin + '/login?type=github')
        await second.goto(web.origin + '/login')
        const login = second.getByRole('link', { name: 'Войти по коду' })
        await expect(login).toBeInViewport({ ratio: 1 })
        await capture(second, 'login-' + size)
        await openProfile(page)
        await button(page, 'Подключить устройство').click()
        await expect(page).toHaveURL(web.origin + '/login/device')
        const input = page.getByLabel('Код устройства')
        await input.fill('XXXX-XXXX')
        await input.press('Enter')
        await expect(page.getByRole('alert')).toBeVisible()
        await expect(input).toHaveValue('XXXX-XXXX')
        const code = second.getByLabel('Код для входа')
        for (const approve of [false, true]) {
          if (mobile) await login.tap()
          else await login.press('Enter')
          await expect(code).toBeInViewport({ ratio: 1 })
          await expect(code).toHaveText(tracking.userCode)
          await expect(second.getByRole('link', { name: 'Открыть ссылку с кодом' }))
            .toHaveAttribute('href', '/login/device?user_code=' + tracking.userCode)
          await input.fill(tracking.userCode.toLowerCase().replace('-', ''))
          await expect(input).toHaveValue(tracking.userCode)
          await button(page, 'Продолжить').click()
          await expect(page.getByText(tracking.userCode, { exact: true })).toBeVisible()
          await expect(button(page, 'Одобрить')).toBeInViewport({ ratio: 1 })
          await expect(button(page, 'Отклонить')).toBeInViewport({ ratio: 1 })
          if (approve) {
            await capture(page, 'confirm-' + size)
            await capture(second, 'code-' + size)
          }
          await button(page, approve ? 'Одобрить' : 'Отклонить').click()
          await expect(page.locator('h1')).toHaveText(approve ? 'Вход одобрен' : 'Вход отклонён')
          if (!approve) {
            await expect(second.getByRole('alert')).toContainText('Вход отклонён')
            expect((await second.request.get(web.origin + '/api/workspace')).status()).toBe(401)
            await page.goto(web.origin + '/login/device')
          }
        }
        await expect(second).toHaveURL(web.origin + '/home')
        await expect(second.locator('h1')).toHaveText('План')
        await openProfile(second)
        const all = button(second, 'Выйти на всех устройствах')
        await all.click()
        await button(second, 'Отмена').click()
        expect(tracking.logoutAll).toBe(0)
        await all.click()
        await expect(button(second, 'Отмена')).toBeFocused()
        await capture(second, 'logout-all-' + size)
        await all.click()
        await expect(second).toHaveURL(web.origin + '/login')
        expect(tracking.logoutAll).toBe(1)
        for (const tab of [page, second]) {
          expect((await tab.request.get(web.origin + '/api/workspace')).status()).toBe(401)
        }
      } finally {
        await second.close()
        web.close()
        core.close()
        await pool.end()
      }
    })
  }
}
