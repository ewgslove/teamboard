import { test, expect, type Page } from '@playwright/test'
import { button, capture, command, connect, fixture, workspace } from './helpers.ts'

test.use({ hasTouch: true })

const search = (page: Page) => page.getByRole('combobox', { name: 'Поиск задач' })
const results = (page: Page) => page.getByRole('listbox', { name: 'Найденные задачи' })
const chosen = (page: Page) => results(page).getByRole('option', { selected: true })

async function staysInside(page: Page) {
  const box = page.locator('.board-search')
  await expect(box).toBeInViewport({ ratio: 1 })
  const overflow = await box
    .locator('.search-field, .search-panel, .search-top, .search-context, .search-results, .search-hit')
    .evaluateAll((nodes) =>
      nodes.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className)
    )
  expect(overflow).toEqual([])
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [320, 710],
  ]) {
    const size = width + '-' + colorScheme
    test('Поиск без сдвига доски, совпадения и возврат из карточки · ' + size, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await connect(page, 'member-1')
      const find = button(page, 'Поиск по доске')
      const first = page.locator('[data-card]').first()
      const field = search(page)
      const list = results(page)
      const items = list.getByRole('option')
      await page.evaluate(() => document.fonts.ready)
      const before = await first.boundingBox()
      if (width < 700) await find.tap()
      else await find.click()
      await expect(field).toBeFocused()
      await expect(field).toHaveAttribute('aria-controls', (await list.getAttribute('id'))!)
      await expect(items).toHaveCount(13)
      await staysInside(page)
      await capture(page, 'find-start-' + size)
      const pos = (await field.boundingBox())!
      await field.fill('  САША  вход')
      await expect(items).toHaveCount(1)
      await expect(chosen(page)).toContainText('Оформить экран входа')
      await expect(chosen(page).locator('mark')).toHaveText(['вход', 'Саша'])
      await field.fill('json')
      const match = list.locator('mark')
      await expect(match).toHaveText('json')
      await expect(match).toBeInViewport({ ratio: 1 })
      await capture(page, 'find-file-' + size)
      await field.fill('Саша Власова')
      await expect(items).toHaveCount(4)
      await expect(chosen(page)).toHaveAccessibleName(
        'Собрать сценарии для Telegram-бота, К выполнению, Саша Власова'
      )
      await field.press('Home')
      expect(await field.evaluate((node: HTMLInputElement) => node.selectionStart)).toBe(0)
      await field.press('End')
      expect(await field.evaluate((node: HTMLInputElement) => node.selectionStart)).toBe(
        'Саша Власова'.length
      )
      await expect(chosen(page)).toContainText('Собрать сценарии')
      await expect(page.locator('.board-search .match-count')).toHaveText('4 задачи')
      await expect(page.locator('[data-card]')).toHaveCount(13)
      expect(await first.boundingBox()).toEqual(before)
      expect((await field.boundingBox())!.y).toBe(pos.y)
      await staysInside(page)
      await capture(page, 'find-person-' + size)
      await field.fill('#Дизайн @Саша')
      await expect(items).toHaveCount(2)
      await field.press('ArrowDown')
      await expect(chosen(page)).toContainText('Согласовать тексты ошибок')
      await expect(field).toHaveAttribute('aria-activedescendant', (await chosen(page).getAttribute('id'))!)
      await expect(field).toBeFocused()
      await capture(page, 'find-keys-' + size)
      if (width === 390) await chosen(page).tap()
      else if (width === 1440) await chosen(page).click()
      else await field.press('Enter')
      await expect(page.getByPlaceholder('Название задачи')).toHaveValue('Согласовать тексты ошибок')
      await button(page, 'Закрыть').click()
      await expect(field).toBeFocused()
      await expect(field).toHaveValue('#Дизайн @Саша')
      await expect(chosen(page)).toContainText('Согласовать тексты ошибок')
      await field.press('ArrowUp')
      await expect(chosen(page)).toContainText('Оформить экран входа')
      await field.press('Tab')
      const clear = button(page, 'Очистить поиск')
      await expect(clear).toBeFocused()
      await clear.press('Enter')
      await expect(field).toBeFocused()
      await expect(field).toHaveValue('')
      await expect(items).toHaveCount(13)
      await field.fill('другой запрос без совпадений')
      await expect(items).toHaveCount(0)
      await expect(page.locator('.search-none')).toContainText('Задачи не найдены')
      await expect(page.locator('.board-search .match-count')).toHaveCount(0)
      await capture(page, 'find-empty-' + size)
      await field.press('Escape')
      await expect(find).toBeFocused()
      expect(await first.boundingBox()).toEqual(before)
      await expect(page.locator('.board-search')).toHaveCount(0)
    })

    test('Поиск с фильтром, отмена и применение на доске · ' + size, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await connect(page, 'member-1')
      const field = search(page)
      const apply = button(page, 'Показать на доске')
      const filter = button(page, 'Фильтры')
      const find = button(page, 'Поиск по доске')
      await filter.tap()
      await page.getByRole('option', { name: /Алина Каримова/ }).tap()
      await find.tap()
      await field.fill('Оформить')
      await expect(page.locator('.search-none h2')).toHaveText('Фильтр скрывает 1 задачу')
      await capture(page, 'find-excluded-' + size)
      await button(page, 'Показать без фильтра').tap()
      await expect(field).toBeFocused()
      await expect(chosen(page)).toContainText('Оформить экран входа')
      await button(page, 'Отмена').tap()
      await expect(find).toBeFocused()
      await expect(filter).toHaveAccessibleDescription('Алина Каримова')
      await find.tap()
      await field.fill('фильтры')
      await staysInside(page)
      await capture(page, 'find-filter-' + size)
      await apply.tap()
      const heading = button(page, 'Изменить запрос')
      await expect(heading).toBeFocused()
      const bar = page.locator('.search-bar')
      await expect(bar.locator('.match-count')).toHaveText('1 задача')
      await expect(bar.locator('.filter-token')).toContainText('Алина Каримова')
      await expect(bar.locator('.filter-token span').first()).toBeInViewport({ ratio: 1 })
      for (const token of ['.filter-token', '.query-token']) {
        const rect = (await bar.locator(token).boundingBox())!
        const close = (await bar.locator(token + ' .tool').boundingBox())!
        const caption =
          token === '.filter-token' ? '.filter-token > span:first-child' : '.applied-search > span:last-child'
        expect(
          await bar
            .locator(caption)
            .evaluate((el) => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1)
        ).toBe(true)
        expect(close.x + close.width).toBeLessThanOrEqual(rect.x + rect.width + 0.5)
      }
      await capture(page, 'find-both-' + size)
      await heading.tap()
      await expect(field).toHaveValue('фильтры')
      await field.fill('ядро')
      await page.mouse.click(width - 5, height - 6)
      await expect(heading).toBeFocused()
      await expect(heading).toHaveText('фильтры')
      await button(page, 'Удалить запрос').tap()
      await expect(filter).toHaveAccessibleDescription('Алина Каримова')
      await find.tap()
      await field.fill('дизайн')
      await apply.tap()
      await button(page, 'Снять фильтр').tap()
      await expect(page.locator('[data-card]')).toHaveCount(3)
      await expect(bar.locator('.match-count')).toHaveText('3 задачи')
      await expect(heading).toHaveText('дизайн')
      if (width <= 390) await expect(button(page, 'Перейти к колонке')).toHaveText('1 из 3')
      await capture(page, 'find-applied-' + size)
      await button(page, 'Сбросить').tap()
      await expect(find).toBeFocused()
      await expect(page.locator('[data-card]')).toHaveCount(13)
    })
  }
}

