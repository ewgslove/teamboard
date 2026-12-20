import { expect, test, type Page } from '@playwright/test'
import type { Workspace } from '../shared/model.ts'
import { boxCheck, button, capture, connect, option } from './helpers.ts'

test.use({ hasTouch: true })

const backgrounds = ['Альпы', 'Дюны', 'Озеро', 'Сумерки', 'Однотонный']
const boards = ['Первая версия', 'Идеи', 'Защита проекта']
const background = 'Фон доски'
const picker = 'Выбрать доску'

async function checkShortPanel(page: Page) {
  const quick = button(page, 'Быстрые фильтры')
  await expect(quick).toHaveAttribute('aria-expanded', 'false')
  await quick.tap()
  await expect(button(page, 'Без исполнителя')).toBeInViewport({ ratio: 1 })
  const boards = (await page.locator('.board-options').boundingBox())!
  const heading = (await quick.boundingBox())!
  expect(boards.height).toBeGreaterThanOrEqual(112)
  expect(boards.y + boards.height).toBeLessThanOrEqual(heading.y)
  const rows = page.locator('.shortcut')
  await expect(rows).toHaveCount(4)
  await expect
    .poll(() =>
      rows.evaluateAll((items) =>
        items.every((row) => {
          const r = row.getBoundingClientRect()
          return row.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
        })
      )
    )
    .toBe(true)
}

// Ни в начале, ни в конце длинного меню край не должен пересекать текст или превью.
async function checkWholeBoardRows(page: Page) {
  const popup = page.locator('.board-menu')
  await expect
    .poll(() =>
      popup.evaluate((el) => {
        const box = el.getBoundingClientRect()
        return (
          box.height <= 400 &&
          Array.from(el.querySelectorAll('.option-text,.option-preview')).every((node) => {
            const row = node.getBoundingClientRect()
            if (row.bottom <= box.top || row.top >= box.bottom) return true
            return row.top >= box.top + 7 && row.bottom <= box.bottom - 7
          })
        )
      })
    )
    .toBe(true)
}

