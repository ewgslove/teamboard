import { test, expect, type Locator, type Page } from '@playwright/test'
import { button, capture, column, connect } from './helpers.ts'
import type { Workspace } from '../shared/model.ts'

async function center(button: Locator) {
  const box = (await button.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function thumb(group: Locator) {
  return group.evaluate((row) => {
    const pill = getComputedStyle(row, '::before')
    const bounds = row.getBoundingClientRect()
    const anchor = row.querySelector('[aria-pressed=true]')!.getBoundingClientRect()
    const left = bounds.x - row.scrollLeft + new DOMMatrixReadOnly(pill.transform).m41
    return {
      center: left + parseFloat(pill.width) / 2,
      error: Math.max(
        Math.abs(anchor.left - left),
        Math.abs(parseFloat(pill.width) - anchor.width),
        Math.abs(anchor.top - bounds.y - parseFloat(pill.top)),
        Math.abs(anchor.bottom - bounds.bottom + parseFloat(pill.bottom))
      ),
      radius: parseFloat(pill.borderTopLeftRadius),
      duration: parseFloat(pill.transitionDuration),
    }
  })
}

async function aligned(group: Locator, index: number) {
  const tab = group.getByRole('button').nth(index)
  await expect(tab).toHaveAttribute('aria-pressed', 'true')
  await expect(tab).toBeInViewport({ ratio: 0.98 })
  await expect.poll(async () => (await thumb(group)).error).toBeLessThan(0.75)
  expect((await thumb(group)).radius).toBeGreaterThanOrEqual(18)
}

const strip = (page: Page) => page.getByRole('navigation', { name: 'Колонки' })

test.describe('Сенсорный экран', () => {
  test.use({ hasTouch: true })
  for (const colorScheme of ['light', 'dark'] as const) {
    test('Положение подложки при нажатии и со стрелок · ' + colorScheme, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      await connect(page, 'member-1')
      await page.evaluate(() => document.fonts.ready)
      const group = page.getByRole('group', { name: 'Вид задач' })
      const tabs = strip(page)
      for (const [width, height] of [
        [1440, 900],
        [390, 844],
        [320, 710],
        [740, 390],
        [844, 390],
      ]) {
        await page.setViewportSize({ width, height })
        await aligned(group, 0)
        const board = button(page, 'Доска')
        const list = button(page, 'Список')
        const initial = await board.boundingBox()
        await board.press('ArrowRight')
        await expect(list).toBeFocused()
        await aligned(group, 1)
        expect(await board.boundingBox()).toEqual(initial)
        await list.press('Home')
        await expect(board).toBeFocused()
        await aligned(group, 0)
        if (width >= 741) {
          await expect(tabs).toHaveCount(0)
          continue
        }
        const choices = tabs.getByRole('button')
        await choices.first().tap()
        await aligned(tabs, 0)
        const bounds = () => choices.evaluateAll((items) => items.map((el) => el.getBoundingClientRect().x))
        const positions = await bounds()
        for (const index of [1, 2, 3, 0]) {
          const previous = (index + 3) % 4
          await choices.nth(previous).press('ArrowRight')
          await expect(choices.nth(index)).toBeFocused()
          await expect(choices.nth(index)).toHaveCSS('outline-style', 'solid')
          await aligned(tabs, index)
          await expect(page.locator('.lane').nth(index)).toBeInViewport({ ratio: 0.97 })
          expect(await bounds()).toEqual(positions)
        }
        await choices.nth(1).tap()
        await aligned(tabs, 1)
        await expect(column(page, 'В работе')).toBeInViewport({ ratio: 0.97 })
        await capture(page, 'thumb-' + width + '-' + colorScheme)
        await choices.first().tap()
        await aligned(tabs, 0)
      }
    })
  }
  test('Быстрый жест пальцем не меняет порядок колонок, отмена сохраняет выбор', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Для точного пути касания нужен Chromium CDP')
    await page.setViewportSize({ width: 390, height: 844 })
    await connect(page, 'member-1')
    await page.evaluate(() => document.fonts.ready)
    const cdp = await page.context().newCDPSession(page)
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', x?: number, y?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: x === undefined ? [] : [{ x, y: y!, id: 1, radiusX: 2, radiusY: 2 }],
      })
    const writes: string[] = []
    await page.route('**/api/changes', (route) => {
      writes.push(route.request().postDataJSON().command.type)
      return route.abort()
    })
    const tabs = strip(page)
    const items = tabs.getByRole('button')
    const original = await items.allTextContents()
    const a = await center(items.first())
    const b = await center(items.nth(2))
    await send('touchStart', a.x, a.y)
    await send('touchMove', a.x + 22, a.y)
    await send('touchMove', b.x, b.y)
    await expect(tabs).toHaveAttribute('data-scrubbing', '')
    await expect(items.nth(2)).toHaveAttribute('data-preview', '')
    await send('touchEnd')
    await aligned(tabs, 2)
    await expect(column(page, 'На проверке')).toBeInViewport({ ratio: 0.97 })
    await send('touchStart', b.x, b.y)
    await send('touchMove', b.x - 30, b.y)
    await send('touchMove', a.x, a.y)
    await send('touchCancel')
    await aligned(tabs, 2)
    await expect(column(page, 'На проверке')).toBeInViewport({ ratio: 0.97 })
    expect(await items.allTextContents()).toEqual(original)
    expect(writes).toEqual([])
  })
})

