import { expect, test as base, type Locator, type Page } from '@playwright/test'
import type { Column } from '../shared/model.ts'
import {
  action,
  boxCheck,
  button,
  capture,
  column,
  command,
  connect,
  secondary,
  workspace,
} from './helpers.ts'

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Колонки' }).getByRole('button')
const settings = (page: Page, name: string) => button(page, 'Настроить колонку «' + name + '»')
const saved = async (page: Page) => (await workspace(page)).projects[0].boards[0].columns
const marks = '.column-preview, [data-lifted], [data-insert], [data-moving]'

// Тесты двигают первую колонку общей учебной доски. Возвращаем её на место даже при ошибке проверки.
const test = base.extend<{ original: Column[] }>({
  original: async ({ page }, use) => {
    await connect(page, 'member-1')
    const before = await saved(page)
    try {
      await use(before)
    } finally {
      if ((await saved(page))[0].id !== before[0].id)
        await command(page, { type: 'moveColumn', columnId: before[0].id, beforeId: before[1].id })
      expect(await saved(page)).toEqual(before)
    }
  },
})

async function checkOrder(page: Page, expected: Column[], mobile = false) {
  const headings = mobile ? tabs(page) : page.locator('.lanes .lane-title h2')
  await expect(headings).toHaveText(expected.map((c) => c.name))
  const cards = await page.locator('.lanes [data-column]').evaluateAll((lanes) =>
    lanes.map((lane) => ({
      id: lane.getAttribute('data-column'),
      cards: [...lane.querySelectorAll('[data-card]')].map((c) => c.getAttribute('data-card')),
    }))
  )
  expect(cards).toEqual(expected.map((c) => ({ id: c.id, cards: c.cards.map((card) => card.id) })))
}

async function point(locator: Locator, fraction = 0.5) {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width * fraction, y: box.y + box.height / 2 }
}

async function dragHeader(page: Page, index = 2) {
  const headers = page.locator('.lanes .lane-title h2')
  const from = await point(headers.first())
  const to = await point(page.locator('.lanes .lane-title').nth(index), 0.67)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 14 })
}

async function checkPreview(page: Page, name: string, original: Column[], index = 2, mobile = false) {
  await expect(page.locator('.column-preview')).toBeInViewport()
  await expect(page.locator('.column-preview')).toContainText(original[0].name)
  const items = mobile ? tabs(page) : page.locator('.lanes [data-column]')
  await expect(items.first()).toHaveAttribute('data-lifted', '')
  await expect(items.nth(index)).toHaveAttribute('data-insert', 'after')
  await expect(items.nth(index)).toBeInViewport()
  await checkOrder(page, original, mobile)
  await capture(page, name)
}

