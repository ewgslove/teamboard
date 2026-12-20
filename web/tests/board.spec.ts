import { test, expect, type Page } from '@playwright/test'
import { Pool } from 'pg'
import {
  action,
  button,
  capture,
  column,
  command,
  connect,
  option,
  primary,
  secondary,
  workspace,
} from './helpers.ts'

async function create(page: Page, name: string) {
  await page.getByRole('textbox', { name: 'Название', exact: true }).fill(name)
  await button(page, 'Создать').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('Защита. Два пользователя, две копии Web, перенос с сохранением полей', async ({ page, browser }) => {
  await page.goto('/')
  await page.locator('.workspace-button').click()
  await button(page, 'Новый проект').click()
  const created = page.waitForResponse('**/api/changes')
  await create(page, 'Проект для защиты')
  // При повторном прогоне в одной базе название уже может встречаться.
  const projectId: string = (await (await created).json()).id
  await button(page, 'Создать доску').click()
  await create(page, 'Канбан')
  await button(page, 'Добавить колонку').click()
  await create(page, 'В работе')
  await button(page, 'Настроить колонку «В работе»').click()
  await action(page, 'Добавить колонку').click()
  await create(page, 'Готово')
  await expect(column(page, 'Готово').locator('.task')).toHaveCount(0)

  const other = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await connect(other, 'member-2', secondary)
  await button(page, 'Участники проекта').click()
  await button(page, 'Пригласить участника').click()
  await button(page, 'Лично').click()
  await button(page, 'Пэм Бисли').click()
  await expect(button(page, 'Пэм Бисли')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Роль').click()
  await page.getByRole('option', { name: /Участник/ }).click()
  await button(page, 'Отправить приглашение').click()
  await expect(page.getByText('Ожидают ответа')).toBeVisible()
  await button(page, 'Закрыть').click()
  await other.locator('.nav-row').filter({ hasText: 'Приглашения' }).click()
  await capture(other, 'invite')
  await button(other, 'Принять приглашение').click()
  await expect(other.locator('h1')).toHaveText('Канбан')
  await expect(page.locator('.head-members .avatar')).toHaveCount(2)

  const title = 'Подготовить отчёт'
  const description = 'Собрать результаты группы и приложить диаграмму.'
  const body = Buffer.from('Сценарий защиты КФУ')
  await button(page, 'Добавить задачу в «В работе»').click()
  await page.getByPlaceholder('Название задачи').fill(title)
  await page.getByPlaceholder('Описание').fill(description)
  await button(page, 'Исполнители').click()
  await page.getByRole('menuitemcheckbox', { name: /Майкл/ }).click()
  await page.getByLabel('Срок', { exact: true }).fill('28.12.2026')
  await page.getByPlaceholder('Добавить метку').fill('Отчётность')
  await page.keyboard.press('Enter')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Данные.txt', mimeType: 'text/plain', buffer: body })
  await capture(page, 'create')
  await button(page, 'Создать задачу').click()
  await expect(button(page, title)).toBeVisible()
  await expect(button(other, title)).toBeVisible()
  const id = await button(page, title).getAttribute('data-card')
  expect(id).toBeTruthy()
  await button(page, title).click()
  await expect(page.getByPlaceholder('Описание')).toHaveValue(description)
  await expect(page.getByLabel('Срок', { exact: true })).toHaveValue('28.12.2026')
  await expect(page.getByRole('dialog').locator('.labels-input').getByText('Отчётность')).toBeVisible()
  const path = await page.getByRole('link', { name: 'Данные.txt' }).getAttribute('href')
  // Повторяем только чтение при сбросе уже открытого HTTP-соединения.
  const download = await other.request.get(secondary + path, { maxRetries: 1 })
  expect(download.ok()).toBe(true)
  expect(await download.body()).toEqual(body)
  await button(page, 'Исполнители').click()
  await page.getByRole('menuitemcheckbox', { name: /Майкл/ }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: /Майкл/ })).not.toBeChecked()
  await capture(page, 'assignees')
  await page.getByRole('menuitemcheckbox', { name: /Пэм/ }).click()
  await button(page, 'Сохранить').click()
  await expect(button(page, title)).toContainText('Пэм')
  const task = button(page, title)
  const target = column(page, 'Готово').locator('.card-list')
  const drag = async () => {
    const source = await task.boundingBox(),
      dest = await target.boundingBox()
    await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2)
    await page.mouse.down()
    await page.mouse.move(dest!.x + dest!.width / 2, dest!.y + dest!.height / 3, { steps: 20 })
    await expect(page.locator('.drop-zone')).toHaveCount(1)
    await expect(page.locator('.insert-line')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.dragged')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.toast')).toHaveCount(0)
  }
  await drag()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(column(page, 'В работе').locator('.task')).toHaveCount(1)
  await expect(page.locator('.toast')).toHaveText('Перенос отменён')
  await expect(task).toBeFocused()
  await capture(page, 'cancel')
  await drag()
  await capture(page, 'drag-empty')
  // Фиксируем первый кадр с перенесённой карточкой в DOM второй сессии.
  const visible = other.waitForFunction(
    (cardId) => {
      const moved = document.querySelector('[aria-label="Готово"] [data-card="' + cardId + '"]')
      return moved?.getBoundingClientRect().height ? Date.now() : 0
    },
    id,
    { polling: 'raf', timeout: 7000 }
  )
  const start = Date.now()
  await page.mouse.up()
  const latency = Number(await (await visible).jsonValue()) - start
  await expect(column(page, 'Готово').locator('.task')).toHaveCount(1)
  await expect(column(other, 'Готово').locator('.task')).toHaveCount(1)
  console.log('Задержка до отображения у второго участника в мс', latency)
  await capture(other, 'sync')
  await page.reload()
  for (const p of [page, other]) {
    await expect(button(p, title)).toHaveCount(1)
    await expect(button(p, title)).toHaveAttribute('data-card', id!)
    await expect(button(p, title)).toContainText('Пэм')
    await expect(column(p, 'Готово').locator('.task')).toHaveCount(1)
  }
  const after = (await workspace(page)).projects
    .find((p) => p.id === projectId)!
    .boards[0].columns.find((c) => c.name === 'Готово')!.cards
  expect(after).toHaveLength(1)
  expect(after[0]).toMatchObject({
    id,
    title,
    description,
    labels: ['Отчётность'],
    assigneeIds: ['member-2'],
    dueDate: '2026-12-28',
  })
  expect(after[0].attachments.map((f) => f.name)).toEqual(['Данные.txt'])
  expect('/api/files/' + after[0].attachments[0].id).toBe(path)
  await task.focus()
  await page.keyboard.press('Enter')
  await button(page, 'Переместить').focus()
  await page.keyboard.press('Enter')
  await expect(option(page, 'Готово')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await button(page, 'Сохранить').press('Enter')
  await expect(column(page, 'В работе').locator('.task')).toHaveAttribute('data-card', id!)
  await expect(task).toBeFocused()
  await other.close()
})