test.describe('Управление мышью и клавиатурой', () => {
  test.use({ hasTouch: false })
  test('Поворот, колесо и End сохраняют видимое выделение перед Enter', async ({ page }) => {
    await connect(page, 'member-1')
    const original = page.locator('[data-card="card-1"]')
    await original.focus()
    await original.press('Control+k')
    const field = search(page)
    const list = results(page)
    const rows = list.getByRole('option')
    await expect(field).toBeFocused()
    await rows.nth(1).hover()
    await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true')
    await field.press('End')
    await expect(rows.last()).toBeInViewport({ ratio: 1 })
    // Неподвижная мышь не выбирает другую строку при программной прокрутке.
    await page.waitForTimeout(240)
    await expect(rows.last()).toHaveAttribute('aria-selected', 'true')
    await field.press('ArrowDown')
    await expect(rows.first()).toBeInViewport({ ratio: 1 })
    await rows.nth(3).hover()
    await page.mouse.wheel(0, 600)
    await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(300)
    await expect(chosen(page)).toBeInViewport({ ratio: 0.98 })
    const name = (await chosen(page).locator('b').textContent())!
    await field.press('Enter')
    await expect(page.getByPlaceholder('Название задачи')).toHaveValue(name)
    await page.keyboard.press('Escape')
    await expect(field).toBeFocused()
    await expect(chosen(page).locator('b')).toHaveText(name)
    await page.mouse.move(1, 1)
    await page.setViewportSize({ width: 390, height: 844 })
    await field.press('Home')
    for (let i = 0; i < 8; i++) await field.press('ArrowDown')
    await expect(chosen(page)).toContainText('Связать MCP с доской')
    await page.setViewportSize({ width: 844, height: 390 })
    await expect(chosen(page)).toBeInViewport({ ratio: 1 })
    await capture(page, 'find-landscape')
    await field.press('Enter')
    await expect(page.getByPlaceholder('Название задачи')).toHaveValue('Связать MCP с доской')
    await page.keyboard.press('Escape')
    await expect(field).toBeFocused()
    await page.setViewportSize({ width: 1440, height: 900 })
    await field.fill('mcp')
    await field.press('Tab')
    await page.keyboard.press('Control+k')
    await expect(field).toBeFocused()
    expect(await field.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!)).toBe(3)
    await field.press('Escape')
    await expect(original).toBeFocused()
  })
})

