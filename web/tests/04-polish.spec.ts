import { mkdir } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import type { Card, Workspace } from '../shared/model.ts'
import { button, capture, column, command, connect, fixture, workspace } from './helpers.ts'

// Дожидаемся ответа, если опрос данных совпал с завершением теста.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' })
})

async function plainBoards(page: Page) {
  await page.addInitScript(() => {
    for (const id of ['board-1', 'board-2', 'board-3'])
      localStorage.setItem('teamboard.scene.member-1.' + id, 'plain')
  })
}

function referenceTasks(data: Workspace) {
  const project = data.projects[0]
  const columns = project.boards[0].columns
  const people = ['Евгений', 'Тимур', 'Денис', 'Мария']
  people.forEach((name, i) => project.members.push({ id: 'guest-' + i, name, role: 'editor' }))
  const card = (i: number, title: string, labels: string[], days: number, ...members: number[]): Card => ({
    id: 'photo-' + i,
    version: 1,
    title,
    labels,
    description: '',
    attachments: [],
    dueDate: new Date(Date.now() + days * 86_400_000).toLocaleDateString('sv-SE', {
      timeZone: 'Europe/Moscow',
    }),
    assigneeIds: members.map((index) => 'guest-' + index),
  })
  columns[1].name = 'Разработка'
  columns[3].name = 'В работе'
  columns[3].cards = [
    card(1, 'Вход через Яндекс ID и GitHub', ['Веб', 'Срочно'], -1, 0, 1),
    card(2, 'Команда /move в Telegram-боте', ['Бот'], 0, 2),
    card(3, 'MCP: инструмент create_task', ['MCP'], 2, 3),
  ]
}

for (const colorScheme of ['light', 'dark'] as const) {
  test('Размеры колонки и трёх задач с образца · ' + colorScheme, async ({ page }) => {
    await page.setViewportSize({ width: 1408, height: 900 })
    await page.emulateMedia({ colorScheme })
    await plainBoards(page)
    await fixture(page, referenceTasks)
    await connect(page, 'member-1')
    const panel = column(page, 'В работе').locator('.lane-panel')
    await expect(panel).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const box = (await panel.boundingBox())!
    expect([box.width, box.height]).toEqual([260, 496])
    const cards = panel.locator('[data-card]')
    const relative = await cards.evaluateAll((elements) =>
      elements.map((card) => {
        const area = card.closest('.lane-panel')!.getBoundingClientRect()
        const r = card.getBoundingClientRect()
        return [r.left - area.left, r.top - area.top, r.width, r.height]
      })
    )
    expect(relative).toEqual([
      [8, 60, 244, 128],
      [8, 196, 244, 128],
      [8, 332, 244, 108],
    ])
    await expect(panel.locator('.lane-add')).toHaveCSS('height', '44px')
    await expect(panel).toHaveCSS('border-radius', '26px')
    await expect(cards.first()).toHaveCSS('border-radius', '20px')
    if (colorScheme === 'light') {
      await expect(panel).toHaveCSS('background-color', 'rgb(234, 237, 244)')
      await expect(cards.first()).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    }
    const dir = process.env.EVIDENCE_DIR
    if (dir) {
      await mkdir(dir, { recursive: true })
      await page.screenshot({
        path: dir + '/column-260-' + colorScheme + '.png',
        clip: { x: box.x - 8, y: box.y - 7, width: 285, height: 525 },
        animations: 'disabled',
      })
    }
  })

  test('Свёрнутая панель с однотонными досками, мышь и Tab · ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.setViewportSize({ width: 1024, height: 768 })
    await plainBoards(page)
    await connect(page, 'member-1')
    const selected = button(page, 'Первая версия')
    const ideas = button(page, 'Идеи')
    await expect(selected).toHaveAttribute('aria-current', 'page')
    await expect(selected).not.toHaveCSS('box-shadow', 'none')
    const hint = page.locator('.rail-hint')
    await ideas.hover()
    await expect(hint).toHaveText('Идеи')
    await expect(hint).toBeInViewport({ ratio: 1 })
    await expect(hint).toHaveCSS('opacity', '1')
    await capture(page, 'rail-hint-' + colorScheme)
    await page.keyboard.press('Escape')
    await expect(hint).toHaveCount(0)
    await selected.focus()
    await page.keyboard.press('Tab')
    await expect(ideas).toBeFocused()
    await expect(hint).toHaveText('Идеи')
    await page.keyboard.press('Enter')
    await expect(ideas).toHaveAttribute('aria-current', 'page')
    await expect(ideas).not.toHaveCSS('box-shadow', 'none')
    await expect(hint).toHaveCount(0)
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(ideas).toHaveText('Идеи')
    await expect(ideas).toBeInViewport({ ratio: 1 })
  })
}

