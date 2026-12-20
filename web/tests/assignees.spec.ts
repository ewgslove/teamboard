import { expect, test } from '@playwright/test'
import { boxCheck, button, capture, connect, fixture, settleSheet } from './helpers.ts'

test.use({ hasTouch: true })

const sizes = [
  [320, 568],
  [390, 844],
  [1440, 900],
]

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [width, height] of sizes) {
    test(`Несколько исполнителей за одно открытие · ${width} · ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await connect(page, 'member-1')
      await button(page, 'Новая задача').click()
      await settleSheet(page)
      const field = button(page, 'Исполнители')
      const menu = page.getByRole('menu', { name: 'Исполнители' })
      const people = menu.getByRole('menuitemcheckbox')
      const first = people.first()
      const pam = people.nth(1)
      const jim = people.nth(2)
      const before = await field.boundingBox()
      await field.press('ArrowDown')
      await expect(first).toBeFocused()
      await boxCheck(page)
      const position = await menu.boundingBox()
      await pam.click()
      await expect(pam).toBeChecked()
      await expect(pam).toBeFocused()
      await jim.tap()
      await expect(jim).toBeChecked()
      await expect(jim).toBeFocused()
      await expect(field).toHaveAccessibleDescription('Пэм Бисли, Джим Халперт')
      expect(await menu.boundingBox()).toEqual(position)
      expect(await field.boundingBox()).toEqual(before)
      await capture(page, 'people-multiple-' + width + '-' + colorScheme)
      await page.keyboard.press('ArrowUp')
      await expect(pam).toBeFocused()
      await page.keyboard.press('Space')
      await expect(pam).not.toBeChecked()
      await page.keyboard.press('Enter')
      await expect(pam).toBeChecked()
      await jim.click()
      await expect(jim).not.toBeChecked()
      await pam.tap()
      await expect(pam).not.toBeChecked()
      await expect(field).toHaveAccessibleDescription('Не выбраны')
      await page.keyboard.press('Enter')
      await page.keyboard.press('Escape')
      await expect(field).toBeFocused()
      await expect(menu).toHaveCount(0)
      await expect(field).toHaveAccessibleDescription('Пэм Бисли')
      await capture(page, 'people-closed-' + width + '-' + colorScheme)
      await field.tap()
      await expect(pam).toBeChecked()
      await field.tap()
      await expect(menu).toHaveCount(0)
      await expect(field).toBeFocused()
      await field.press('ArrowUp')
      await expect(people.last()).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(menu).toHaveCount(0)
      await expect(page.getByLabel('Срок', { exact: true })).toBeFocused()
      await field.press('Enter')
      await expect(first).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(button(page, 'Колонка')).toBeFocused()
      await expect(menu).toHaveCount(0)
      await field.click()
      await page.getByPlaceholder('Название задачи').click()
      await expect(menu).toHaveCount(0)
      await expect(page.getByPlaceholder('Название задачи')).toBeFocused()
    })
  }
}

test('Длинные имена и прокрутка при выборе исполнителей', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await fixture(page, (data) => {
    for (let i = 0; i < 12; i++) {
      data.projects[0].members.push({
        id: 'guest-' + i,
        name: 'Длинное имя участника проекта ' + i,
        role: 'editor',
      })
    }
  })
  await connect(page, 'member-1')
  await button(page, 'Новая задача').click()
  await settleSheet(page)
  await button(page, 'Исполнители').press('Enter')
  const menu = page.getByRole('menu', { name: 'Исполнители' })
  const last = menu.getByRole('menuitemcheckbox').last()
  await page.keyboard.press('End')
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 0.99 })
  const before = await menu.evaluate((el) => el.scrollTop)
  expect(before).toBeGreaterThan(0)
  await last.tap()
  await expect(last).toBeChecked()
  await expect(last).toBeInViewport({ ratio: 0.99 })
  expect(await menu.evaluate((el) => el.scrollTop)).toBe(before)
  await boxCheck(page)
  await page.keyboard.press('Home')
  await expect(menu.getByRole('menuitemcheckbox').first()).toBeFocused()
  await page.unrouteAll({ behavior: 'wait' })
})