test('Открытая форма переживает отзыв прав и повторный вход', async ({ page, browser }) => {
  await connect(page, 'member-1')
  const other = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await connect(other, 'member-2', secondary)
  await button(other, 'Новая задача').click()
  const title = other.getByPlaceholder('Название задачи')
  await title.fill('Несохранённая заявка')
  await button(page, 'Участники проекта').click()
  await button(other, 'Исполнители').click()
  await expect(other.locator('.popup')).toBeVisible()
  await button(page, 'Роль — Пэм Бисли').click()
  await option(page, 'Наблюдатель').click()
  await expect(other.getByText(/отозван/)).toBeVisible()
  await expect(title).toHaveValue('Несохранённая заявка')
  await expect(other.locator('.popup')).toHaveCount(0)
  await expect(button(other, 'Исполнители')).toBeDisabled()
  await expect(button(other, 'Прикрепить файл')).toBeDisabled()
  await expect(button(other, 'Создать задачу')).toBeDisabled()
  await capture(other, 'access-denied')
  await other.emulateMedia({ colorScheme: 'dark' })
  await expect(other.locator('html')).toHaveAttribute('data-theme', 'dark')
  await capture(other, 'access-denied-dark')
  await other.emulateMedia({ colorScheme: 'light' })
  await button(page, 'Роль — Пэм Бисли').click()
  await option(page, 'Участник').click()
  await expect(button(other, 'Создать задачу')).toBeEnabled()
  const db = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
  try {
    await db.query("UPDATE web_sessions SET expires_at=now()-interval '1 minute' WHERE user_id='member-2'")
  } finally {
    await db.end()
  }
  await expect(other.getByRole('dialog', { name: 'Сессия истекла' })).toBeVisible()
  await capture(other, 'expired')
  await other.getByRole('button', { name: /Продолжить как/ }).click()
  await expect(title).toHaveValue('Несохранённая заявка')
  await button(other, 'Закрыть').click()
  await button(other, 'Закрыть без сохранения').click()
  await other.close()
})