async function checkMenu(page: Page, label: string, names: string[], next: string, shot: string) {
  const trigger = button(page, label)
  const list = page.getByRole('listbox', { name: label })
  const selected = option(page, names[0])
  await expect(trigger).toBeInViewport({ ratio: 1 })
  await expect(trigger).toHaveAccessibleDescription(names[0])
  const heading = page.locator('h1')
  const task = page.locator('[data-card]').first()
  const titleBox = (await heading.boundingBox())!
  const taskBox = await task.boundingBox()
  if (label === picker) await heading.click({ position: { x: 8, y: 12 } })
  else await trigger.click()
  await expect(list.getByRole('option')).toHaveText(names)
  await expect(selected).toBeFocused()
  await expect(selected).toHaveAttribute('aria-selected', 'true')
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await boxCheck(page)
  if (label === picker) {
    // Раскрытие привязано к началу заголовка, карточки и сам заголовок неподвижны.
    const menu = (await list.boundingBox())!
    expect(Math.abs(menu.x - titleBox.x)).toBeLessThan(1)
    expect(Math.abs(menu.y - titleBox.y - titleBox.height - 6)).toBeLessThan(1)
    expect(await heading.boundingBox()).toEqual(titleBox)
    expect(await task.boundingBox()).toEqual(taskBox)
    expect(await selected.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none')
    const preview = (await selected.locator('.option-preview').boundingBox())!
    const name = (await selected.locator('.option-text').boundingBox())!
    const check = (await selected.locator('.check-space').boundingBox())!
    expect(preview.x).toBeLessThan(name.x)
    expect(check.x).toBeGreaterThan(name.x + name.width)
    for (const rect of [name, check]) {
      expect(Math.abs(rect.y + rect.height / 2 - preview.y - preview.height / 2)).toBeLessThan(1)
    }
  }
  const previews = list.locator('img')
  await expect(previews).toHaveCount(label === background ? 4 : 3)
  // У однотонного фона вместо фотографии свой образец. Подписи начинаются на одной линии.
  const starts = await list
    .locator('.option-text')
    .evaluateAll((texts) => texts.map((text) => Math.round(text.getBoundingClientRect().left)))
  expect(new Set(starts).size).toBe(1)
  await expect
    .poll(() =>
      previews.evaluateAll((images) =>
        images.every((img) => img instanceof HTMLImageElement && img.naturalWidth > 0)
      )
    )
    .toBe(true)
  await option(page, names[1]).hover()
  await expect(selected).toHaveAttribute('aria-selected', 'true')
  await capture(page, shot)

  await page.keyboard.press('ArrowDown')
  await expect(option(page, names[1])).toBeFocused()
  if (label === picker) {
    await expect(list).toHaveAttribute('data-keyboard', 'true')
    await expect(option(page, names[1])).not.toHaveCSS('box-shadow', 'none')
    expect(await task.boundingBox()).toEqual(taskBox)
  }
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAccessibleDescription(names[0])
  await trigger.press('Enter')
  await expect(selected).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(list).toHaveCount(0)
  await expect(button(page, next)).toBeFocused()

  await trigger.tap()
  await expect(selected).toBeFocused()
  await button(page, 'Доска').click()
  await expect(list).toHaveCount(0)
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(trigger).toHaveAccessibleDescription(names[0])
}

async function choose(page: Page, label: string, name: string, input: 'tap' | 'click' | 'keyboard') {
  const trigger = button(page, label)
  const target = option(page, name)
  if (input === 'keyboard') {
    await trigger.press('ArrowDown')
    await expect(page.getByRole('option', { selected: true })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(target).toBeFocused()
    await page.keyboard.press('Enter')
  } else {
    await trigger[input]()
    await target[input]()
  }
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAccessibleDescription(name)
}

async function checkBoard(page: Page, name: string, scene: string) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  await expect(button(page, picker)).toHaveAccessibleDescription(name)
  const main = page.getByRole('main')
  await expect(main).toHaveAttribute('data-scene', scene)
  const photo = await main.evaluate((el) => {
    const style = getComputedStyle(el, '::before')
    return style.display === 'none' ? 'plain' : style.backgroundImage
  })
  if (scene === 'plain') expect(photo).toBe('plain')
  else expect(photo).toContain('/scenes/' + scene + '.')
}

async function checkLayout(page: Page, name: 'Доска' | 'Список') {
  const group = page.getByRole('group', { name: 'Вид задач' })
  const current = group.getByRole('button', { pressed: true })
  await expect(current).toHaveAccessibleName(name)
  await expect(current).toHaveAttribute('tabindex', '0')
  await expect(current).toBeInViewport({ ratio: 1 })
  await expect(group.getByRole('button', { pressed: false })).toHaveAttribute('tabindex', '-1')
  await expect(page.locator('.lanes')).toHaveCSS('flex-direction', name === 'Список' ? 'column' : 'row')
  await expect(page.locator('[data-card]')).toHaveCount(13)
}

const sizes = [
  [1440, 900],
  [390, 844],
  [320, 710],
]

for (const [width, height] of sizes) {
  for (const colorScheme of ['light', 'dark'] as const) {
    const size = width + '-' + colorScheme
    test(`Фоны разных досок и переключение вида · ${size}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await connect(page, 'member-1')
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await checkBoard(page, 'Первая версия', 'alps')
      await checkLayout(page, 'Доска')
      await capture(page, 'board-style-' + size)
      const mobile = width < 741
      await checkMenu(page, background, backgrounds, mobile ? 'Новая задача' : 'Фильтры', 'scene-' + size)
      await checkMenu(page, picker, boards, mobile ? 'Поиск по доске' : 'Доска', 'pick-' + size)

      await choose(page, background, 'Дюны', 'keyboard')
      await checkBoard(page, 'Первая версия', 'desert')
      await choose(page, background, 'Озеро', 'tap')
      await checkBoard(page, 'Первая версия', 'lake')
      await choose(page, background, 'Альпы', 'click')
      await checkBoard(page, 'Первая версия', 'alps')
      await choose(page, background, 'Сумерки', 'click')
      await checkBoard(page, 'Первая версия', 'dusk')
      await choose(page, picker, 'Идеи', 'keyboard')
      await checkBoard(page, 'Идеи', 'desert')
      await choose(page, background, 'Однотонный', 'tap')
      await checkBoard(page, 'Идеи', 'plain')
      await page.reload()
      await checkBoard(page, 'Идеи', 'plain')
      await choose(page, picker, 'Защита проекта', 'tap')
      await checkBoard(page, 'Защита проекта', 'lake')
      await choose(page, picker, 'Первая версия', 'click')
      await checkBoard(page, 'Первая версия', 'dusk')

      const board = button(page, 'Доска')
      const list = button(page, 'Список')
      await board.press('ArrowRight')
      await expect(list).toBeFocused()
      await checkLayout(page, 'Список')
      await capture(page, 'row-view-' + size)
      await page.reload()
      await checkBoard(page, 'Первая версия', 'dusk')
      await checkLayout(page, 'Список')
      await list.press('ArrowLeft')
      await expect(board).toBeFocused()
      await checkLayout(page, 'Доска')
      await page.keyboard.press('End')
      await expect(list).toBeFocused()
      await checkLayout(page, 'Список')
      await page.keyboard.press('Home')
      await expect(board).toBeFocused()
      await checkLayout(page, 'Доска')
      await list.tap()
      await checkLayout(page, 'Список')
      await board.click()
      await checkLayout(page, 'Доска')
    })

    test(`Выбор доски с длинным названием в прокручиваемом меню · ${size}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      const title = 'Согласование изменений в проекте перед защитой и проверка прав всех участников'
      const last = 'Релиз ' + 'веб'.repeat(23)
      await page.route('**/api/workspace', async (route) => {
        const response = await route.fetch()
        const data: Workspace = await response.json()
        const boards = data.projects[0].boards
        boards[0].name = title
        for (let i = 1; i <= 20; i++) {
          boards.push({
            id: 'release-' + i,
            name: i === 20 ? last : 'Версия приложения для проверки командой ' + i,
            columns: [{ id: 'stage-' + i, name: 'Задачи', cards: [] }],
          })
        }
        await route.fulfill({ response, json: data })
      })
      await connect(page, 'member-1')
      const trigger = button(page, picker)
      await expect(trigger).toBeInViewport({ ratio: 1 })
      await trigger.tap()
      await expect(option(page, title)).toBeFocused()
      await boxCheck(page)
      await checkWholeBoardRows(page)
      const anchor = (await page.locator('.board-menu').boundingBox())!
      await page.keyboard.press('End')
      await expect(option(page, last)).toBeFocused()
      await expect(option(page, last)).toBeInViewport({ ratio: 1 })
      await boxCheck(page)
      expect(await page.getByRole('listbox').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
      await checkWholeBoardRows(page)
      await expect(page.locator('.board-menu')).toHaveAttribute('data-above', '')
      const end = (await page.locator('.board-menu').boundingBox())!
      expect(end.x).toBe(anchor.x)
      expect(end.y).toBe(anchor.y)
      await capture(page, 'pick-long-' + size)
      await page.keyboard.press('Enter')
      await expect(trigger).toBeFocused()
      await expect(trigger).toHaveAccessibleDescription(last)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(last)
      await trigger.click()
      await expect(option(page, last)).toBeFocused()
      await expect(option(page, last)).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('Home')
      await expect(option(page, title)).toBeFocused()
      await expect(option(page, title)).toBeInViewport({ ratio: 1 })
      await checkWholeBoardRows(page)
      await expect(page.locator('.board-menu')).toHaveAttribute('data-below', '')
      await page.keyboard.press('Escape')
      await expect(trigger).toBeFocused()
      await expect(trigger).toHaveAccessibleDescription(last)
      await expect(page.getByRole('listbox')).toHaveCount(0)
      const current = button(page, last)
      const showNavigation = button(page, 'Открыть меню')
      if (width < 741) await showNavigation.tap()
      await expect(current).toHaveAttribute('aria-current', 'page')
      const names = page.locator('.sidebar .board-link > span:not(.glyph)')
      expect(
        await names.evaluateAll((items) =>
          items.every((el) => el.clientWidth + 1 >= el.scrollWidth && el.clientHeight + 1 >= el.scrollHeight)
        )
      ).toBe(true)
      if (width !== 390) await capture(page, 'picked-long-' + size)
      await expect(current).toBeInViewport({ ratio: 1 })
      const search = page.locator('.sidebar .side-search')
      await expect(search).toBeInViewport({ ratio: 1 })
      await expect(button(page, 'Новая доска')).toBeInViewport({ ratio: 1 })
      const quick = button(page, 'Быстрые фильтры')
      await expect(quick).toHaveAttribute('aria-expanded', 'false')
      await quick.tap()
      await expect(quick).toHaveAttribute('aria-expanded', 'true')
      await expect(button(page, 'Без исполнителя')).toBeInViewport({ ratio: 1 })
      await expect(current).toBeInViewport({ ratio: 1 })
      await quick.tap()
      await expect(current).toBeInViewport({ ratio: 1 })
      if (width >= 741) {
        await page.keyboard.press('Control+k')
        await expect(page.getByPlaceholder('Поиск задач')).toBeFocused()
        await page.keyboard.press('Escape')
        // Горячая клавиша возвращает фокус туда, откуда открыли поиск.
        await expect(quick).toBeFocused()
        await expect(search).toBeInViewport({ ratio: 1 })
        await expect(current).toBeInViewport({ ratio: 1 })
      }
      if (width < 741) {
        await page.keyboard.press('Escape')
        await expect(showNavigation).toBeFocused()
        await showNavigation.tap()
        await expect(current).toHaveAttribute('aria-current', 'page')
        await expect(current).toBeInViewport({ ratio: 1 })
      }
      await page.setViewportSize({ width, height: width === 390 ? 570 : 600 })
      await checkShortPanel(page)
      await expect(current).toBeInViewport({ ratio: 1 })
      if (width === 320) await capture(page, 'sidebar-short-' + size)
      await button(page, 'Мои задачи').tap()
      await expect(page.locator('.filter-token')).toHaveText('Мои задачи')
    })
  }
}

test('На коротком экране доски и открытые фильтры не перекрывают друг друга', async ({ page }) => {
  await connect(page, 'member-1')
  for (const [width, height] of [
    [320, 570],
    [320, 600],
    [375, 667],
    [768, 590],
    [1440, 590],
  ]) {
    await page.setViewportSize({ width, height })
    if (width < 1240) await button(page, 'Открыть меню').tap()
    await checkShortPanel(page)
    await button(page, 'Быстрые фильтры').tap()
    await expect(page.locator('.sidebar').getByRole('button', { name: 'Поиск по доске' })).toBeInViewport({
      ratio: 1,
    })
    if (width < 741) await page.keyboard.press('Escape')
    else await expect(page.locator('main')).not.toHaveAttribute('inert', '')
  }
})