test('Отмена переноса и отказ сервера сохраняют порядок и карточки', async ({ page, original }) => {
  const attempts: string[] = []
  await page.route('**/api/changes', (route) => {
    attempts.push(route.request().postDataJSON().command.type)
    return route.fulfill({ status: 403, json: { error: 'У вас нет прав на изменение проекта.' } })
  })
  await dragHeader(page)
  await expect(page.locator('.column-preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.locator(marks)).toHaveCount(0)
  expect(attempts).toEqual([])
  await checkOrder(page, original)

  await dragHeader(page)
  await page.mouse.up()
  await expect(page.locator('.toast')).toContainText('нет прав')
  await expect(page.locator(marks)).toHaveCount(0)
  expect(attempts).toEqual(['moveColumn'])
  await checkOrder(page, original)
  expect(await saved(page)).toEqual(original)
})

test('Наблюдатель не может перетаскивать колонки', async ({ page }) => {
  await connect(page, 'member-4')
  const before = await saved(page)
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/changes')) writes.push(req.url())
  })
  await expect(settings(page, before[0].name)).toHaveCount(0)
  await dragHeader(page)
  await expect(page.locator(marks)).toHaveCount(0)
  await page.mouse.up()
  await checkOrder(page, before)
  expect(writes).toEqual([])
  expect(await saved(page)).toEqual(before)
})

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe('Перемещение колонок · ' + colorScheme, () => {
    test.use({ colorScheme })

    test('За заголовок с первой позиции на третью, синхронизация и перезагрузка', async ({
      page,
      browser,
      original,
    }) => {
      const peer = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme })
      try {
        await connect(peer, 'member-2', secondary)
        await checkOrder(peer, original)
        // Подписчик в мобильном виде остаётся на той же колонке после чужой перестановки.
        await peer.setViewportSize({ width: 390, height: 844 })
        await expect(tabs(peer).first()).toHaveAttribute('aria-pressed', 'true')
        const destination = column(page, original[2].name)
        const before = await destination.boundingBox()
        await dragHeader(page)
        await checkPreview(page, 'column-drag-' + colorScheme, original)
        expect(await destination.boundingBox()).toEqual(before)
        await page.mouse.up()
        await expect(page.locator(marks)).toHaveCount(0)
        const moved = [original[1], original[2], original[0], ...original.slice(3)]
        await checkOrder(page, moved)
        expect(await saved(page)).toEqual(moved)
        await checkOrder(peer, moved, true)
        await expect(tabs(peer).nth(2)).toHaveAttribute('aria-pressed', 'true')
        await expect(column(peer, original[0].name)).toBeInViewport({ ratio: 0.97 })
        await page.reload()
        await checkOrder(page, moved)
      } finally {
        await peer.close()
      }
    })

    test('В списке колонку можно потянуть за заголовок вниз', async ({ page, original }) => {
      await button(page, 'Список').click()
      await expect(page.locator('.lanes.as-list')).toBeVisible()
      await dragHeader(page, 1)
      await checkPreview(page, 'column-list-drag-' + colorScheme, original, 1)
      await page.mouse.up()
      await expect(page.locator(marks)).toHaveCount(0)
      await checkOrder(page, [original[1], original[0], ...original.slice(2)])
    })

    for (const width of [1440, 390]) {
      const touch = width === 390
      test.describe(width + ' px', () => {
        test.use({ hasTouch: touch, viewport: { width, height: touch ? 844 : 900 } })

        test('Меню доски и списка, границы порядка и управление с клавиатуры', async ({ page, original }) => {
          const first = settings(page, original[0].name)
          const last = settings(page, original.at(-1)!.name)
          const press = (item: Locator) => (touch ? item.tap() : item.click())
          for (const list of [false, true]) {
            if (list) await press(button(page, 'Список'))
            const mobile = touch && !list
            const back = list ? 'Переместить выше' : 'Переместить влево'
            const forward = list ? 'Переместить ниже' : 'Переместить вправо'
            const name = 'column-menu-' + (list ? 'list-' : 'board-') + width + '-' + colorScheme
            await checkOrder(page, original, mobile)
            await first.scrollIntoViewIfNeeded()
            if (!touch) await first.hover()
            await capture(page, name + '-closed')
            const before = await first.boundingBox()
            await press(first)
            await expect(page.getByRole('menu')).toBeVisible()
            await boxCheck(page)
            if (mobile) {
              const dock = (await page.locator('.dock-controls').boundingBox())!
              const popup = (await page.locator('.popup').boundingBox())!
              expect(dock.y - popup.y - popup.height).toBeGreaterThanOrEqual(7)
            }
            await capture(page, name)
            expect(await first.boundingBox()).toEqual(before)
            await page.keyboard.press('Escape')
            await expect(first).toBeFocused()
            await first.press('ArrowDown')
            await expect(page.getByRole('menuitem')).toHaveText([
              'Переименовать колонку',
              back,
              forward,
              'Добавить колонку',
            ])
            await expect(action(page, 'Переименовать колонку')).toBeFocused()
            await expect(action(page, back)).toBeDisabled()
            await boxCheck(page)
            await capture(page, name + '-keyboard')
            await page.keyboard.press('ArrowDown')
            await expect(action(page, forward)).toBeFocused()
            await page.keyboard.press('Enter')
            await checkOrder(page, [original[1], original[0], ...original.slice(2)], mobile)
            await expect(first).toBeFocused()
            await press(first)
            await press(action(page, back))
            await checkOrder(page, original, mobile)

            if (mobile) await tabs(page).last().tap()
            await last.press('ArrowUp')
            await expect(action(page, 'Добавить колонку')).toBeFocused()
            await expect(action(page, forward)).toBeDisabled()
            await boxCheck(page)
            await page.keyboard.press('ArrowUp')
            await expect(action(page, back)).toBeFocused()
            await page.keyboard.press('Escape')
            await expect(last).toBeFocused()
            await press(last)
            await expect(page.getByRole('menu')).toBeVisible()
            await page.keyboard.press('Tab')
            await expect(page.getByRole('menu')).toHaveCount(0)
            await press(last)
            await expect(page.getByRole('menu')).toBeVisible()
            await page.mouse.click(2, 2)
            await expect(page.getByRole('menu')).toHaveCount(0)
            await checkOrder(page, original, mobile)
          }
        })

        if (touch)
          test('Удержание вкладки переносит колонку вместе с задачами', async ({
            page,
            original,
            browserName,
          }) => {
            test.skip(browserName !== 'chromium', 'Жест с удержанием проверяется через Chromium CDP')
            const cdp = await page.context().newCDPSession(page)
            const from = await point(tabs(page).first())
            const to = await point(tabs(page).nth(2))
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
            await page.waitForTimeout(460)
            for (let step = 1; step <= 8; step++)
              await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x: from.x + ((to.x - from.x) * step) / 8, y: to.y }],
              })
            await checkPreview(page, 'column-touch-' + colorScheme, original, 2, true)
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
            await cdp.detach()
            await expect(page.locator(marks)).toHaveCount(0)
            const moved = [original[1], original[2], original[0], ...original.slice(3)]
            await checkOrder(page, moved, true)
            await expect(tabs(page).nth(2)).toHaveAttribute('aria-pressed', 'true')
            await expect(column(page, original[0].name)).toBeInViewport({ ratio: 0.97 })
            expect(await saved(page)).toEqual(moved)
            await page.reload()
            await checkOrder(page, moved, true)
          })
      })
    }
  })
}