test('Сетевой обрыв после записи не дублирует задачу', async ({ page }) => {
  await connect(page, 'member-1')
  await button(page, 'Новая задача').click()
  await page.getByPlaceholder('Название задачи').fill('Задача с повтором')
  await page.route(
    '**/api/changes',
    async (route) => {
      await route.fetch()
      await route.abort()
    },
    { times: 1 }
  )
  await button(page, 'Создать задачу').click()
  await expect(page.getByRole('alert')).toContainText('связаться')
  await capture(page, 'offline')
  await button(page, 'Создать задачу').click()
  await expect(button(page, 'Задача с повтором')).toHaveCount(1)
  await page.reload()
  await expect(button(page, 'Задача с повтором')).toHaveCount(1)
  await capture(page, 'recovery')
})

test('Внешнее создание и перенос через API. Имитация Telegram и MCP, повтор и запрет', async ({
  page,
  browser,
}) => {
  await connect(page, 'member-1')
  const sender = await browser.newPage()
  await connect(sender, 'member-3', secondary)
  // Чистый проект и обе колонки создаём именно в браузере Web.
  await page.locator('.workspace-button').click()
  await button(page, 'Новый проект').click()
  await create(page, 'Интеграция четырёх модулей')
  await button(page, 'Создать доску').click()
  await create(page, 'Общий стенд')
  await button(page, 'Добавить колонку').click()
  await create(page, 'В работе')
  await button(page, 'Настроить колонку «В работе»').click()
  await action(page, 'Добавить колонку').click()
  await create(page, 'Готово')
  const project = (await workspace(page)).projects.find((p) => p.name === 'Интеграция четырёх модулей')!
  const [doing, done] = project.boards[0].columns
  const inviteId = (
    await command(page, { type: 'invite', projectId: project.id, userId: 'member-3', role: 'editor' })
  ).id
  await command(sender, { type: 'respond', inviteId, accept: true })

  // Заглушки двух внешних клиентов вызывают тот же контракт изменений.
  const requestId = crypto.randomUUID()
  const fields = {
    title: 'Подготовить отчёт',
    description: 'Проверить интеграцию',
    labels: [],
    assigneeIds: ['member-1'],
    dueDate: null,
  }
  const createFromChat = { type: 'createCard' as const, fields, columnId: doing.id }
  const { id } = await command(sender, createFromChat, requestId)
  expect((await command(sender, createFromChat, requestId)).id).toBe(id)
  await expect(column(page, 'В работе').locator('[data-card="' + id + '"]')).toHaveCount(1)
  await capture(page, 'external-create')
  const moveFromMcp = { type: 'moveCard' as const, columnId: done.id, cardId: id, version: 1 }
  await command(page, moveFromMcp)
  await expect(column(page, 'Готово').locator('[data-card="' + id + '"]')).toHaveCount(1)
  await expect(button(page, 'Подготовить отчёт')).toHaveCount(1)
  await expect(column(page, 'В работе').locator('.task')).toHaveCount(0)
  await capture(page, 'external-move')

  // Участник, вызвавший создание, повторно читает доску как клиент Telegram.
  const chatView = (await workspace(sender)).projects.find((p) => p.id === project.id)!.boards[0]
  expect(chatView.columns[0].cards).toEqual([])
  expect(chatView.columns[1].cards).toHaveLength(1)
  expect(chatView.columns[1].cards[0]).toMatchObject({ id, version: 2, ...fields })
  await connect(sender, 'member-5')
  const result = await sender.request.post(primary + '/api/changes', {
    headers: { Origin: primary },
    data: {
      command: { type: 'moveCard', cardId: id, columnId: doing.id, version: 2 },
      requestId: crypto.randomUUID(),
    },
  })
  expect(result.status()).toBe(403)
  const saved = (await workspace(page)).projects.find((p) => p.id === project.id)!.boards[0]
  expect(saved).toEqual(chatView)
  await sender.close()
})
