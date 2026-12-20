import { test, expect, type Page } from '@playwright/test'
import { button, capture, column, connect, option } from './helpers.ts'

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: async ({ browserName }, use) => use(browserName !== 'firefox'),
})

async function touchscreen(page: Page) {
  test.skip(
    page.context().browser()?.browserType().name() !== 'chromium',
    'Сложные жесты требуют Chromium CDP'
  )
  const cdp = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 2, radiusY: 2 }],
    })
  return {
    down: (x: number, y: number) => send('touchStart', x, y),
    move: (x: number, y: number) => send('touchMove', x, y),
    up: () => send('touchEnd'),
  }
}

test('Касание. Прокрутка не переносит карточку, удержание переносит', async ({ page }) => {
  await connect(page, 'member-1')
  const touch = await touchscreen(page)
  const first = page.locator('[data-card="card-1"]')
  const area = page.locator('.lanes')
  const firstRect = (await first.boundingBox())!
  const startY = Math.round(firstRect.y + firstRect.height / 2)
  await touch.down(260, startY)
  for (const x of [245, 216, 188, 155, 126, 97, 68, 51, 40, 34, 32, 31]) await touch.move(x, startY)
  await touch.up()
  await expect(page.locator('.dragged')).toHaveCount(0)
  await expect(column(page, 'В работе')).toBeInViewport({ ratio: 0.8 })
  await expect(column(page, 'К выполнению').locator('[data-card="card-1"]')).toHaveCount(1)
  // Касание во время инерции сначала останавливает прокрутку.
  await expect
    .poll(() =>
      area.evaluate((e) =>
        Math.abs(e.children[1].getBoundingClientRect().left - e.getBoundingClientRect().left)
      )
    )
    .toBeLessThan(2)
  await page.locator('.dock .column-jump').tap()
  await expect(option(page, 'К выполнению')).toBeVisible()
  await option(page, 'К выполнению').tap()
  await expect.poll(() => area.evaluate((e) => e.scrollLeft)).toBeLessThan(5)
  await first.tap()
  await button(page, 'Переместить').tap()
  await capture(page, 'touch-menu')
  await option(page, 'На проверке').tap()
  await expect(button(page, 'Переместить')).toContainText('На проверке')
  await button(page, 'Закрыть').tap()
  await button(page, 'Закрыть без сохранения').tap()

  await touch.down(110, startY)
  await expect(page.locator('.dragged')).toBeVisible()
  for (let x = 130; x <= 370; x += 20) await touch.move(x, startY + 10)
  await expect.poll(() => area.evaluate((e) => e.scrollLeft)).toBeGreaterThan(240)
  await touch.move(160, 280)
  await expect(page.locator('.drop-zone')).toHaveAttribute('data-column', 'doing')
  await capture(page, 'touch-drag')
  await touch.up()
  await expect(column(page, 'В работе').locator('[data-card="card-1"]')).toHaveCount(1)
  await expect(first).toHaveCount(1)
})

for (const theme of ['light', 'dark'] as const)
  for (const width of [320, 390, 1440]) {
    test('Касания по всем полям выбора · ' + width + ' · ' + theme, async ({ page }) => {
      const mobile = width < 600
      await page.emulateMedia({ colorScheme: theme })
      await page.setViewportSize({ width, height: width === 320 ? 710 : width === 390 ? 844 : 900 })
      await connect(page, 'member-1')
      const tap = async (label: string) => button(page, label).tap()
      await tap('Фильтры')
      await option(page, 'Мои задачи').tap()
      await expect(button(page, 'Фильтры')).toHaveAccessibleDescription('Мои задачи')
      await tap('Сбросить')
      await tap('Настроить колонку «К выполнению»')
      await page.getByRole('menuitem', { name: 'Изменить колонку' }).tap()
      await expect(page.getByPlaceholder('Название', { exact: true })).toHaveValue('К выполнению')
      await tap('Закрыть')
      if (mobile) {
        const pills = page.getByRole('navigation', { name: 'Колонки' }).getByRole('button')
        for (const i of [1, 2, 3, 0]) {
          await pills.nth(i).tap()
          await expect(pills.nth(i)).toHaveAttribute('aria-pressed', 'true')
        }
        await page.locator('.dock .column-jump').tap()
        await option(page, 'Готово').tap()
        await expect(column(page, 'Готово')).toBeInViewport({ ratio: 0.83 })
      }
      await tap('Новая задача')
      await tap('Колонка')
      await option(page, 'На проверке').tap()
      await expect(button(page, 'Колонка')).toHaveAccessibleDescription('На проверке')
      await tap('Исполнители')
      await page.getByRole('menuitemcheckbox', { name: /Пэм/ }).tap()
      await expect(button(page, 'Исполнители')).toHaveAttribute('aria-expanded', 'true')
      await page.getByRole('menuitemcheckbox', { name: /Джим/ }).tap()
      await expect(button(page, 'Исполнители')).toHaveAccessibleDescription('Пэм Бисли, Джим Халперт')
      await tap('Исполнители')
      await tap('Календарь')
      await tap('Сегодня')
      await expect(page.getByLabel('Срок', { exact: true })).not.toHaveValue('')
      await tap('Закрыть')
      await tap('Закрыть без сохранения')
      if (mobile) await tap('Открыть меню')
      await page.locator('.nav-row').filter({ hasText: 'Участники' }).tap()
      await tap('Роль — Пэм Бисли')
      await option(page, 'Участник').tap()
      await expect(page.locator('.popup')).toHaveCount(0)
      await tap('Пригласить участника')
      await tap('Лично')
      await tap('Тоби Флендерсон')
      await expect(button(page, 'Тоби Флендерсон')).toHaveAttribute('aria-pressed', 'true')
      await tap('Роль')
      await page.getByRole('option', { name: /Наблюдатель/ }).tap()
      await expect(page.locator('input[name=role]')).toHaveValue('viewer')
      await expect(button(page, 'Отправить приглашение')).toBeEnabled()
      await tap('Назад')
      await tap('Закрыть')
    })
  }

test('Короткий вертикальный жест листает длинную колонку без начала переноса', async ({ page }) => {
  const writes: string[] = []
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    const list = data.projects[0].boards[0].columns[0].cards
    for (let i = 0; i < 18; i++) list.push({ ...list[0], id: 'swipe-' + i })
    await route.fulfill({ response, json: data })
  })
  page.on('request', (req) => {
    if (req.url().endsWith('/api/changes')) writes.push(req.url())
  })
  await connect(page, 'member-1')
  const list = column(page, 'К выполнению').locator('.card-list')
  const touch = await touchscreen(page)
  const bounds = (await list.boundingBox())!
  const start = Math.round(bounds.y + bounds.height * 0.58)
  await touch.down(126, start)
  for (const dy of [19, 52, 90, 142, 192, 255, 284, 293, 296, 297]) await touch.move(126, start - dy)
  await touch.up()
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(150)
  await expect(page.locator('.dragged,.insert-line,dialog')).toHaveCount(0)
  expect(writes).toHaveLength(0)
})
