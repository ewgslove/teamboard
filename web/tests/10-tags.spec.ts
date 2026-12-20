import { expect, test } from '@playwright/test'
import { boxCheck, button, capture, connect, fixture, settleSheet } from './helpers.ts'

test.use({ hasTouch: true })
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' })
})

const sizes = [
  [320, 480],
  [320, 710],
  [390, 844],
  [1024, 390],
  [1440, 900],
]

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [width, height] of sizes) {
    const size = width + 'x' + height + '-' + colorScheme
    test('Несколько меток без сдвига меню · ' + size, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await fixture(page, (data) => {
        const cards = data.projects[0].boards[0].columns.flatMap((column) => column.cards)
        cards.forEach((card, i) => {
          card.labels = ['Версия ' + i, 'Проверка интерфейса ' + i, 'Тестирование приложения ' + i]
        })
      })
      await connect(page, 'member-1')
      await button(page, 'Новая задача').click()
      await settleSheet(page)
      const field = button(page, 'Выбрать метки')
      const menu = page.getByRole('menu', { name: 'Выбрать метки' })
      const items = menu.getByRole('menuitemcheckbox')
      const last = items.last()
      await field.press('Enter')
      await expect(items.first()).toBeFocused()
      await capture(page, 'tags-open-' + size)
      const previous = items.nth((await items.count()) - 2)
      await page.keyboard.press('End')
      await expect(last).toBeFocused()
      await expect(last).toBeInViewport({ ratio: 0.99 })
      await boxCheck(page)
      async function position() {
        await page.evaluate(() => new Promise(requestAnimationFrame))
        return {
          menu: await menu.boundingBox(),
          field: await field.boundingBox(),
          scroll: await menu.evaluate((el) => el.scrollTop),
        }
      }
      const before = await position()
      const input = (await page.locator('.labels-input').boundingBox())!
      const body = (await page.locator('.sheet-body').boundingBox())!
      const files = (await page.locator('.files-group').boundingBox())!
      const bounds = before.menu!
      expect(bounds.y).toBeGreaterThanOrEqual(input.y + input.height)
      expect(before.field!.y).toBeGreaterThanOrEqual(body.y - 1)
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(body.y + body.height + 1)
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(files.y)
      await expect(button(page, 'Создать задачу')).toBeInViewport({ ratio: 1 })
      expect(before.scroll).toBeGreaterThan(0)
      await last.tap()
      await expect(last).toBeFocused()
      await expect(last).toBeChecked()
      expect(await position()).toEqual(before)
      await page.keyboard.press('ArrowUp')
      await expect(previous).toBeFocused()
      await page.keyboard.press('Space')
      await expect(previous).toBeChecked()
      await expect(last).toBeChecked()
      expect(await position()).toEqual(before)
      const selected = page.locator('.labels-input .label')
      await expect(selected.last()).toBeInViewport({ ratio: 0.99 })
      if (height > 430) await expect(selected.first()).toBeInViewport({ ratio: 0.99 })
      // Даже у длинного названия оба конца полностью круглые.
      for (const pills of [page.locator('.labels-input .label'), menu.locator('.label')]) {
        const round = await pills.evaluateAll((nodes) =>
          nodes.every(
            (node) =>
              parseFloat(getComputedStyle(node).borderRadius) >= node.getBoundingClientRect().height / 2
          )
        )
        expect(round).toBe(true)
      }
      await capture(page, 'tags-multiple-' + size)
      await last.click()
      await expect(last).toBeFocused()
      await expect(last).not.toBeChecked()
      await previous.click()
      await expect(previous).toBeFocused()
      await expect(previous).not.toBeChecked()
      await expect(field).toHaveAccessibleDescription('Не выбраны')
      expect(await position()).toEqual(before)
      await page.keyboard.press('Enter')
      await expect(previous).toBeChecked()
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(field).toBeFocused()
      const remove = page.getByRole('button', { name: /Убрать метку/ })
      await expect(remove).toHaveCount(1)
      await field.tap()
      await expect(previous).toBeChecked()
      await field.tap()
      await expect(menu).toHaveCount(0)
      await expect(field).toBeFocused()
      await field.press('ArrowUp')
      await page.keyboard.press('Tab')
      await expect(menu).toHaveCount(0)
      await expect(remove).toBeFocused()
      await field.press('Enter')
      await expect(items.first()).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(menu).toHaveCount(0)
      await expect(button(page, 'Календарь')).toBeFocused()

      // После переноса меток на несколько строк кнопка под ними должна
      // сработать с первого нажатия, даже если список ещё открыт.
      await field.press('Enter')
      await expect(items.first()).toBeFocused()
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press('Space')
        await page.keyboard.press('ArrowDown')
      }
      await expect(menu.getByRole('menuitemcheckbox', { checked: true })).toHaveCount(6)
      const attach = button(page, 'Прикрепить файл')
      await Promise.all([
        page.waitForEvent('filechooser', { timeout: 6000 }),
        width < 741 ? attach.tap() : attach.click(),
      ])
      await expect(menu).toHaveCount(0)
      await expect(remove).toHaveCount(6)
    })
  }
}
