import { test, expect } from '@playwright/test'
import { button, capture, column, command, connect, option, primary, settleSheet, workspace } from './helpers.ts'

test('Оборванный JSON после HTTP 200 и пустой ответ после записи не порождают дубль', async ({ page }) => {
  await connect(page, 'member-1')
  for (const status of [200, 204]) {
    const title = 'Проверить неполный ответ ' + status
    await button(page, 'Новая задача').click()
    await page.getByPlaceholder('Название задачи').fill(title)
    const ids: string[] = []
    await page.route(
      '**/api/changes',
      async (route) => {
        ids.push(route.request().postDataJSON().requestId)
        if (ids.length === 1) {
          await route.fetch()
          await route.fulfill({ status, contentType: 'application/json', body: status === 200 ? '{' : '' })
        } else await route.continue()
      },
      { times: 2 }
    )
    await button(page, 'Создать задачу').click()
    await expect(page.getByRole('alert')).toContainText('неполный ответ')
    await button(page, 'Создать задачу').click()
    await expect(button(page, title)).toHaveCount(1)
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
    await page.reload()
    await expect(button(page, title)).toHaveCount(1)
  }
})

test('Устаревшая вкладка не записывает данные от имени сменившегося пользователя', async ({ page }) => {
  await connect(page, 'member-1')
  const snapshot = await workspace(page)
  // Замораживаем только чтение в первой вкладке, как до следующего опроса.
  await page.route('**/api/workspace', (route) => route.fulfill({ json: snapshot }))
  await button(page, 'Новая задача').click()
  const title = 'Черновик первого пользователя'
  await page.getByPlaceholder('Название задачи').fill(title)
  const other = await page.context().newPage()
  await connect(other, 'member-2')
  await expect(other.locator('.profile')).toContainText('Пэм')
  const saving = page.waitForResponse('**/api/changes')
  await button(page, 'Создать задачу').click()
  expect((await saving).status()).toBe(401)
  await expect(page.getByRole('dialog', { name: 'Сессия истекла' })).toBeVisible()
  expect(JSON.stringify(await workspace(other))).not.toContain(title)
  await page.unroute('**/api/workspace')
  await page.getByRole('button', { name: /Продолжить как Майкл/ }).click()
  await expect(page.getByPlaceholder('Название задачи')).toHaveValue(title)
  await other.close()
})

test('Подтверждённая позиция после отказа в переносе и доступ наблюдателя', async ({ page }) => {
  await connect(page, 'member-1')
  const before = await workspace(page)
  await page.route(
    '**/api/changes',
    (route) => route.fulfill({ status: 403, json: { error: 'У вас нет прав на изменение проекта.' } }),
    { times: 1 }
  )
  const card = page.locator('[data-card="card-1"]')
  await expect(card).toHaveAccessibleDescription(/Пэм Бисли.*Срок.*Переместить/)
  const from = (await card.boundingBox())!
  const target = (await column(page, 'В работе').locator('.card-list').boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 4, { steps: 10 })
  await expect(page.locator('.drop-zone')).toHaveAttribute('data-column', 'doing')
  await page.mouse.up()
  await expect(page.locator('.toast')).toContainText('нет прав')
  await expect(column(page, 'К выполнению').locator('.task').first()).toHaveAttribute('data-card', 'card-1')
  await expect(card).toBeFocused()
  expect(await workspace(page)).toEqual(before)
  await capture(page, 'refused-move')
  await connect(page, 'member-4')
  await expect(button(page, 'Новая задача')).toHaveCount(0)
  await expect(card).toHaveAccessibleDescription(/Пэм Бисли.*Срок/)
  await expect(card).not.toHaveAccessibleDescription(/Переместить/)
  await card.click()
  await expect(button(page, 'Колонка')).toBeDisabled()
  await expect(button(page, 'Исполнители')).toBeDisabled()
  await expect(page.getByPlaceholder('Название задачи')).toHaveAttribute('readonly', '')
  await expect(button(page, 'Сохранить')).toHaveCount(0)
  await expect(button(page, 'Исполнители')).toHaveCSS('opacity', '1')
  await expect(button(page, 'Исполнители')).toContainText('Пэм Бисли')
  await expect(page.getByRole('button', { name: /Убрать метку/ })).toHaveCount(0)
  await capture(page, 'viewer')
  await button(page, 'Закрыть').click()
  await page.setViewportSize({ width: 320, height: 710 })
  await page.locator('[data-card="card-2"]').click()
  const names = button(page, 'Исполнители').locator('.choice-value')
  await expect(names).toHaveText('Майкл Скотт, Джим Халперт')
  expect(
    await names.evaluate((el) => el.clientWidth >= el.scrollWidth && el.clientHeight >= el.scrollHeight)
  ).toBe(true)
  await capture(page, 'viewer-mobile')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await capture(page, 'viewer-mobile-dark')
})

