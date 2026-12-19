import { test, expect, type Locator, type Page } from '@playwright/test'
import { button, capture, connect, settleSheet } from './helpers.ts'
import { mkdir } from 'node:fs/promises'

async function plain(control: Locator, keyboard = false) {
  await expect(control).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(control).toHaveCSS('background-image', 'none')
  await expect(control).toHaveCSS('box-shadow', 'none')
  await expect(control).toHaveCSS('border-top-width', '0px')
  await expect(control).toHaveCSS('outline-style', keyboard ? 'solid' : 'none')
  await expect(control).toHaveCSS('transform', 'none')
  await expect(control).not.toHaveAttribute('title')
}

async function crop(page: Page, control: Locator, suffix: string) {
  const dir = process.env.EVIDENCE_DIR
  if (!dir) return
  const box = (await control.boundingBox())!
  await mkdir(dir, { recursive: true })
  const width = Math.min(144, page.viewportSize()!.width - box.x + 49)
  await page.screenshot({
    path: dir + '/close-' + suffix + '.png',
    animations: 'disabled',
    clip: { x: box.x - 49, y: box.y - 13, width, height: 86 },
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [1440, 390, 320]) {
    const size = width + '-' + colorScheme
    test.describe('Крестики · ' + size, () => {
      test.use({
        colorScheme,
        hasTouch: width < 741,
        viewport: { width, height: width === 1440 ? 900 : width === 390 ? 844 : 710 },
      })
      test('Прозрачная область нажатия и видимый фокус только с клавиатуры', async ({ page }) => {
        await connect(page, 'member-1')
        const create = button(page, 'Новая задача')
        await create.click()
        await settleSheet(page)
        const close = button(page, 'Закрыть')
        const box = (await close.boundingBox())!
        expect([box.width, box.height]).toEqual([44, 44])
        await plain(close)
        await crop(page, close, 'rest-' + size)
        const idle = await close.evaluate((el) => getComputedStyle(el).color)
        await close.hover()
        await plain(close)
        await expect(close).not.toHaveCSS('color', idle)
        await crop(page, close, 'hover-' + size)
        await page.mouse.down()
        await plain(close)
        await crop(page, close, 'pressed-' + size)
        expect(await close.boundingBox()).toEqual(box)
        await page.mouse.up()
        await expect(page.getByRole('dialog')).toHaveCount(0)

        await page.mouse.move(1, 1)
        await create.press('Enter')
        await settleSheet(page)
        await page.keyboard.press('Shift+Tab')
        await expect(close).toBeFocused()
        await plain(close, true)
        await crop(page, close, 'keyboard-' + size)
        await close.press('Enter')
        await expect(create).toBeFocused()

        if (width < 741) {
          await button(page, 'Открыть меню').tap()
          const panel = button(page, 'Скрыть меню')
          await panel.hover()
          await plain(panel)
          await panel.tap()
          await create.tap()
        } else await create.click()
        await page
          .locator('input[type=file]')
          .setInputFiles({ name: 'Данные.txt', mimeType: 'text/plain', buffer: Buffer.from('Пример') })
        const remove = button(page, 'Убрать Данные.txt')
        await remove.hover()
        await plain(remove)
        await capture(page, 'close-file-' + size)
        await remove.click()
        await expect(remove).toHaveCount(0)
        if (width < 741) await close.tap()
        else await close.click()
        await expect(page.getByRole('dialog')).toHaveCount(0)
      })
    })
  }
}
