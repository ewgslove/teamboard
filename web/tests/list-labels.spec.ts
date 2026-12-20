import { expect, test, type Page } from '@playwright/test'
import type { Card } from '../shared/model.ts'
import { button, capture, connect, fixture } from './helpers.ts'

const tags = ['Web', 'Дизайн', 'Команда', 'MCP', 'Тесты', 'Ядро']
const row = (page: Page, id: string) => page.locator('.list-item:has([data-card="' + id + '"])')

async function openList(page: Page, readOnly = false) {
  await fixture(page, ({ projects, me }) => {
    const { boards, members } = projects[0]
    if (readOnly) members.find((member) => member.id === me.id)!.role = 'viewer'
    const task = (id: string, count: number): Card => ({
      id,
      title: 'Добавить фильтры по сроку и участникам',
      description: '',
      labels: tags.slice(0, count),
      dueDate: '2028-09-10',
      assigneeIds: members.slice(0, 2).map((m) => m.id),
      attachments: [],
      version: 1,
    })
    boards[0].columns.at(-1)!.cards.push({ ...task('last', 6), labels: [...tags, 'Ещё 1', 'Ещё 2'] })
    boards[0].columns[0].cards = [
      task('two', 2),
      task('six', 6),
      task('three', 3),
      task('four', 4),
      {
        ...task('long', 0),
        labels: Array.from({ length: 10 }, (_, i) => 'Ш'.repeat(31) + i),
        attachments: Array.from({ length: 10 }, (_, i) => ({ id: 'pdf-' + i, name: i + '.pdf', size: 12 })),
      },
    ]
  })
  await connect(page, 'member-1')
  await button(page, 'Список').click()
  await page.evaluate(() => document.fonts.ready)
}

for (const colorScheme of ['light', 'dark'] as const) {
  test('Метки в списке не сдвигают срок и исполнителей · ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.setViewportSize({ width: 1122, height: 900 })
    await openList(page)
    const item = row(page, 'six')
    const card = item.locator('[data-card]')
    const more = item.locator('.more-labels')
    const extra = item.locator('.extra-labels')
    const next = row(page, 'three')
    await expect(item.locator('.list-chips .label:visible')).toHaveText(tags.slice(0, 2))
    await expect(row(page, 'two').locator('.more-labels')).toBeHidden()
    await expect(next.locator('.more-labels')).toHaveText('+1')
    await expect(row(page, 'four').locator('.more-labels')).toHaveText('+2')
    await expect(more).toHaveText('+4')
    await expect(card).toHaveAccessibleDescription(/Команда.*MCP.*Тесты.*Ядро/)
    await expect(card.locator('button')).toHaveCount(0)
    const layout = () =>
      Promise.all([more, card.locator('time'), card.locator('.assigned')].map((e) => e.boundingBox()))
    const before = await layout()
    const previous = (await row(page, 'two').boundingBox())!
    const current = (await item.boundingBox())!
    expect(current.height).toBe(previous.height)
    for (const rect of before) {
      expect(Math.abs(rect!.y + rect!.height / 2 - current.y - current.height / 2)).toBeLessThan(1)
    }
    await card.focus()
    await page.keyboard.press('Tab')
    await expect(more).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await expect(extra.locator('.label')).toHaveText(tags.slice(2))
    expect(await layout()).toEqual(before)
    const opened = (await extra.boundingBox())!
    expect(opened.y).toBeGreaterThan(before[0]!.y + before[0]!.height)
    expect((await next.boundingBox())!.y).toBeGreaterThan(opened.y + opened.height)
    await capture(page, 'list-labels-1122-' + colorScheme)
    await page.keyboard.press('Escape')
    await expect(more).toBeFocused()
    await expect(extra).toBeHidden()
    await more.click()
    await expect(extra).toBeVisible()
    await more.click()
    await expect(extra).toBeHidden()
    await expect(page.locator('.task-sheet,.dragged')).toHaveCount(0)
  })
}

test('В режиме чтения фокус возвращается к задаче, если после смены ширины все метки помещаются', async ({ page }) => {
  await openList(page, true)
  const item = row(page, 'six')
  const more = item.locator('.more-labels')
  const card = item.locator('[data-card]')
  await expect(card).toHaveAttribute('data-readonly', 'true')
  await more.press('Space')
  await expect(item.locator('.extra-labels')).toBeVisible()
  await page.setViewportSize({ width: 700, height: 900 })
  await expect(more).toBeHidden()
  await expect(item.locator('.list-chips .label:visible')).toHaveText(tags)
  await expect(item.locator('.extra-labels')).toBeHidden()
  await expect(card).toBeFocused()
})

test.describe('Метки на телефоне', () => {
  test.use({ hasTouch: true })

  for (const width of [320, 390]) {
    test('Метки последней задачи остаются над панелью · ' + width, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 })
      await openList(page)
      await page.locator('.lanes').evaluate((list) => { list.scrollTop = list.scrollHeight })
      const last = row(page, 'last')
      const more = last.locator('.more-labels')
      await more.tap()
      await expect(more).toBeInViewport({ ratio: 1 })
      const extra = last.locator('.extra-labels')
      await expect(extra).toBeVisible()
      const rect = (await extra.boundingBox())!
      const dock = (await page.locator('.dock-controls').boundingBox())!
      expect(rect.y + rect.height).toBeLessThanOrEqual(dock.y)
      await more.tap()
      await expect(extra).toBeHidden()
    })

    test('Длинные метки, файлы и срок · ' + width, async ({ page, browserName }) => {
      await page.setViewportSize({ width, height: 844 })
      await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' })
      await openList(page)
      const item = row(page, 'long')
      const more = item.locator('.more-labels')
      const files = item.locator('.file-count')
      await expect(more).toHaveText('+10')
      await expect(files).toHaveText('10')
      const rect = (await more.boundingBox())!
      const file = (await files.boundingBox())!
      expect(file.x).toBeGreaterThan(rect.x + rect.width)
      expect((await item.locator('time').boundingBox())!.x).toBeGreaterThan(file.x + file.width)
      if (browserName === 'chromium') {
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }],
        })
        await page.waitForTimeout(500)
        await expect(page.locator('.dragged,.insert-line')).toHaveCount(0)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await cdp.detach()
      }
      if ((await more.getAttribute('aria-expanded')) !== 'true') await more.tap()
      const labels = item.locator('.extra-labels .label')
      await expect(labels).toHaveCount(10)
      expect(await labels.evaluateAll((els) => els.every((e) => e.scrollWidth <= e.clientWidth + 1))).toBe(true)
      await labels.last().scrollIntoViewIfNeeded()
      await expect(labels.last()).toBeInViewport()
      await capture(page, 'list-labels-long-' + width)
      await more.tap()
      await expect(more).toHaveAttribute('aria-expanded', 'false')
      await expect(page.locator('.task-sheet')).toHaveCount(0)
    })
  }
})