test('Поиск и сохранение правки. Возврат на карточку, включая другой столбец', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await connect(page, 'member-1')
  const id = 'card-6'
  const card = page.locator('[data-card="card-6"]')
  const before = (await workspace(page)).projects[0].boards[0].columns
    .flatMap((c) => c.cards)
    .find((c) => c.id === id)!
  await button(page, 'Поиск по доске').tap()
  await search(page).fill('github')
  await chosen(page).tap()
  const description = page.getByPlaceholder('Описание')
  await description.fill('Локальный черновик')
  await button(page, 'Закрыть').tap()
  await button(page, 'Закрыть без сохранения').tap()
  await expect(search(page)).toHaveValue('github')
  await chosen(page).tap()
  await expect(description).toHaveValue(before.description)
  // Записываем через настоящий Web и возвращаем демоданные для следующих сценариев.
  const readCard = async () =>
    (await workspace(page)).projects[0].boards[0].columns
      .flatMap((column) => column.cards)
      .find((task) => task.id === id)!
  try {
    await description.fill('Проверить авторизацию с командой')
    await button(page, 'Сохранить').tap()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(card).toBeFocused()
    await expect(card).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.lane[data-current]')).toHaveAttribute('data-column', 'doing')
    expect((await readCard()).description).toBe('Проверить авторизацию с командой')
    await page.reload()
    await button(page, 'Поиск по доске').tap()
    await search(page).fill('авторизацию с командой')
    await expect(chosen(page)).toHaveAttribute('data-id', id)
  } finally {
    const current = await readCard()
    if (current.description !== before.description) {
      const { title, description, labels, dueDate, assigneeIds } = before
      await command(page, {
        type: 'updateCard',
        cardId: id,
        columnId: 'doing',
        version: current.version,
        fields: { title, description, labels, dueDate, assigneeIds },
        removeFiles: [],
      })
    }
  }
})

test('Длинный запрос и подписи. Совпадение в конце описания видно на узком экране', async ({ page }) => {
  const long = 'Очень длинное название задачи для проверки совпадений по концу текста '.repeat(2)
  await fixture(page, (data) => {
    const board = data.projects[0].boards[0]
    board.name = 'Проект подготовки группы к защите в конце учебного семестра'
    board.columns[0].name = 'Обсудить на встрече перед первой демонстрацией'
    const card = board.columns[0].cards[0]
    card.labels = ['Проверить все изменения']
    data.projects[0].members.find((member) => card.assigneeIds.includes(member.id))!.name =
      'Александра Ростиславова'
    card.title = long + 'Срез'
    card.description = 'Длинный фрагмент '.repeat(20) + 'Заключение'
  })
  await page.setViewportSize({ width: 320, height: 710 })
  await connect(page, 'member-1')
  await button(page, 'Поиск по доске').tap()
  await staysInside(page)
  const field = search(page)
  for (const query of ['@Ростиславова', '#изменения']) {
    await field.fill(query)
    await expect(chosen(page).locator('mark')).toBeInViewport({ ratio: 1 })
    await staysInside(page)
  }
  await field.fill('Заключение')
  await expect(chosen(page).locator('mark')).toBeInViewport({ ratio: 1 })
  await capture(page, 'find-long')
  await field.fill('Срез')
  await expect(chosen(page).locator('mark')).toBeInViewport({ ratio: 1 })
  await button(page, 'Показать на доске').tap()
  await button(page, 'Изменить запрос').tap()
  await field.fill('Обсудить'.repeat(22))
  await staysInside(page)
  await button(page, 'Отмена').tap()
  await expect(button(page, 'Изменить запрос')).toHaveText('Срез')
})
