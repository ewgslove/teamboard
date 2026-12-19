import { expect, test, type Page } from '@playwright/test'
import { button, column, command, connect, option, workspace } from './helpers.ts'

async function prepare(page: Page) {
  await connect(page, 'member-1')
  const name = 'Порядок под фильтром ' + crypto.randomUUID().slice(0, 6)
  const projectId = (await command(page, { type: 'createProject', name })).id
  const boardId = (await command(page, { type: 'createBoard', projectId, name: 'План недели' })).id
  const source = (await command(page, { type: 'createColumn', boardId, name: 'Планы' })).id
  const target = (await command(page, { type: 'createColumn', boardId, name: 'Архив' })).id
  const add = async (columnId: string, title: string, mine = false) => {
    const assigneeIds = mine ? ['member-1'] : []
    return (
      await command(page, {
        type: 'createCard',
        columnId,
        fields: { title, assigneeIds, labels: [], description: '', dueDate: null },
      })
    ).id
  }
  const start = await add(source, 'Подготовить отчёт')
  const first = await add(source, 'Встреча в среду', true)
  const gap = await add(source, 'Обновить план')
  const second = await add(source, 'Встреча в пятницу')
  const anchor = await add(target, 'Согласовать бюджет', true)
  await page.reload()
  await button(page, 'Выбрать проект').click()
  await page.getByRole('dialog').getByRole('button').filter({ hasText: name }).click()
  await expect(column(page, 'Планы').locator('[data-card]')).toHaveCount(4)
  const columns = async () =>
    (await workspace(page)).projects.find((p) => p.id === projectId)!.boards[0].columns
  const order = async () => (await columns()).map((c) => c.cards.map((card) => card.id))
  return { start, first, gap, second, anchor, columns, order }
}

// Без цели возвращаем указатель в исходную точку. С целью вставляем карточку перед ней.
async function drag(page: Page, id: string, before?: string) {
  const box = (card: string) => page.locator('[data-card="' + card + '"]').boundingBox()
  const from = (await box(id))!
  const to = before ? (await box(before))! : from
  const x = from.x + from.width / 2
  const y = from.y + from.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 18, y, { steps: 5 })
  await page.mouse.move(to.x + to.width / 2, to.y + to.height * (before ? 0.25 : 0.5), { steps: 12 })
  await expect(page.locator('.insert-line')).toBeVisible()
  if (before) await expect(page.locator('.insert-line + [data-card]')).toHaveAttribute('data-card', before)
  await page.mouse.up()
  await expect(page.locator('.dragged')).toHaveCount(0)
}

for (const search of [false, true]) {
  const mode = search ? 'Поиск в списке' : 'Фильтр на доске'
  test(mode + '. Возврат на место сохраняет скрытых соседей, перенос меняет порядок', async ({ page }) => {
    const { start, first, gap, second, anchor, columns, order } = await prepare(page)
    if (search) {
      await button(page, 'Список').click()
      await button(page, 'Поиск по доске').click()
      await page.getByPlaceholder('Поиск задач').fill('Встреча')
      await button(page, 'Показать на доске').click()
    } else {
      await button(page, 'Фильтры').click()
      await option(page, 'Мои задачи').click()
    }
    await expect(column(page, 'Планы').locator('[data-card]')).toHaveCount(search ? 2 : 1)
    const original = await columns()
    let writes = 0
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/api/changes')) writes++
    })
    await drag(page, first)
    expect(await columns()).toEqual(original)
    expect(writes).toBe(0)
    await expect(page.locator('.toast')).toHaveCount(0)

    if (search) await drag(page, second, first)
    else await drag(page, first, anchor)
    await expect(page.locator('.toast')).toContainText('Задача перемещена')
    expect(writes).toBe(1)
    const expected = search
      ? [[start, second, first, gap], [anchor]]
      : [[start, gap, second], [first, anchor]]
    expect(await order()).toEqual(expected)
  })
}
