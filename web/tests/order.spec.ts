import { test, expect, type Page } from '@playwright/test'
import { button, capture, column, command, connect, workspace } from './helpers.ts'

async function prepareQueue(page: Page) {
  await page.setViewportSize({ width: 1280, height: 650 })
  await connect(page, 'member-1')
  const name = 'Очередь команды ' + crypto.randomUUID().slice(0, 6)
  const projectId = (await command(page, { type: 'createProject', name })).id
  const boardId = (await command(page, { type: 'createBoard', projectId, name: 'Порядок карточек' })).id
  const source = (await command(page, { type: 'createColumn', boardId, name: 'Новая' })).id
  const dest = (await command(page, { type: 'createColumn', boardId, name: 'В очереди' })).id
  const add = async (columnId: string, title: string) =>
    (
      await command(page, {
        type: 'createCard',
        columnId,
        fields: { title, description: '', assigneeIds: [], labels: [], dueDate: null },
      })
    ).id
  const title = 'Уточнить дедлайн'
  const id = await add(source, title)
  const ids = []
  for (let i = 1; i <= 16; i++) ids.push(await add(dest, 'Задача ' + i))
  await page.reload()
  await page.locator('.workspace-button').click()
  await page.getByRole('dialog').getByRole('button').filter({ hasText: name }).click()
  await expect(button(page, title)).toBeVisible()
  const list = column(page, 'В очереди').locator('.card-list')
  const order = () =>
    list.locator('[data-card]').evaluateAll((rows) => rows.map((el) => el.getAttribute('data-card')))
  return { projectId, title, id, ids, dest, list, order }
}

test('Перенос в длинную колонку с прокруткой и сохранением порядка', async ({ page }) => {
  const { projectId, title, id, ids, dest, list, order } = await prepareQueue(page)
  const from = (await button(page, title).boundingBox())!
  const to = (await list.boundingBox())!
  const x = to.x + to.width / 2
  await page.mouse.move(from.x + 50, from.y + 30)
  await page.mouse.down()
  await page.mouse.move(x, Math.min(640, to.y + to.height - 15), { steps: 2 })
  await expect(page.locator('.drop-zone')).toHaveAttribute('data-column', dest)
  await expect.poll(() => list.evaluate((e) => e.scrollTop)).toBeGreaterThan(350)
  const y = to.y + to.height / 2
  await page.mouse.move(x, y, { steps: 5 })
  const marker = list.locator('.insert-line')
  // Отрисовка предыдущего движения после автопрокрутки может занять ещё один кадр.
  // Сначала проверяем позицию линии относительно текущего указателя.
  await expect
    .poll(() =>
      list.evaluate((area, pointerY) => {
        const next = [...area.querySelectorAll('[data-card]')].find((row) => {
          const rect = row.getBoundingClientRect()
          return pointerY < rect.top + rect.height / 2
        })
        return !!next && next.previousElementSibling?.classList.contains('insert-line')
      }, y)
    )
    .toBe(true)
  await expect(marker).toBeInViewport({ ratio: 1 })
  await capture(page, 'drag-order')
  const before = await marker.evaluate((m) => m.nextElementSibling?.getAttribute('data-card'))
  expect(before).toBeTruthy()
  const index = ids.indexOf(before!)
  expect(index).toBeGreaterThan(2)
  await page.mouse.up()
  await expect(list.locator('[data-card]')).toHaveCount(17)
  ids.splice(index, 0, id)
  expect(await order()).toEqual(ids)
  await page.reload()
  await expect(list.locator('[data-card]')).toHaveCount(17)
  expect(await order()).toEqual(ids)
  expect(
    (await workspace(page)).projects.find((p) => p.id === projectId)?.boards[0].columns[0].cards
  ).toEqual([])

  // Скрытая часть прокрученного списка не должна принимать задачу над заголовком доски.
  await list.evaluate((el) => {
    el.scrollTop = 500
  })
  const first = list.locator('[data-card]').nth(6)
  await first.scrollIntoViewIfNeeded()
  const box = (await first.boundingBox())!
  await page.mouse.move(box.x + 33, box.y + 30)
  await page.mouse.down()
  await page.mouse.move(x, 32, { steps: 10 })
  await expect(page.locator('.dragged')).toBeVisible()
  await expect(page.locator('.drop-zone')).toHaveCount(0)
  await page.mouse.up()
  await expect(page.locator('.toast')).toHaveText('Перенос отменён')
  expect(await order()).toEqual(ids)
})

test('Неподвижный указатель у края переносит задачу в конец и обратно в начало очереди', async ({ page }) => {
  const { title, id, ids, list, order } = await prepareQueue(page)
  const task = button(page, title)
  const marker = list.locator('.insert-line')
  for (const end of [true, false]) {
    await task.scrollIntoViewIfNeeded()
    const from = (await task.boundingBox())!
    const area = (await list.boundingBox())!
    await page.mouse.move(from.x + 50, from.y + 25)
    await page.mouse.down()
    // После этого движения мышь остаётся на месте до самого отпускания.
    const y = end ? area.y + area.height - 12 : area.y + 12
    await page.mouse.move(area.x + area.width / 2, y, { steps: 4 })
    const remaining = () =>
      list.evaluate((el, bottom) => {
        return bottom ? el.scrollHeight - el.clientHeight - el.scrollTop : el.scrollTop
      }, end)
    await expect.poll(remaining).toBeLessThan(1)
    await expect(marker).toBeInViewport({ ratio: 1 })
    const next = () => marker.evaluate((m) => m.nextElementSibling?.getAttribute('data-card'))
    await expect.poll(next).toBe(end ? undefined : ids[0])
    await capture(page, end ? 'drag-queue-end' : 'drag-queue-start')
    await page.mouse.up()
    const expected = end ? [...ids, id] : [id, ...ids]
    await expect.poll(order).toEqual(expected)
    await expect(task).toBeFocused()
    await page.reload()
    await expect.poll(order).toEqual(expected)
  }
})