test('Автопрокрутка к скрытой колонке, отмена у края и отпускание вне доски', async ({ page }) => {
  const writes: string[] = []
  await page.route('**/api/changes', (route) => {
    writes.push(route.request().postDataJSON().command.type)
    return route.abort()
  })
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    const columns = data.projects[0].boards[0].columns
    for (const name of ['Уточнить', 'Запланировать', 'Согласовано', 'Архив']) {
      columns.push({ id: 'extra-' + columns.length, name, cards: [] })
    }
    await route.fulfill({ response, json: data })
  })
  await connect(page, 'member-1')
  const track = page.locator('.lanes')
  const bounds = (await track.boundingBox())!
  const start = await point(page.locator('.lane-title h2').first())
  const last = column(page, 'Архив')
  await expect(last).not.toBeInViewport()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width - 3, start.y, { steps: 10 })
  await expect(last).toBeInViewport({ ratio: 0.97 })
  await expect(last).toHaveAttribute('data-insert', 'after')
  await capture(page, 'column-edge')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(() => track.evaluate((row) => row.scrollLeft)).toBe(0)
  await expect(column(page, 'К выполнению')).toHaveAttribute('data-current', 'true')
  await dragHeader(page)
  await page.mouse.move(start.x, 12, { steps: 5 })
  await expect(page.locator('[data-insert]')).toHaveCount(0)
  await page.mouse.up()
  await expect(page.locator(marks)).toHaveCount(0)
  expect(writes).toEqual([])
})

test('Удержание у края на узкой доске открывает далёкую вкладку, Escape сохраняет исходную', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 710 })
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    const columns = data.projects[0].boards[0].columns
    for (const name of ['Отложено', 'Передано на согласование и финальную проверку', 'Архив']) {
      columns.push({ id: 'extra-' + columns.length, name, cards: [] })
    }
    await route.fulfill({ response, json: data })
  })
  await connect(page, 'member-1')
  const row = page.locator('.column-tabs')
  const bounds = (await row.boundingBox())!
  const first = tabs(page).first()
  const last = tabs(page).last()
  const start = await point(first)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  const preview = page.locator('.column-preview')
  await expect(preview).toBeVisible()
  expect(
    await preview
      .locator('span')
      .first()
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
  ).toBe(true)
  await page.mouse.move(bounds.x + bounds.width - 4, start.y, { steps: 7 })
  await expect(last).toHaveAttribute('data-insert', 'after')
  await expect(last).toBeInViewport({ ratio: 0.97 })
  await capture(page, 'column-edge-320')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBe(0)
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(first).toBeInViewport({ ratio: 0.97 })
  await expect(page.locator(marks)).toHaveCount(0)
})
