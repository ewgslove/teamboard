import { test, expect } from '@playwright/test'
import { button, capture, connect } from './helpers.ts'

for (const theme of ['light', 'dark'] as const) {
  test('Переключатель колонок, доступ с клавиатуры и фокус меню · ' + theme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await connect(page, 'member-1')
    const strip = page.getByRole('navigation', { name: 'Колонки' })
    await expect(strip).toBeHidden()
    const ids = ['backlog', 'doing', 'review', 'done']
    for (const width of [320, 390, 720, 768, 960]) {
      await page.setViewportSize({ width, height: width === 320 ? 710 : 844 })
      await expect(strip).toBeVisible()
      const pills = strip.getByRole('button')
      await expect(pills).toHaveCount(4)
      expect(await strip.evaluate((el) => el.clientWidth >= el.scrollWidth - 1)).toBe(true)
      await pills.nth(0).click()
      for (const i of [0, 1, 2, 3]) {
        if (i > 0) await page.keyboard.press('ArrowRight')
        const pill = pills.nth(i)
        await expect(pill).toBeFocused()
        await expect(pill).toHaveAttribute('aria-pressed', 'true')
        await expect(page.locator('[data-column=' + ids[i] + ']')).toBeInViewport({ ratio: 0.83 })
        if (width === 320 || width === 768) await capture(page, 'tab-' + width + '-' + theme + '-' + i)
        if (i === 2) {
          await button(page, 'Новая задача').click()
          await expect(page.locator('input[name=columnId]')).toHaveValue(ids[i])
          await button(page, 'Закрыть').click()
          await expect(button(page, 'Новая задача')).toBeFocused()
          await pill.focus()
        }
      }
      await page.keyboard.press('ArrowRight')
      await expect(pills.first()).toHaveAttribute('aria-pressed', 'true')
      await page.keyboard.press('ArrowLeft')
      await expect(pills.last()).toHaveAttribute('aria-pressed', 'true')
      await page.keyboard.press('Home')
      await expect(pills.first()).toBeFocused()
      await button(page, 'Открыть меню').click()
      await expect(button(page, 'Скрыть меню')).toBeFocused()
      await expect(page.locator('main')).toHaveAttribute('inert', '')
      await page.keyboard.press('Escape')
      await expect(button(page, 'Открыть меню')).toBeFocused()
    }
  })
}

test('Посимвольный ввод срока, ручные разделители, вставка, отмена и ошибки', async ({ page }) => {
  await connect(page, 'member-1')
  await button(page, 'Новая задача').click()
  const date = page.getByLabel('Срок', { exact: true })
  for (const value of ['18122026', '18.12.2026']) {
    await date.fill('')
    await date.pressSequentially(value)
    await expect(date).toHaveValue('18.12.2026')
    await date.press('Backspace')
    await expect(date).toHaveValue('18.12.202')
  }
  await date.fill('')
  await date.fill('29122028')
  await expect(date).toHaveValue('29.12.2028')
  await button(page, 'Календарь').click()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Escape')
  await expect(button(page, 'Календарь')).toBeFocused()
  await expect(date).toHaveValue('29.12.2028')
  await date.fill('31.02.2028')
  await page.getByPlaceholder('Название задачи').fill('Проверить срок')
  await button(page, 'Создать задачу').click()
  await expect(page.getByRole('alert')).toContainText('Проверьте срок')
  await expect(date).toHaveValue('31.02.2028')
  await button(page, 'Календарь').click()
  await button(page, 'Без срока').click()
  await expect(date).toHaveValue('')
})

test('У длинной карточки доступны заголовок, список нескольких исполнителей и возврат на прежнее место', async ({
  page,
}) => {
  const long = 'Разобрать со всей командой ожидаемые переходы между колонками старого и нового проекта. '
    .repeat(2)
    .trim()
  await page.setViewportSize({ width: 320, height: 710 })
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    const lane = data.projects[0].boards[0].columns[0]
    for (let i = 0; i < 32; i++) lane.cards.push({ ...lane.cards[0], id: 'load-' + i, title: long })
    await route.fulfill({ response, json: data })
  })
  await connect(page, 'member-1')
  const target = page.locator('[data-card=load-19]')
  await target.scrollIntoViewIfNeeded()
  const list = page.locator('[data-column=backlog] .card-list')
  const before = await list.evaluate((el) => el.scrollTop)
  await capture(page, 'many-cards')
  await target.click()
  const title = page.getByPlaceholder('Название задачи')
  await expect(title).toHaveValue(long)
  expect(await title.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  await capture(page, 'long-title')
  await button(page, 'Исполнители').click()
  await page.getByRole('menuitemcheckbox', { name: /Тимур/ }).click()
  await expect(button(page, 'Исполнители')).toHaveAccessibleDescription('Тимур Сафин, Саша Власова')
  await button(page, 'Закрыть').click()
  await button(page, 'Закрыть без сохранения').click()
  await expect(target).toBeFocused()
  expect(await list.evaluate((el) => el.scrollTop)).toBe(before)
})
