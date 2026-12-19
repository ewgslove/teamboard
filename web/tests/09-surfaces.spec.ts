import { expect, test, type Page } from '@playwright/test'
import { boxCheck, button, capture, column, connect, fixture, option } from './helpers.ts'

// Дожидаемся ответа, если опрос данных совпал с завершением теста.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' })
})

// Проверяем итоговые цвета браузера. Ошибка в теме или наследовании токена
// не должна незаметно сделать текст бледным или фон прозрачным.
function contrast(ink: string, fill: string) {
  function luminance(rgb: string) {
    const values = rgb.match(/[\d.]+/g)!.map(Number)
    expect(values, rgb).toHaveLength(3)
    const [r, g, b] = values
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
  }
  const a = luminance(ink),
    b = luminance(fill)
  return Math.max(a, b) / Math.min(a, b)
}

const tags = ['Telegram', 'Срочно', 'Бот', 'MCP', 'Web', 'Дизайн', 'Тесты', 'Ядро', 'Команда']
async function palette(page: Page) {
  const values = await page
    .locator('[data-card="card-1"] .label')
    .evaluateAll((nodes) =>
      nodes.map((n) => [n.textContent!, getComputedStyle(n).color, getComputedStyle(n).backgroundColor])
    )
  expect(values.map(([text]) => text)).toEqual(tags)
  expect(new Set(values.map(([, text]) => text)).size).toBe(tags.length)
  for (const [name, ink, fill] of values) expect(contrast(ink, fill), name).toBeGreaterThanOrEqual(4.5)
}