test('Контур доски и порядок Tab в свёрнутой навигации', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await connect(page, 'member-1')
  const board = page.getByRole('main')
  await expect(board).toHaveCSS('border-radius', '24px')
  expect(await board.boundingBox()).toEqual({ x: 280, y: 10, width: 1150, height: 880 })
  await expect(button(page, 'Выбрать проект')).toHaveCSS('border-radius', '20px')
  await expect(button(page, 'Первая версия')).toHaveCSS('border-radius', '15px')
  await button(page, 'Скрыть меню').press('Enter')
  await expect(board).toHaveCSS('width', '1358px')
  await button(page, 'Участники').focus()
  for (const label of [
    'Первая версия',
    'Идеи',
    'Защита проекта',
    'Новая доска',
    'Тёмная тема',
    'Аккаунт · Тимур Сафин',
  ]) {
    await page.keyboard.press('Tab')
    await expect(button(page, label)).toBeFocused()
    await expect(button(page, label)).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.rail-hint')).toHaveText(label)
  }
  await page.keyboard.press('Shift+Tab')
  await expect(button(page, 'Тёмная тема')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.rail-hint')).toHaveCount(0)
})

test('При сворачивании на ноутбуке открывается пятая колонка', async ({ page }) => {
  await fixture(page, (data) => {
    data.projects[0].boards[0].columns.push({ id: 'extra', name: 'Оценка', cards: [] })
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await connect(page, 'member-1')
  const last = column(page, 'Оценка')
  const picker = button(page, 'Перейти к колонке')
  await expect(picker).toBeVisible()
  await button(page, 'Скрыть меню').click()
  for (const width of [1280, 1240, 1170, 1200, 1339]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(last).toBeInViewport({ ratio: 1 })
    await expect(picker).toHaveCount(0)
    await expect
      .poll(() => page.locator('.lanes').evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1)
    if (width === 1280) await capture(page, 'five-rail')
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await button(page, 'Открыть меню').click()
  await expect(picker).toBeVisible()
  await picker.press('Enter')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(last).toBeInViewport({ ratio: 1 })
})

test('При шести колонках правая граница выровнена, сворачивание открывает последнюю', async ({ page }) => {
  await fixture(page, (data) => {
    data.projects[0].boards[0].columns.push(
      { id: 'extra-1', name: 'Обсуждение', cards: [] },
      { id: 'extra-2', name: 'Публикация', cards: [] }
    )
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await connect(page, 'member-1')
  const last = column(page, 'Публикация')
  const picker = button(page, 'Перейти к колонке')
  await expect(picker).toHaveText('Все колонки · 6')
  await expect(column(page, 'Обсуждение')).toBeInViewport({ ratio: 1 })
  await expect(last).not.toBeInViewport()
  await capture(page, 'six-columns')
  await picker.press('Enter')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(last).toBeInViewport({ ratio: 1 })
  await expect(column(page, 'В работе')).toBeInViewport({ ratio: 1 })
  await button(page, 'Скрыть меню').click()
  await expect(picker).toHaveCount(0)
  await expect(last).toBeInViewport({ ratio: 1 })
  await expect(column(page, 'К выполнению')).toBeInViewport({ ratio: 1 })
  await capture(page, 'six-rail')
  await button(page, 'Открыть меню').click()
  await expect(picker).toHaveAccessibleDescription('Публикация')
  await expect(last).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 1920, height: 1080 })
  await expect(picker).toHaveCount(0)
  await expect(last).toBeInViewport({ ratio: 1 })
  await expect(column(page, 'К выполнению')).toBeInViewport({ ratio: 1 })
})

test.describe('Переполнение навигации', () => {
  test.use({ hasTouch: true })
  for (const colorScheme of ['light', 'dark'] as const) {
    test('Шесть досок и раскрытые быстрые фильтры · ' + colorScheme, async ({ page }) => {
      await fixture(page, (data) => {
        const boards = data.projects[0].boards
        for (const [i, name] of [
          'Подготовка к защите проекта и репетиция выступления',
          'Организация',
          'Релиз',
        ].entries()) {
          boards.push({ ...boards[0], id: 'sample-' + i, name, columns: [] })
        }
      })
      await page.emulateMedia({ colorScheme })
      await page.setViewportSize({ width: 320, height: 640 })
      await connect(page, 'member-1')
      const filter = button(page, 'Быстрые фильтры')
      const boards = page.locator('.board-options')
      const release = button(page, 'Релиз')
      for (const [width, height] of [
        [320, 640],
        [390, 690],
        [390, 844],
        [1280, 690],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height })
        if (width < 741) await button(page, 'Открыть меню').tap()
        if ((await filter.getAttribute('aria-expanded')) !== 'true') await filter.tap()
        await expect(button(page, 'Без исполнителя')).toBeVisible()
        await release.scrollIntoViewIfNeeded()
        await expect(release).toBeInViewport({ ratio: 1 })
        await expect
          .poll(async () => {
            const box = (await boards.boundingBox())!
            return (await filter.boundingBox())!.y - box.y - box.height
          })
          .toBeGreaterThanOrEqual(5)
        await filter.scrollIntoViewIfNeeded()
        if (width === 390 && height === 690) await capture(page, 'drawer-six-' + colorScheme)
        await filter.tap()
        await expect(filter).toHaveAttribute('aria-expanded', 'false')
        if (width < 741) await page.keyboard.press('Escape')
      }
    })
  }
})

test('Tab и Shift+Tab остаются внутри выбранной колонки на телефоне', async ({ page }) => {
  await fixture(page, (data) => {
    data.projects[0].boards[0].columns.push({ id: 'empty', name: 'Отложено', cards: [] })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await connect(page, 'member-1')
  const tabs = page.getByRole('navigation', { name: 'Колонки' }).getByRole('button')
  const review = column(page, 'На проверке')
  const first = review.locator('[data-card]').first()
  const add = review.locator('.lane-add')
  const dock = button(page, 'Доска')
  const press = (key: string) => page.keyboard.press(key)
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 710 : 844 })
    await tabs.first().press('ArrowRight')
    await press('ArrowRight')
    await expect(tabs.nth(2)).toBeFocused()
    await expect(review).toBeInViewport({ ratio: 0.99 })
    await press('Tab')
    await expect(first).toBeFocused()
    await expect(first).toBeInViewport({ ratio: 1 })
    await press('Shift+Tab')
    await expect(tabs.nth(2)).toBeFocused()
    await dock.press('Shift+Tab')
    await expect(add).toBeFocused()
    await press('Tab')
    await expect(dock).toBeFocused()
    const empty = column(page, 'Отложено').locator('.lane-placeholder')
    await tabs.nth(2).press('End')
    await press('Tab')
    await expect(empty).toBeFocused()
    await expect(empty).toBeInViewport({ ratio: 1 })
    await press('Tab')
    await expect(dock).toBeFocused()
    await press('Shift+Tab')
    await expect(empty).toBeFocused()
    await press('Shift+Tab')
    await expect(tabs.last()).toBeFocused()
    await press('Home')
    await expect(tabs.first()).toBeFocused()
  }
})

test('Средние ширины, двузначный счётчик и пять колонок', async ({ page }) => {
  await fixture(page, (data) => {
    const cols = data.projects[0].boards[0].columns
    for (let i = 0; i < 10; i++) cols[0].cards.push({ ...cols[0].cards[0], id: 'copy-' + i })
    cols.push({ id: 'extra', name: 'Согласование', cards: [] })
  })
  await connect(page, 'member-1')
  await page.evaluate(() => document.fonts.ready)
  const track = page.locator('.lanes')
  for (const width of [
    // Пары 1375 → 1411 и 1659 → 1687 сохраняют ширину ленты, но меняют зазоры.
    1340, 1344, 1341, 1345, 1366, 1375, 1411, 1383, 1384, 1419, 1420, 1430, 1440, 1460, 1549, 1550, 1599,
    1600, 1659, 1687, 1660, 1920,
  ]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(column(page, 'Согласование')).toBeInViewport({ ratio: 1 })
    const cut = await page
      .locator('h1, .lane-title h2, .count, .lane-add, .task-foot')
      .evaluateAll((nodes) =>
        nodes
          .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
          .map((el) => el.textContent)
      )
    expect(cut, 'Ширина окна ' + width).toEqual([])
    expect(await track.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    if (width === 1440) await capture(page, 'five-columns')
  }
})

test('Под короткой колонкой тоже можно отпустить карточку без скачка подложки', async ({ page }) => {
  await connect(page, 'member-1')
  const start = button(page, 'Собрать сценарии для Telegram-бота')
  const target = column(page, 'Готово').locator('.lane-panel')
  const source = (await start.boundingBox())!
  const dest = (await target.boundingBox())!
  const point = dest.y + dest.height + 95
  expect(point).toBeLessThan(page.viewportSize()!.height)
  await page.mouse.move(source.x + 50, source.y + 40)
  await page.mouse.down()
  await page.mouse.move(dest.x + dest.width / 2, point, { steps: 10 })
  await expect(target.locator('.insert-line')).toBeInViewport({ ratio: 1 })
  const active = (await target.boundingBox())!
  expect(Math.abs(dest.height - active.height)).toBeLessThan(1)
  await capture(page, 'drag-below')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(start).toBeFocused()
  await expect(column(page, 'К выполнению').locator('[data-card=card-1]')).toHaveCount(1)
})

test.describe('Создание в выбранной колонке', () => {
  test.use({ hasTouch: true })
  for (const colorScheme of ['light', 'dark'] as const) {
    test('Нижняя кнопка при прокрутке, касание и клавиатура · ' + colorScheme, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      await fixture(page, (data) => {
        const col = data.projects[0].boards[0].columns[1]
        for (let i = 0; i < 20; i++) col.cards.push({ ...col.cards[0], id: 'long-lane-' + i })
      })
      await connect(page, 'member-1')
      const working = column(page, 'В работе')
      const add = working.getByRole('button', { name: 'Добавить задачу', exact: true })
      const list = working.locator('.card-list')
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: width === 320 ? 640 : 844 })
        if (width < 741)
          await page
            .getByRole('navigation', { name: 'Колонки' })
            .getByRole('button', { name: 'В работе' })
            .tap()
        await expect(add).toBeInViewport({ ratio: 1 })
        await list.evaluate((el) => (el.scrollTop = 0))
        await expect(list).toHaveAttribute('data-below', '')
        const before = (await add.boundingBox())!
        await list.evaluate((el) => (el.scrollTop = el.scrollHeight))
        await expect(list).toHaveAttribute('data-above', '')
        await expect(list).not.toHaveAttribute('data-below', '')
        await expect(working.locator('[data-card]').last()).toBeInViewport({ ratio: 1 })
        expect((await add.boundingBox())!.y).toBe(before.y)
        await capture(page, 'lane-end-' + width + '-' + colorScheme)
        if (width === 1440) await add.press('Enter')
        else await add.tap()
        await expect(button(page, 'Колонка')).toHaveAccessibleDescription('В работе')
        await page.keyboard.press('Escape')
        await expect(add).toBeFocused()
      }
    })
  }
})

