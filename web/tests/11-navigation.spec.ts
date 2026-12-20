import { expect, test, type Page } from '@playwright/test'
import { connect, fixture } from './helpers.ts'

test.use({ viewport: { width: 1440, height: 900 } })
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' })
})

async function openBoard(page: Page, count = 4) {
  if (count === 6) {
    await fixture(page, (data) => {
      data.projects[0].boards[0].columns.push(
        { id: 'check', name: 'Обсуждение', cards: [] },
        { id: 'publish', name: 'Публикация', cards: [] }
      )
    })
  }
  await connect(page, 'member-1')
  await expect(page.locator('.lanes > .lane')).toHaveCount(count)
  await page.evaluate(() => document.fonts.ready)
}

async function toggleTwice(page: Page, interrupt = false) {
  return page.evaluate(async (interrupt) => {
    const panel = document.querySelector<HTMLElement>('.sidebar')!
    const toggle = panel.querySelector<HTMLButtonElement>('.panel-toggle')!
    const frame = () => new Promise(requestAnimationFrame)

    function measure() {
      const board = document.querySelector('.board-main')!.getBoundingClientRect()
      const view = document.querySelector('.view-switch')!.getBoundingClientRect()
      const actions = document.querySelector('.team-actions')!.getBoundingClientRect()
      const toolsStart = document.querySelector('.background-tool')!.getBoundingClientRect()
      const keys = getComputedStyle(panel.querySelector('kbd')!)
      const tools = document.querySelectorAll(
        '.board-head[data-inline] :is(.view-switch, .tool-group > button, .team-actions > button, .create)'
      )
      const boxes = Array.from(tools, (tool) => tool.getBoundingClientRect())
      return {
        x: board.left,
        viewY: view.top,
        viewX: view.left - board.left,
        actionsX: actions.left,
        toolsX: toolsStart.left,
        seam: board.left - panel.getBoundingClientRect().right,
        y: document.querySelector('.lanes')!.getBoundingClientRect().top,
        shortcut: keys.display === 'none' ? 0 : Number(keys.opacity),
        gaps: boxes.slice(1).map((box, i) => box.left - boxes[i].right),
      }
    }

    // Устанавливаем время сами. Кадр на 80 мс воспроизводится и на медленной машине.
    async function move(stopEarly: boolean) {
      toggle.click()
      await frame()
      const animations = document.getAnimations()
      for (const animation of animations) animation.pause()
      await Promise.all(animations.map((animation) => animation.ready))
      const times = stopEarly ? [0, 40, 80] : [0, 40, 80, 160, 240, 280]
      const samples = times.map((time) => {
        for (const animation of animations) animation.currentTime = time
        return measure()
      })
      if (!stopEarly) {
        for (const animation of animations) animation.finish()
        await frame()
        await frame()
      }
      return { samples, end: measure(), animated: animations.length > 0 }
    }

    const start = measure()
    const close = await move(interrupt)
    const open = await move(false)
    return { start, close, open, sliding: panel.hasAttribute('data-slide') }
  }, interrupt)
}

for (const count of [4, 6]) {
  test('Панель движется без скачков доски, колонок ' + count, async ({ page }) => {
    await openBoard(page, count)
    const { start, close, open, sliding } = await toggleTwice(page)
    for (const sample of [start, ...close.samples, close.end, ...open.samples, open.end]) {
      expect(sample.y).toBe(start.y)
      expect(sample.viewY).toBe(start.viewY)
      expect(sample.seam).toBe(0)
      expect(sample.gaps).toHaveLength(count === 4 ? 6 : 0)
      // Firefox возвращает дробные координаты, например 9,99997 вместо 10.
      for (const gap of sample.gaps) expect(gap).toBeCloseTo(10, 3)
    }
    expect(close.samples[0].x).toBe(start.x)
    expect(close.samples[2].x).toBeLessThan(start.x)
    expect(close.samples[2].x).toBeGreaterThan(close.end.x)
    expect(open.samples[0].x).toBe(close.end.x)
    expect(open.samples[2].x).toBeGreaterThan(close.end.x)
    expect(open.samples[2].x).toBeLessThan(start.x)
    expect(open.samples.slice(0, 3).map((s) => s.shortcut)).toEqual([0, 0, 0])
    expect(open.end.shortcut).toBe(1)
    expect(open.end).toEqual(start)
    expect(sliding).toBe(false)
    const views = page.locator('.view-switch')
    const before = await views.boundingBox()
    await views.getByRole('button', { name: 'Список' }).click()
    expect(await views.boundingBox()).toEqual(before)
  })
}

test('На планшете переключатель движется вместе с доской, кнопки справа неподвижны', async ({ page }) => {
  await page.setViewportSize({ width: 830, height: 1074 })
  await openBoard(page)
  const { start, close, open } = await toggleTwice(page)
  expect(close.end.x).toBeGreaterThan(start.x)
  expect(close.samples[2].x).toBeGreaterThan(start.x)
  expect(close.samples[2].x).toBeLessThan(close.end.x)
  for (const sample of [...close.samples, close.end, ...open.samples, open.end]) {
    expect(sample.seam).toBeCloseTo(0, 3)
    expect(sample.viewX).toBeCloseTo(start.viewX, 3)
    expect(sample.viewY).toBe(start.viewY)
    expect(sample.actionsX).toBeCloseTo(start.actionsX, 3)
    expect(sample.toolsX).toBeCloseTo(start.toolsX, 3)
    expect(sample.y).toBe(start.y)
  }
  expect(open.end).toEqual(start)
})

test('Повторное нажатие разворачивает панель из текущего положения', async ({ page }) => {
  await openBoard(page)
  const { start, close, open, sliding } = await toggleTwice(page, true)
  expect(close.end.x).toBeLessThan(start.x)
  expect(open.samples[0].x).toBeCloseTo(close.end.x, 1)
  expect(open.samples[2].x).toBeGreaterThan(close.end.x)
  expect(open.end).toEqual(start)
  expect(sliding).toBe(false)
})

test('При уменьшенном движении панель переключается сразу', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openBoard(page)
  const { start, close, open } = await toggleTwice(page)
  expect(close.animated || open.animated).toBe(false)
  expect(close.end.x).toBeLessThan(start.x)
  expect(open.end).toEqual(start)
})