for (const colorScheme of ['light', 'dark'] as const) {
  test('Метки и действие создания различимы на пяти фонах · ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await fixture(page, (data) => {
      data.projects[0].boards[0].columns[0].cards[0].labels = tags
    })
    await connect(page, 'member-1')
    await palette(page)
    for (const selector of ['.create', '.board-link[aria-current]']) {
      const [ink, fill] = await page.locator(selector).evaluate((el) => {
        const style = getComputedStyle(el)
        return [style.color, style.backgroundColor]
      })
      expect(contrast(ink, fill), selector).toBeGreaterThanOrEqual(4.5)
    }
    for (const [index, title] of ['Альпы', 'Дюны', 'Озеро', 'Сумерки', 'Однотонный'].entries()) {
      const picker = button(page, 'Фон доски')
      await picker.click()
      await boxCheck(page)
      await option(page, title).click()
      await expect(picker).toHaveAccessibleDescription(title)
      await page.mouse.move(1, 1)
      const action = column(page, 'В работе').locator('.lane-add')
      const [ink, fill] = await action.evaluate((el) => [
        getComputedStyle(el).color,
        getComputedStyle(el.closest('.lane-panel')!).backgroundColor,
      ])
      expect(contrast(ink, fill), title).toBeGreaterThanOrEqual(4.5)
      if (colorScheme === 'dark')
        await expect(page.getByRole('main')).toHaveCSS('background-color', 'rgb(19, 19, 22)')
      await capture(page, 'surface-' + index + '-' + colorScheme)
    }
  })

  test('Шесть колонок, единое создание в двух пустых · ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.setViewportSize({ width: 1920, height: 990 })
    await fixture(page, (data) => {
      const cols = data.projects[0].boards[0].columns
      const [a, b, , d] = cols.map((c) => c.cards)
      cols[0].cards = [a[2], a[3]]
      a[3].labels.push('Ядро', 'Релиз')
      cols[1].cards = [
        a[0],
        b[1],
        a[1],
        b[0],
        { ...a[3], title: 'Итоги спринта', labels: [], id: 'ex1' },
        b[2],
      ]
      b[0].labels = []
      b[0].assigneeIds = []
      d.splice(1, 0, { ...d[0], title: 'Созвон', id: 'ex2', labels: ['Команда'], assigneeIds: [] })
      for (const [index, name] of ['Обсуждение', 'Публикация'].entries()) {
        cols.push({ id: 'extra-' + index, name, cards: [] })
      }
    })
    await connect(page, 'member-1')
    await expect(column(page, 'Публикация')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.lane:has(.lane-placeholder)')).toHaveCount(2)
    const positions = await page.locator('.lane-add, button.lane-placeholder').evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect()
        const lane = node.closest('.lane')!.getBoundingClientRect()
        return {
          // При делении ширины на шесть две колонки могут отличаться на пиксель.
          center: Math.abs(rect.left + rect.right - lane.left - lane.right) / 2,
          width: rect.width,
          height: rect.height,
          edge: getComputedStyle(node).borderStyle,
          color: getComputedStyle(node).color,
        }
      })
    )
    expect(positions).toHaveLength(6)
    expect(positions[0].width).toBeLessThan(200)
    expect(positions[0].height).toBeGreaterThanOrEqual(44)
    expect(positions[0].edge).toBe('none')
    const { center: firstCenter, ...appearance } = positions[0]
    expect(firstCenter).toBeLessThan(0.02)
    for (const { center, ...style } of positions.slice(1)) {
      expect(center).toBeLessThan(0.02)
      expect(style).toEqual(appearance)
    }
    await capture(page, 'six-1920-' + colorScheme)
    const create = column(page, 'Публикация').locator('button.lane-placeholder')
    const label = create.locator('.lane-add-label')
    const area = await create.boundingBox()
    await create.hover()
    await expect(label).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await page.mouse.down()
    await expect(label).not.toHaveCSS('transform', 'none')
    expect(await create.boundingBox()).toEqual(area)
    await page.mouse.up()
    await expect(button(page, 'Колонка')).toHaveAccessibleDescription('Публикация')
    await page.keyboard.press('Escape')
    await expect(column(page, 'Публикация').locator('.lane-placeholder')).toBeFocused()
  })

  test.describe('Список «Идеи» · ' + colorScheme, () => {
    test.use({ hasTouch: true })
    test('Короткое название, длинная задача, пустая группа и нижний край', async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      await connect(page, 'member-1')
      await button(page, 'Список').click()
      for (const [width, height] of [
        [1920, 990],
        [1440, 900],
        [390, 844],
        [320, 710],
      ]) {
        await page.setViewportSize({ width, height })
        const picker = button(page, 'Выбрать доску')
        await picker.tap()
        await boxCheck(page)
        await option(page, 'Идеи').tap()
        const heading = page.getByRole('heading', { name: 'Идеи', exact: true })
        await expect(heading).toBeVisible()
        const title = (await heading.boundingBox())!
        const arrow = (await picker.locator('.glyph').boundingBox())!
        expect(arrow.x - title.x - title.width).toBeLessThan(12)
        expect(Math.abs(arrow.y + arrow.height / 2 - title.y - title.height / 2)).toBeLessThan(1)
        const task = page.locator('.task-title').first()
        await expect(task).toContainText('по участникам и датам')
        expect(await task.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
        const group = column(page, 'Выбрано')
        const box = (await group.boundingBox())!
        expect(box.width).toBeLessThanOrEqual(1280)
        const create = group.locator('button.lane-placeholder')
        await expect(create).toBeInViewport({ ratio: 1 })
        await expect(create).toHaveCSS('border-style', 'none')
        expect((await create.boundingBox())!.width).toBeLessThan(210)
        expect((await create.boundingBox())!.x - box.x).toBeLessThan(2)
        await capture(page, 'ideas-list-' + width + '-' + colorScheme)
        await create.tap()
        await expect(button(page, 'Колонка')).toHaveAccessibleDescription('Выбрано')
        await button(page, 'Закрыть').tap()
        await picker.tap()
        await option(page, 'Первая версия').tap()
        if (width < 741) {
          const last = page.locator('.task').last()
          await last.focus()
          await expect(last).toBeInViewport({ ratio: 1 })
          const rect = (await last.boundingBox())!
          expect(rect.y + rect.height).toBeLessThan((await page.locator('.dock-controls').boundingBox())!.y)
          await capture(page, 'list-bottom-' + width + '-' + colorScheme)
        }
      }
    })
  })
}
