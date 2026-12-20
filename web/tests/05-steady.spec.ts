import { expect, test, type Locator, type Page } from '@playwright/test'
import type { Workspace } from '../shared/model.ts'
import { boxCheck, button, capture, connect, option, settleSheet } from './helpers.ts'

// Ждём фактического завершения нажатия. Скорость отрисовки у браузеров разная.
async function settle(control: Locator) {
  await control.evaluate(async (node) => {
    await Promise.allSettled(node.getAnimations().map((a) => a.finished))
    await new Promise(requestAnimationFrame)
  })
}

async function checkSteady(page: Page, label: string) {
  const trigger = button(page, label)
  const first = option(page, 'К выполнению')
  await trigger.hover()
  await settle(trigger)

  // Проверки только до и после клика пропускают скачок в момент отпускания.
  // Копим разные положения и размеры за всё время двух открытий меню.
  const monitor = await trigger.evaluateHandle((anchor) => {
    const positions = { trigger: new Set<string>(), menu: new Set<string>(), row: new Set<string>() }
    function measure(node: Element | null, samples: Set<string>) {
      if (!node || getComputedStyle(node).visibility !== 'visible') return
      const { x, y, width, height } = node.getBoundingClientRect()
      samples.add([x, y, width, height].join(', '))
    }
    let frame: number
    function sample() {
      measure(anchor, positions.trigger)
      measure(document.querySelector('.popup'), positions.menu)
      measure(document.querySelector('.popup .option'), positions.row)
      frame = requestAnimationFrame(sample)
    }
    sample()
    return () => {
      cancelAnimationFrame(frame)
      return Object.entries(positions).map(([name, values]) => ({ name, boxes: [...values] }))
    }
  })

  async function press(control: Locator) {
    await control.hover()
    await page.mouse.down()
    await settle(control)
    await page.mouse.up()
    await settle(trigger)
  }
  await press(trigger)
  await expect(first).toBeVisible()
  await boxCheck(page)
  await press(trigger)
  await expect(first).toHaveCount(0)
  await trigger.click()
  await expect(first).toBeVisible()
  await press(first)
  await expect(first).toHaveCount(0)
  await expect(trigger).toBeFocused()
  const results = await monitor.evaluate((stop) => stop())
  await monitor.dispose()
  for (const { name, boxes } of results) expect(boxes, label + ' · ' + name).toHaveLength(1)
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [1440, 390]) {
    test('Неподвижные меню и закрытие справа · ' + width + ' · ' + colorScheme, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 })
      // На широком экране переход нужен, когда все колонки не помещаются.
      await page.route('**/api/workspace', async (route) => {
        const response = await route.fetch()
        const data: Workspace = await response.json()
        data.projects[0].boards[0].columns.push(
          { id: 'preview-5', name: 'Обсуждение', cards: [] },
          { id: 'preview-6', name: 'Публикация', cards: [] }
        )
        await route.fulfill({ response, json: data })
      })
      await connect(page, 'member-1')
      await page.evaluate(() => document.fonts.ready)
      await checkSteady(page, 'Перейти к колонке')
      await button(page, 'Новая задача').click()
      await settleSheet(page)
      const close = button(page, 'Закрыть')
      await expect(close).toBeVisible()
      await expect(close).not.toHaveClass(/\bglass\b/)
      await expect(close).toHaveCSS('background-image', 'none')
      await expect(close).toHaveCSS('box-shadow', 'none')
      const head = (await page.locator('.sheet-head').boundingBox())!
      const box = (await close.boundingBox())!
      expect([box.width, box.height]).toEqual([44, 44])
      expect(head.x + head.width - box.x - box.width).toBeLessThanOrEqual(24)
      await checkSteady(page, 'Колонка')
      await close.click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  }
}

// Поворот принадлежит шеврону. У всей строки фон остаётся прозрачным.
async function fieldState(field: Locator, open: boolean) {
  await expect(field).toHaveAttribute('aria-expanded', String(open))
  await expect(field.locator('[data-icon="down"]')).toHaveCSS(
    'transform',
    open ? 'matrix(-1, 0, 0, -1, 0, 0)' : 'none'
  )
  await settle(field)
  await expect(field).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(field).toHaveCSS('background-image', 'none')
}