test('Создание через нижнюю кнопку сохраняется в нужной колонке', async ({ page }) => {
  await connect(page, 'member-1')
  const name = 'Проверка колонки'
  const projectId = (await command(page, { type: 'createProject', name })).id
  const boardId = (await command(page, { type: 'createBoard', projectId, name: 'Моя доска' })).id
  await command(page, { type: 'createColumn', boardId, name: 'План' })
  const columnId = (await command(page, { type: 'createColumn', boardId, name: 'Редактура' })).id
  await command(page, {
    type: 'createCard',
    columnId,
    fields: {
      title: 'Проверить титульный лист',
      labels: [],
      description: '',
      assigneeIds: [],
      dueDate: null,
    },
  })
  await page.reload()
  await button(page, 'Выбрать проект').click()
  await page.getByRole('dialog').getByRole('button').filter({ hasText: name }).click()
  const lane = column(page, 'Редактура')
  const add = lane.getByRole('button', { name: 'Добавить задачу', exact: true })
  await add.click()
  await expect(button(page, 'Колонка')).toHaveAccessibleDescription('Редактура')
  const title = 'Вычитать статью'
  await page.getByPlaceholder('Название задачи').fill(title)
  await button(page, 'Создать задачу').click()
  await expect(lane.getByRole('button', { name: title })).toBeFocused()
  await page.reload()
  await expect(lane.getByRole('button', { name: title })).toBeVisible()
  const project = (await workspace(page)).projects.find((p) => p.id === projectId)!
  expect(project.boards[0].columns.map((c) => c.cards.length)).toEqual([0, 2])
})