// В Playwright с сенсорным профилем Firefox имитация мыши не отправляет pointermove.
// Жест мыши проверяем в профиле с мышью во всех трёх браузерах.
for (const colorScheme of ['light', 'dark'] as const) {
  test('Плавное движение, перехват указателя, отпускание и отмена · ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'no-preference' })
    await page.setViewportSize({ width: 390, height: 844 })
    await connect(page, 'member-1')
    await page.evaluate(() => document.fonts.ready)
    const group = strip(page)
    const items = group.getByRole('button')
    const first = items.first()
    const second = items.nth(1)
    const third = items.nth(2)
    const begin = await center(first)
    const mid = await center(second)
    const end = await center(third)
    await page.mouse.move(begin.x, begin.y)
    await page.mouse.down()
    await page.mouse.move((mid.x + begin.x) / 2, mid.y, { steps: 5 })
    await expect(group).toHaveAttribute('data-scrubbing', '')
    expect(Math.abs((await thumb(group)).center - (mid.x + begin.x) / 2)).toBeLessThan(1.5)
    expect((await thumb(group)).duration).toBe(0)
    await expect(first).toHaveAttribute('aria-pressed', 'true')
    await capture(page, 'scrub-' + colorScheme)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await aligned(group, 0)
    await page.mouse.move(begin.x, begin.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 8 })
    await page.mouse.up()
    await aligned(group, 2)
    await expect(third).toBeFocused()
    await expect(column(page, 'На проверке')).toBeInViewport({ ratio: 0.97 })
    // После клика должна существовать реальная промежуточная позиция.
    const moves = await group.evaluate(async (row) => {
      const pill = () => new DOMMatrixReadOnly(getComputedStyle(row, '::before').transform).m41
      const start = pill()
      row.querySelector('button')!.click()
      let shifted = false
      for (let i = 0; i < 60; i++) {
        await new Promise(requestAnimationFrame)
        const x = pill()
        if (x > 6 && x < start - 1) shifted = true
        if (x < 5) break
      }
      return shifted
    })
    expect(moves).toBe(true)
    await aligned(group, 0)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await third.click()
    await aligned(group, 2)
    expect((await thumb(group)).duration).toBe(0)
    await expect(column(page, 'На проверке')).toBeInViewport({ ratio: 0.97 })
    await first.click()
    await aligned(group, 0)
    const layout = page.getByRole('group', { name: 'Вид задач' })
    const a = await center(button(page, 'Доска'))
    const b = await center(button(page, 'Список'))
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await page.mouse.move(b.x, b.y, { steps: 5 })
    await page.mouse.up()
    await aligned(layout, 1)
    await expect(page.locator('.as-list')).toBeVisible()
  })
}

test('Узкий экран, длинные названия, прокрутка до края и возврат по Home', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 710 })
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch()
    const json: Workspace = await response.json()
    const columns = json.projects[0].boards[0].columns
    for (const name of ['Командное обсуждение', 'Обратная связь от пользователей', 'Планирование', 'Архив']) {
      columns.push({ id: 'extra-' + columns.length, name, cards: [] })
    }
    await route.fulfill({ response, json })
  })
  await connect(page, 'member-1')
  await page.evaluate(() => document.fonts.ready)
  const tabs = strip(page)
  const items = tabs.getByRole('button')
  const a = await center(items.first())
  const box = (await tabs.boundingBox())!
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 3, a.y, { steps: 10 })
  await expect(items.last()).toHaveAttribute('data-preview', '')
  await page.mouse.up()
  await aligned(tabs, 7)
  await expect(column(page, 'Архив')).toBeInViewport({ ratio: 0.97 })
  await items.last().press('Home')
  await aligned(tabs, 0)
  await expect(column(page, 'К выполнению')).toBeInViewport({ ratio: 0.97 })
  await expect(items.first()).toBeFocused()
})