test('Конфликт версий не стирает текст, сохранённый результат виден после возврата', async ({
  page,
  browser,
}) => {
  await connect(page, 'member-1')
  const other = await browser.newPage()
  await connect(other, 'member-2')
  await page.setViewportSize({ width: 320, height: 560 })
  const card = page.locator('[data-card=card-9]')
  await card.click()
  await settleSheet(page)
  // Достаточно текста, чтобы даже в компактном режиме пришлось прокрутить форму.
  const notes = 'Локальные заметки\nКоманды\nАргументы\nОтветы\nОшибки\nПрава\nПорядок\nПример вызова'
  await page.getByPlaceholder('Описание').fill(notes)
  await button(page, 'Прикрепить файл').scrollIntoViewIfNeeded()
  await expect(page.getByPlaceholder('Название задачи')).not.toBeInViewport()
  const remote = (await workspace(other)).projects[0].boards[0].columns
    .flatMap((c) => c.cards)
    .find((c) => c.id === 'card-9')!
  const { description, assigneeIds, labels, dueDate } = remote
  await command(other, {
    type: 'updateCard',
    cardId: remote.id,
    columnId: 'review',
    version: remote.version,
    fields: { description, assigneeIds, labels, dueDate, title: 'Согласовать контракт MCP' },
    removeFiles: [],
  })
  await expect(page.getByText(/Задачу уже изменили/)).toBeInViewport({ ratio: 1 })
  await expect(page.getByPlaceholder('Описание')).toHaveValue(notes)
  await expect(button(page, 'Сохранить')).toBeDisabled()
  await capture(page, 'conflict')
  await button(page, 'Закрыть').click()
  await capture(page, 'discard')
  await button(page, 'Вернуться к задаче').click()
  await expect(page.getByPlaceholder('Описание')).toHaveValue(notes)
  await button(page, 'Закрыть').click()
  await button(page, 'Закрыть без сохранения').click()
  await expect(card).toHaveText(/Согласовать контракт MCP/)
  await other.close()
})

test('Отзыв участия, подтверждение удаления и снятие недоступного исполнителя', async ({ page, browser }) => {
  await connect(page, 'member-1')
  const other = await browser.newPage()
  await connect(other, 'member-3')
  const projectId = (await command(page, { type: 'createProject', name: 'Доступ к релизу' })).id
  const boardId = (await command(page, { type: 'createBoard', projectId, name: 'Релиз' })).id
  await command(page, { type: 'createColumn', boardId, name: 'План' })
  const inviteId = (await command(page, { type: 'invite', projectId, userId: 'member-3', role: 'editor' })).id
  await command(other, { type: 'respond', inviteId, accept: true })
  await page.reload()
  await page.locator('.workspace-button').click()
  await page.getByRole('button', { name: /Доступ к релизу/ }).click()
  await button(page, 'Фильтры').click()
  await page.getByRole('option', { name: /Джим Халперт/ }).click()
  await expect(page.locator('.search-bar')).toContainText('Джим Халперт')
  await button(page, 'Новая задача').click()
  await page.getByPlaceholder('Название задачи').fill('Сохранить без старого исполнителя')
  await button(page, 'Исполнители').click()
  await page.getByRole('menuitemcheckbox', { name: /Джим/ }).click()
  await expect(button(page, 'Исполнители')).toHaveAccessibleDescription('Джим Халперт')
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await connect(owner, 'member-1')
  await owner.locator('.workspace-button').click()
  await owner.getByRole('button', { name: /Доступ к релизу/ }).click()
  await button(owner, 'Участники проекта').click()
  await button(owner, 'Роль — Джим Халперт').click()
  await option(owner, 'Удалить').click()
  await capture(owner, 'confirm-remove')
  await button(owner, 'Оставить').click()
  await expect(button(owner, 'Роль — Джим Халперт')).toBeVisible()
  await button(owner, 'Роль — Джим Халперт').click()
  await option(owner, 'Удалить').click()
  await button(owner, 'Удалить из проекта').click()
  await expect(page.getByText(/больше не в проекте/)).toBeVisible()
  await expect(button(page, 'Исполнители')).toHaveAccessibleDescription('Не выбраны')
  await button(page, 'Создать задачу').click()
  await expect(page.locator('.search-bar')).toHaveCount(0)
  await expect(button(page, 'Сохранить без старого исполнителя')).toHaveCount(1)
  const result = (await workspace(page)).projects.find((p) => p.id === projectId)!
  expect(result.boards[0].columns[0].cards[0].assigneeIds).toEqual([])
  expect((await workspace(other)).projects.every((p) => p.id !== projectId)).toBe(true)
  await other.close()
  await owner.close()
})

test('При подтверждении устройства отправляется тот же код, который проверили до показа прав', async ({ page }) => {
  await connect(page, 'member-1')
  await page.locator('.profile').click()
  await button(page, 'Подключить устройство').click()
  const input = page.getByLabel('Код устройства')
  await input.fill('w7kd-q3rt')
  let resume!: () => void
  const gate = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/api/device?*', async (route) => {
    await gate
    await route.continue()
  })
  await button(page, 'Проверить код').click()
  await expect(input).toBeDisabled()
  resume()
  await expect(page.locator('input[name=user_code]')).toHaveValue('W7KD-Q3RT')
  await expect(page.locator('.profile-intro b')).toHaveText('Telegram')
  await expect(page.getByText(/Устройство не подключится/)).toBeVisible()
  const post = page.waitForRequest((req) => req.url() === primary + '/api/device' && req.method() === 'POST')
  await button(page, 'Одобрить').click()
  expect((await post).postDataJSON()).toEqual({ user_code: 'W7KD-Q3RT', action: 'approve' })
  await expect(page.getByText('Вход одобрен только в этой сессии.')).toBeVisible()
})
