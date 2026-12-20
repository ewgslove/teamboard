import { test, expect, type Page } from '@playwright/test'
import { action, boxCheck, button, capture, connect, option } from './helpers.ts'

async function open(page: Page, label: string, shot: string) {
  await button(page, label).first().click()
  await expect(page.locator('.popup')).toBeVisible()
  await boxCheck(page)
  await capture(page, shot)
}

for (const width of [1440, 390, 320])
  for (const theme of ['light', 'dark'] as const) {
    const size = width + '-' + theme
    test('Меню и диалоги · ' + size, async ({ page }) => {
      const mobile = width < 600
      const shot = (name: string) => name + '-' + size
      await page.emulateMedia({ colorScheme: theme })
      await page.setViewportSize({ width, height: width === 1440 ? 900 : width === 390 ? 844 : 710 })
      await connect(page, 'member-1')
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(page.locator('select')).toHaveCount(0)
      await open(page, 'Фильтры', shot('filters'))
      await page.keyboard.press('Escape')
      await expect(button(page, 'Фильтры')).toBeFocused()
      await open(page, 'Настроить колонку «К выполнению»', shot('actions'))
      await action(page, 'Изменить колонку').hover()
      await page.keyboard.press('Escape')
      if (mobile) {
        await open(page, 'Перейти к колонке', shot('jump'))
        await option(page, 'В работе').click()
        await expect(page.locator('[data-column=doing]')).toBeInViewport({ ratio: 0.8 })
      }

      await button(page, 'Новая задача').click()
      await capture(page, shot('new'))
      const before = await page.locator('input[name=columnId]').inputValue()
      const field = button(page, 'Колонка')
      await field.focus()
      await page.keyboard.press('ArrowDown')
      await expect(page.locator('[role=option][aria-selected=true]')).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await boxCheck(page)
      await capture(page, shot('columns'))
      await page.keyboard.press('Escape')
      await expect(field).toBeFocused()
      await expect(page.locator('input[name=columnId]')).toHaveValue(before)
      await field.press('Enter')
      await expect(page.locator('[role=option][aria-selected=true]')).toBeFocused()
      await page.keyboard.press('End')
      await page.keyboard.press('Enter')
      await expect(field).toBeFocused()
      await expect(page.locator('input[name=columnId]')).toHaveValue('done')
      await field.click()
      await page.getByPlaceholder('Описание').click()
      await expect(page.locator('.popup')).toHaveCount(0)
      await expect(page.locator('input[name=columnId]')).toHaveValue('done')
      await field.press('Enter')
      await expect(option(page, 'Готово')).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(button(page, 'Исполнители')).toBeFocused()
      await expect(page.locator('.popup')).toHaveCount(0)

      await expect(button(page, 'Исполнители')).toHaveAccessibleDescription('Не выбраны')
      await open(page, 'Исполнители', shot('people'))
      await page.getByRole('menuitemcheckbox', { name: /Пэм/ }).click()
      await expect(button(page, 'Исполнители')).toContainText('Пэм')
      await expect(button(page, 'Исполнители')).toHaveAccessibleDescription('Пэм Бисли')
      await expect(button(page, 'Исполнители')).toHaveAttribute('aria-expanded', 'true')
      await expect(page.getByRole('menuitemcheckbox', { name: /Пэм/ })).toHaveAttribute(
        'aria-checked',
        'true'
      )
      await page.keyboard.press('Escape')
      await button(page, 'Календарь').click()
      await expect(page.getByRole('group', { name: 'Выбор даты' })).toBeVisible()
      await expect(button(page, 'Создать задачу')).toBeInViewport({ ratio: 1 })
      await capture(page, shot('calendar'))
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('Enter')
      await expect(page.getByLabel('Срок', { exact: true })).not.toHaveValue('')
      await button(page, 'Закрыть').click()
      await button(page, 'Закрыть без сохранения').click()

      if (mobile) await button(page, 'Открыть меню').click()
      await page.locator('.workspace-button').click()
      await capture(page, shot('projects'))
      await button(page, 'Закрыть').click()
      if (mobile && !(await page.locator('.sidebar').isVisible())) await button(page, 'Открыть меню').click()
      await page.locator('.nav-row').filter({ hasText: 'Участники' }).click()
      await capture(page, shot('members'))
      await open(page, 'Роль — Пэм Бисли', shot('roles'))
      await page.keyboard.press('Escape')
      await button(page, 'Пригласить участника').click()
      await capture(page, shot('invite-form'))
      await expect(button(page, 'По ссылке')).toHaveAttribute('aria-pressed', 'true')
      await button(page, 'Лично').click()
      await expect(button(page, 'Отправить приглашение')).toBeDisabled()
      await button(page, 'Тоби Флендерсон').click()
      await expect(button(page, 'Тоби Флендерсон')).toHaveAttribute('aria-pressed', 'true')
      await capture(page, shot('invite-choice'))
      await open(page, 'Роль', shot('invite-role'))
      await page.keyboard.press('Escape')
      await expect(button(page, 'Отправить приглашение')).toBeEnabled()
      await button(page, 'Закрыть').click()
      await expect(page.locator('dialog')).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    })
  }

test('Длинные названия, прокрутка, граница модального окна и клавиатура', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 560 })
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    const cols = data.projects[0].boards[0].columns
    for (let i = 0; i < 32; i++)
      cols.push({
        id: 'extra-' + i,
        name: 'Длинное название колонки ' + i + ' ' + 'проверка'.repeat(6),
        cards: [],
      })
    await route.fulfill({ response, json: data })
  })
  await connect(page, 'member-1')
  await button(page, 'Новая задача').click()
  await open(page, 'Колонка', 'scrolling-menu')
  const rows = page.getByRole('option')
  await page.keyboard.press('End')
  await expect(rows.last()).toBeFocused()
  await expect(rows.last()).toBeInViewport()
  expect(await page.locator('.popup').evaluate((e) => e.scrollTop)).toBeGreaterThan(0)
  await boxCheck(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('input[name=columnId]')).toHaveValue('backlog')
})
