import { test, expect } from '@playwright/test'
import { button, capture, column, command, connect, option, workspace } from './helpers.ts'

for (const width of [1440, 320]) {
  test('Созданную задачу можно найти, даже если её скрыл фильтр · ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 900 })
    await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' })
    await connect(page, 'member-1')
    await button(page, 'Фильтры').click()
    await option(page, 'Мои задачи').click()
    const before = await page.locator('[data-card]').count()
    const title = 'Уточнить владельца задачи ' + width
    await button(page, 'Новая задача').click()
    await page.getByPlaceholder('Название задачи').fill(title)
    await button(page, 'Создать задачу').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('[data-card]')).toHaveCount(before)
    await expect(button(page, title)).toHaveCount(0)
    const columns = (await workspace(page)).projects[0].boards[0].columns
    const saved = columns.flatMap((c) => c.cards).filter((c) => c.title === title)
    expect(saved).toHaveLength(1)
    await capture(page, 'filtered-' + width)
    const reveal = button(page, 'Показать задачу')
    await expect(reveal).toBeFocused()
    await expect(reveal).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.toast')).toContainText('фильтр')
    await reveal.press('Enter')
    const card = button(page, title)
    await expect(card).toBeFocused()
    await expect(card).toBeInViewport()
    await expect(card).toHaveAttribute('data-card', saved[0].id)
    await expect(page.locator('.search-bar')).toHaveCount(0)
    await expect(page.locator('.toast')).toHaveCount(0)
    await button(page, 'Поиск по доске').click()
    const query = page.getByPlaceholder('Поиск задач')
    await query.fill(title)
    await button(page, 'Показать на доске').click()
    await card.click()
    await page.getByPlaceholder('Описание').fill('Документ для команды')
    await button(page, 'Сохранить').click()
    await expect(card).toBeFocused()
    await expect(button(page, 'Изменить запрос')).toHaveText(title)
    await expect(button(page, 'Сбросить')).toBeVisible()
    await expect(reveal).toHaveCount(0)
  })
}

test('Поиск и фильтр участника помещаются вместе на 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await connect(page, 'member-1')
  await button(page, 'Фильтры').click()
  await page.getByRole('option', { name: /Алина Каримова/ }).click()
  await button(page, 'Поиск по доске').click()
  const query = page.getByPlaceholder('Поиск задач')
  await query.fill('фильтры')
  const space = await query.evaluate((field) => {
    const css = getComputedStyle(field)
    return field.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
  })
  expect(space).toBeGreaterThanOrEqual(140)
  await button(page, 'Показать на доске').click()
  await button(page, 'Новая задача').click()
  const title = 'Сверить состав участников'
  await page.getByPlaceholder('Название задачи').fill(title)
  await button(page, 'Создать задачу').click()
  const reveal = button(page, 'Показать задачу')
  await expect(reveal).toBeFocused()
  await expect(button(page, 'Изменить запрос')).toHaveText('фильтры')
  await expect(page.locator('.search-bar')).toContainText('Алина Каримова')
  await capture(page, 'search-filter')
  await expect(reveal).toBeInViewport({ ratio: 1 })
  await reveal.press('Enter')
  await expect(button(page, title)).toBeFocused()
})

test('Смена фильтра во время переноса не маскирует отказ сервера', async ({ page }) => {
  await connect(page, 'member-1')
  // Соседние проверки уже могли передвинуть исходные демо-карточки.
  const { id } = await command(page, {
    type: 'createCard',
    columnId: 'backlog',
    fields: {
      title: 'Проверить отказ при смене фильтра',
      description: '',
      labels: [],
      assigneeIds: ['member-2'],
      dueDate: null,
    },
  })
  await page.reload()
  const before = await workspace(page)
  let release!: () => void
  const pause = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/api/changes',
    async (route) => {
      await pause
      await route.fulfill({ status: 403, json: { error: 'У вас нет прав на изменение проекта.' } })
    },
    { times: 1 }
  )
  const selector = '[data-card="' + id + '"]'
  const card = column(page, 'К выполнению').locator(selector)
  await card.scrollIntoViewIfNeeded()
  await expect(card).toBeInViewport({ ratio: 1 })
  const from = (await card.boundingBox())!
  const target = (await column(page, 'В работе').locator('.card-list').boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 4, { steps: 10 })
  await expect(page.locator('.drop-zone')).toHaveAttribute('data-column', 'doing')
  const started = page.waitForRequest('**/api/changes', { timeout: 5000 })
  await page.mouse.up()
  await started
  try {
    // Ждём окончания блокировки кликов после завершения жеста drag-and-drop.
    await page.waitForTimeout(80)
    await button(page, 'Мои задачи').click()
    await expect(card).toHaveCount(0)
  } finally {
    release()
  }
  await expect(page.locator('.toast')).toBeVisible()
  await capture(page, 'filtered-denied')
  await expect(page.locator('.toast')).toContainText('нет прав')
  await expect(button(page, 'Показать задачу')).toHaveCount(0)
  await button(page, 'Сбросить').click()
  await expect(card).toBeVisible()
  expect(await workspace(page)).toEqual(before)
})
