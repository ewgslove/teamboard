import { expect, test, type Locator } from '@playwright/test'
import { button, connect } from './helpers.ts'

test.use({ hasTouch: true })

async function expectVisibleFocus(target: Locator) {
  await expect(target).toBeFocused()
  await expect(target).toBeInViewport({ ratio: 1 })
  // Заголовок и кнопка сохранения остаются на экране при прокрутке формы.
  const bounds = await target.evaluate((el) => {
    const body = el.closest('.sheet-body')!.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    return { top: rect.top, bottom: rect.bottom, start: body.top, end: body.bottom }
  })
  expect(bounds.top).toBeGreaterThanOrEqual(bounds.start)
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.end)
}

const sizes = [
  [568, 320],
  [844, 390],
  [390, 844],
  [1440, 900],
]

for (const [width, height] of sizes) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`Видимость фокуса в календаре · ${width} × ${height} · ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await connect(page, 'member-1')
      await button(page, 'Новая задача').click()
      const date = page.getByLabel('Срок', { exact: true })
      const toggle = button(page, 'Календарь')
      await date.fill('26.12.2026')
      await toggle.press('Enter')
      await expectVisibleFocus(button(page, '26.12.2026'))
      await page.keyboard.press('ArrowDown')
      await expectVisibleFocus(button(page, '02.01.2027'))
      await page.keyboard.press('ArrowUp')
      await expectVisibleFocus(button(page, '26.12.2026'))
      await page.keyboard.press('ArrowRight')
      await expectVisibleFocus(button(page, '27.12.2026'))
      await page.keyboard.press('Escape')
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expectVisibleFocus(toggle)
      await expect(date).toHaveValue('26.12.2026')

      await toggle.tap()
      await expectVisibleFocus(button(page, '26.12.2026'))
      await page.keyboard.press('ArrowLeft')
      await expectVisibleFocus(button(page, '25.12.2026'))
      await page.keyboard.press('Enter')
      await expectVisibleFocus(toggle)
      await expect(date).toHaveValue('25.12.2026')
    })
  }
}
