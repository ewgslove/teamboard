import { expect, test } from '@playwright/test'
import { boxCheck, button, capture, connect, settleSheet } from './helpers.ts'

test.use({ hasTouch: true })

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [width, height] of [
    [320, 710],
    [390, 844],
    [1440, 900],
  ]) {
    test(`Шапка задачи и фокус при вводе · ${width} · ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await connect(page, 'member-1')
      const open = button(page, 'Новая задача')
      if (width < 600) await open.tap()
      else await open.click()
      const name = page.getByPlaceholder('Название задачи')
      const description = page.getByPlaceholder('Описание')
      const header = page.locator('.task-sheet .sheet-head')
      const heading = header.getByRole('heading', { name: 'Новая задача' })
      await expect(name).toBeFocused()
      await expect(name).toHaveCSS('outline-style', 'none')
      await page.evaluate(() => document.fonts.ready)
      await settleSheet(page)
      const frame = (await header.boundingBox())!
      const title = (await heading.boundingBox())!
      const close = (await button(page, 'Закрыть').boundingBox())!
      const first = (await name.boundingBox())!
      expect(frame.height).toBe(64)
      expect(title.x + title.width / 2).toBeCloseTo(frame.x + frame.width / 2, 0)
      expect(title.y + title.height / 2).toBeCloseTo(close.y + close.height / 2, 0)
      expect(first.y).toBeCloseTo(frame.y + frame.height, 0)
      expect((await description.boundingBox())!.y).toBeCloseTo(first.y + first.height, 0)
      await capture(page, 'task-header-' + width + '-' + colorScheme)
      const line = await name.evaluate((node) => getComputedStyle(node).backgroundImage)
      expect(line).toContain('linear-gradient')
      await name.fill('Согласовать план запуска проекта со всеми участниками команды')
      await name.press('Tab')
      await expect(description).toBeFocused()
      await expect(description).toHaveCSS('outline-style', 'solid')
      if (width === 1440) await capture(page, 'task-tab-1440-' + colorScheme)
      await expect(name).toHaveCSS('background-image', line)
      await description.press('Shift+Tab')
      await expect(name).toBeFocused()
      await expect(name).toHaveCSS('outline-style', 'solid')
      await description.tap()
      await expect(description).toHaveCSS('outline-style', 'none')
      await description.fill('Собрать предложения и выбрать дату показа')
      await button(page, 'Выбрать метки').click()
      for (const label of ['Web', 'Ядро']) {
        const item = page.getByRole('menuitemcheckbox', { name: label, exact: true })
        await item.click()
        await expect(item).toBeChecked()
      }
      await boxCheck(page)
      await capture(page, 'task-selection-' + width + '-' + colorScheme)
      await heading.click()
      await expect(page.getByRole('menu')).toHaveCount(0)
      const labels = page.locator('.labels-input .label')
      await expect(labels).toHaveCount(2)
      const left = (await labels.first().boundingBox())!
      const input = (await page.getByPlaceholder('Добавить метку').boundingBox())!
      expect(Math.abs(left.y + left.height / 2 - input.y - input.height / 2)).toBeLessThan(1)
      await expect(page.locator('.file-heading')).toBeInViewport({ ratio: 0.99 })
      await expect(button(page, 'Создать задачу')).toBeInViewport({ ratio: 1 })
      await capture(page, 'task-pills-' + width + '-' + colorScheme)
      await button(page, 'Закрыть').click()
      await button(page, 'Закрыть без сохранения').click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await open.press('Enter')
      await expect(name).toBeFocused()
      await expect(name).toHaveCSS('outline-style', 'solid')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  }
}
