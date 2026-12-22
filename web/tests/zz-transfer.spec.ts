import { test, expect } from '@playwright/test'
import { button, capture, column, command, connect, workspace } from './helpers.ts'

test('Перенос мышью в режиме списка сохраняет положение задачи после перезагрузки', async ({ page }) => {
  await connect(page, 'member-1')
  const projectId = (await command(page, { type: 'createProject', name: 'Поддержка' })).id
  const boardId = (await command(page, { type: 'createBoard', projectId, name: 'Проверка списка' })).id
  const from = (await command(page, { type: 'createColumn', boardId, name: 'План' })).id
  const to = (await command(page, { type: 'createColumn', boardId, name: 'Обсуждение' })).id
  const fields = {
    title: 'Выбрать тему рассылки',
    description: '',
    assigneeIds: ['member-1'],
    labels: ['API'],
    dueDate: null,
  }
  const moving = (await command(page, { type: 'createCard', columnId: from, fields })).id
  const next = (
    await command(page, {
      type: 'createCard',
      columnId: to,
      fields: { ...fields, title: 'Согласовать план' },
    })
  ).id
  await page.reload()
  await button(page, 'Выбрать проект').click()
  await page.getByRole('button', { name: /Поддержка/ }).click()
  await expect(page.locator('h1')).toHaveText('Проверка списка')
  await button(page, 'Список').click()
  const source = (await button(page, fields.title).boundingBox())!
  const target = (await button(page, 'Согласовать план').boundingBox())!
  await page.mouse.move(source.x + 120, source.y + source.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(target.x + 120, target.y + target.height * 0.25, { steps: 14 })
  await expect(page.locator('.insert-line')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.drop-zone')).toHaveAttribute('data-column', to)
  await page.mouse.up()
  await expect(page.locator('.toast')).toContainText('Обсуждение')
  await expect(button(page, fields.title)).toBeFocused()
  await expect(column(page, 'План').locator('.task')).toHaveCount(0)
  await expect(column(page, 'Обсуждение').locator('.task').first()).toHaveAttribute('data-card', moving)
  await capture(page, 'list-moved')
  await page.reload()
  await expect(button(page, 'Список')).toHaveAttribute('aria-pressed', 'true')
  await expect(column(page, 'Обсуждение').locator('.task')).toHaveCount(2)
  await button(page, 'Доска').click()
  await expect(column(page, 'Обсуждение').locator('.task').first()).toHaveAttribute('data-card', moving)
  const snapshot = await workspace(page)
  const board = snapshot.projects.find((p) => p.id === projectId)!.boards[0]
  expect(board.columns.map((c) => c.cards.map((card) => card.id))).toEqual([[], [moving, next]])
})

test('Многострочное описание, ввод с клавиатуры и поиск без буквы ё', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 710 })
  await connect(page, 'member-1')
  await button(page, 'Новая задача').click()
  const title = 'Проверить отчёт по разработке'
  const text =
    'Сверить список проверок и приложить диаграмму к отчёту.\nОбсудить полученный результат с руководителем проекта.\nЗаписать замечания.'
  await page.getByPlaceholder('Название задачи').fill(title)
  const description = page.getByPlaceholder('Описание')
  await description.fill(text)
  await expect.poll(() => description.evaluate((el) => el.clientHeight >= el.scrollHeight - 1)).toBe(true)
  await capture(page, 'long-description')
  await description.press('Control+Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button(page, title)).toBeFocused()
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Поиск задач').fill('ПРОВЕРИТЬ ОТЧЕТ')
  await expect(page.getByRole('option').filter({ hasText: title })).toHaveCount(1)
  await button(page, 'Показать на доске').click()
  await expect(button(page, title)).toBeVisible()
  await page.reload()
  await button(page, title).click()
  await expect(description).toHaveValue(text)
  await description.fill(text.repeat(20))
  await expect.poll(() => description.evaluate((el) => el.clientHeight < el.scrollHeight)).toBe(true)
  await expect(button(page, 'Сохранить')).toBeInViewport({ ratio: 1 })
  await button(page, 'Закрыть').click()
  await button(page, 'Закрыть без сохранения').click()
  await expect(button(page, title)).toBeFocused()
})