async function centeredTag(row: Locator, checked: boolean) {
  await expect(row).toHaveAttribute('aria-checked', String(checked))
  const label = row.locator('.label')
  const tick = row.locator('[data-icon="check"]')
  await expect(tick).toHaveCount(checked ? 1 : 0)
  const outer = (await row.boundingBox())!
  const inner = (await label.boundingBox())!
  expect(Math.abs(inner.x + inner.width / 2 - outer.x - outer.width / 2)).toBeLessThan(0.5)
  expect(Math.abs(inner.y + inner.height / 2 - outer.y - outer.height / 2)).toBeLessThan(0.5)
  if (checked) expect(inner.x + inner.width).toBeLessThan((await tick.boundingBox())!.x)
  expect(
    await label.evaluate(
      (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
    )
  ).toBe(true)
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [1440, 320]) {
    const size = width + '-' + colorScheme
    test('Шевроны в форме и центр меток при выборе · ' + size, async ({ page }) => {
      const long = 'Проверка адаптивности интерфейса'
      await page.emulateMedia({ colorScheme })
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 710 })
      await page.route('**/api/workspace', async (route) => {
        const response = await route.fetch()
        const data: Workspace = await response.json()
        data.projects[0].boards[0].columns[0].cards[0].labels.push(long)
        await route.fulfill({ response, json: data })
      })
      await connect(page, 'member-1')
      await button(page, 'Новая задача').click()
      await settleSheet(page)
      const column = button(page, 'Колонка')
      const people = button(page, 'Исполнители')
      const tags = button(page, 'Выбрать метки')
      for (const field of [column, people, tags]) {
        await fieldState(field, false)
        await field.hover()
        await fieldState(field, false)
        await field.press('Enter')
        await fieldState(field, true)
        await boxCheck(page)
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('Escape')
        await expect(field).toBeFocused()
        await expect(field).toHaveCSS('outline-style', 'solid')
        await fieldState(field, false)
      }
      await expect(column).toHaveAccessibleDescription('К выполнению')
      await expect(people).toHaveAccessibleDescription('Не выбраны')
      await expect(tags).toHaveAccessibleDescription('Не выбраны')
      await column.click()
      await option(page, 'В работе').click()
      await expect(column).toHaveAccessibleDescription('В работе')
      await people.click()
      await page.getByRole('menuitemcheckbox', { name: /Пэм/ }).click()
      await expect(people).toHaveAccessibleDescription('Пэм Бисли')
      await page.keyboard.press('Escape')

      const design = page.getByRole('menuitemcheckbox', { name: 'Дизайн' })
      const multiline = page.getByRole('menuitemcheckbox', { name: long })
      await tags.click()
      await centeredTag(design, false)
      await centeredTag(multiline, false)
      await design.click()
      await expect(design).toBeFocused()
      await fieldState(tags, true)
      await design.hover()
      await centeredTag(design, true)
      const popup = (await page.locator('.popup').boundingBox())!
      const close = (await button(page, 'Закрыть').boundingBox())!
      expect(popup.y).toBeGreaterThanOrEqual(close.y + close.height)
      const trigger = (await tags.boundingBox())!
      expect(popup.width).toBe(176)
      expect(Math.abs(popup.y - trigger.y - trigger.height - 6)).toBeLessThan(1)
      expect(Math.abs(popup.x + popup.width - trigger.x - trigger.width)).toBeLessThan(1)
      expect(popup.y + popup.height).toBeLessThan((await button(page, 'Создать задачу').boundingBox())!.y)
      await capture(page, 'tag-center-' + size)
      await page.keyboard.press('End')
      const last = page.getByRole('menuitemcheckbox').last()
      await expect(last).toBeFocused()
      await expect(last).toBeInViewport({ ratio: 0.99 })
      await page.keyboard.press('Home')
      await multiline.click()
      await expect(tags).toHaveAccessibleDescription(long + ', Дизайн')
      await expect(multiline).toBeFocused()
      await centeredTag(multiline, true)
      await centeredTag(design, true)
      await page.keyboard.press('Escape')
      await expect(tags).toBeFocused()
      await fieldState(tags, false)
      await button(page, 'Закрыть').click()
      await button(page, 'Закрыть без сохранения').click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  }
}
