import { expect, test } from '@playwright/test'
import { boxCheck, button, capture, connect, fixture, settleSheet } from './helpers.ts'

test.use({ hasTouch: true })
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' })
})

test('Короткий список меток не сдвигает форму, если места уже хватает', async ({ page }) => {
  await fixture(page, (data) => {
    const cards = data.projects[0].boards[0].columns.flatMap((column) => column.cards)
    const labels = ['Web', 'Дизайн', 'Ядро', 'Тесты']
    for (const card of cards) card.labels = card.labels.filter((tag) => labels.includes(tag))
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await connect(page, 'member-1')
  await button(page, 'В работе').tap()
  await button(page, 'Оформить экран входа').tap()
  await settleSheet(page)
  const field = button(page, 'Выбрать метки')
  const before = await field.boundingBox()
  await field.tap()
  const menu = page.getByRole('menu', { name: 'Выбрать метки' })
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Дизайн' })).toBeChecked()
  const popup = (await menu.boundingBox())!
  expect(popup.height).toBeGreaterThanOrEqual(176)
  expect(popup.y + popup.height).toBeLessThan((await button(page, 'Сохранить').boundingBox())!.y)
  expect(await field.boundingBox()).toEqual(before)
  await menu.getByRole('menuitemcheckbox', { name: 'Web', exact: true }).tap()
  await expect(menu.getByRole('menuitemcheckbox', { checked: true })).toHaveCount(2)
  expect(await field.boundingBox()).toEqual(before)
  await page.keyboard.press('Escape')
  await expect(field).toBeFocused()
  expect(await field.boundingBox()).toEqual(before)
  await page.setViewportSize({ width: 568, height: 320 })
  await field.tap()
  await expect(menu.getByRole('menuitemcheckbox')).toHaveCount(4)
  await expect.poll(() => menu.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
})

for (const [width, height] of [[390, 844], [1440, 900], [320, 480], [844, 390], [568, 320]]) {
  test('Семь меток под кнопкой без прокрутки · ' + width + '×' + height, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await connect(page, 'member-1')
    if (width < 741) await button(page, 'В работе').tap()
    await button(page, 'Оформить экран входа').tap()
    await settleSheet(page)
    const field = button(page, 'Выбрать метки')
    const menu = page.getByRole('menu', { name: 'Выбрать метки' })
    const rows = menu.getByRole('menuitemcheckbox')
    const header = page.locator('.task-sheet .sheet-head')
    const save = button(page, 'Сохранить')
    const before = [await header.boundingBox(), await save.boundingBox()]
    if (width === 1440) await field.click()
    else await field.tap()
    await expect(rows).toHaveCount(7)
    await expect(rows.first()).toBeFocused()
    const anchor = (await field.boundingBox())!
    const popup = (await menu.boundingBox())!
    expect(Math.abs(popup.y - anchor.y - anchor.height - 6)).toBeLessThan(1)
    expect(Math.abs(popup.x + popup.width - anchor.x - anchor.width)).toBeLessThan(1)
    expect(popup.y + popup.height).toBeLessThan(before[1]!.y)
    expect([await header.boundingBox(), await save.boundingBox()]).toEqual(before)
    await expect(menu).toHaveCSS('scrollbar-width', 'none')
    expect(await menu.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
    for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 1 })
    await rows.last().tap()
    await expect(rows.last()).toBeChecked()
    await expect(menu.getByRole('menuitemcheckbox', { checked: true })).toHaveCount(2)
    expect(await menu.boundingBox()).toEqual(popup)
    expect(await field.boundingBox()).toEqual(anchor)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(field).toBeFocused()
    await expect(page.locator('.labels-input .label')).toHaveCount(2)
    await expect(save).toBeInViewport({ ratio: 1 })
  })
}

test('Открытая задача с семью метками не оставляет полоску от названия над описанием', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await fixture(page, (data) => {
    const cards = data.projects[0].boards[0].columns.flatMap((column) => column.cards)
    const cover = cards.find((card) => card.title === 'Оформить экран входа')!
    cover.labels = ['Web', 'Дизайн', 'Тесты', 'Telegram', 'Команда', 'MCP', 'Ядро']
  })
  await connect(page, 'member-1')
  await button(page, 'В работе').tap()
  await button(page, 'Оформить экран входа').tap()
  await settleSheet(page)
  const title = page.getByPlaceholder('Название задачи')
  const before = await title.boundingBox()
  await button(page, 'Выбрать метки').tap()
  const menu = page.getByRole('menu', { name: 'Выбрать метки' })
  await expect(menu.getByRole('menuitemcheckbox', { checked: true })).toHaveCount(7)
  const edge = (await page.locator('.task-sheet .sheet-body').boundingBox())!.y
  const name = (await title.boundingBox())!
  expect(name.y + name.height).toBeLessThanOrEqual(edge + 1)
  await expect(page.getByPlaceholder('Описание')).toBeInViewport({ ratio: 0.95 })
  await page.keyboard.press('Escape')
  expect(await title.boundingBox()).toEqual(before)
})

test('Открытые метки остаются под кнопкой при повороте экрана', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await connect(page, 'member-1')
  await button(page, 'Новая задача').tap()
  await settleSheet(page)
  const field = button(page, 'Выбрать метки')
  const menu = page.getByRole('menu', { name: 'Выбрать метки' })
  const first = menu.getByRole('menuitemcheckbox').first()
  await field.tap()
  await expect(first).toBeFocused()
  await first.tap()
  for (const [width, height] of [[390, 844], [844, 390], [390, 844], [1440, 900]]) {
    await page.setViewportSize({ width, height })
    await expect(first).toBeChecked()
    await expect(async () => {
      const rect = (await menu.boundingBox())!
      const anchor = (await field.boundingBox())!
      const body = (await page.locator('.sheet-body').boundingBox())!
      expect(Math.abs(rect.y - anchor.y - anchor.height - 6)).toBeLessThan(1)
      expect(Math.abs(rect.x + rect.width - anchor.x - anchor.width)).toBeLessThan(1)
      expect(anchor.y).toBeGreaterThanOrEqual(body.y - 1)
      expect(rect.y + rect.height).toBeLessThanOrEqual(body.y + body.height + 1)
      expect(rect.height).toBeGreaterThanOrEqual(height > 430 ? 296 : 160)
      expect(await menu.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
    }).toPass({ timeout: 3000 })
    if (width === 844) {
      // При обратном повороте анимация появления не должна уводить меню за экран.
      await page.addStyleTag({ content: '.task-sheet[open] > .sheet-inner { animation-duration: 30s }' })
      const rows = menu.getByRole('menuitemcheckbox')
      await page.keyboard.press('ArrowRight')
      await expect(rows.nth(1)).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(rows.nth(3)).toBeFocused()
      await page.keyboard.press('ArrowLeft')
      await expect(rows.nth(2)).toBeFocused()
      await page.keyboard.press('ArrowUp')
      await expect(first).toBeFocused()
    }
    await capture(page, 'tags-turn-' + width)
  }
  await page.keyboard.press('Escape')
  await expect(field).toBeFocused()
})

test('В горизонтальном меню стрелки пропускают недоступные метки при достижении лимита', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await connect(page, 'member-1')
  await button(page, 'Новая задача').click()
  await settleSheet(page)
  const input = page.getByPlaceholder('Добавить метку')
  for (let i = 1; i <= 7; i++) {
    await input.fill('Своя ' + i)
    await input.press('Enter')
  }
  await button(page, 'Выбрать метки').click()
  const rows = page.getByRole('menuitemcheckbox')
  for (const i of [3, 6, 0]) await rows.nth(i).click()
  await expect(page.getByRole('menuitemcheckbox', { disabled: true })).toHaveCount(4)
  await page.keyboard.press('ArrowRight')
  await expect(rows.nth(3)).toBeFocused()
  await page.keyboard.press('Space')
  await expect(rows.nth(3)).not.toBeChecked()
  await expect(page.getByRole('menuitemcheckbox', { disabled: true })).toHaveCount(0)
})

test('Последняя из семи многострочных меток доступна без видимой полосы прокрутки', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await fixture(page, (data) => {
    const cards = data.projects[0].boards[0].columns.flatMap((column) => column.cards)
    cards.forEach((card, i) => {
      card.labels = ['Проверка длинного названия ' + (i % 7)]
    })
  })
  await connect(page, 'member-1')
  await button(page, 'Новая задача').tap()
  await settleSheet(page)
  await button(page, 'Выбрать метки').tap()
  const menu = page.getByRole('menu', { name: 'Выбрать метки' })
  const rows = menu.getByRole('menuitemcheckbox')
  await expect(rows).toHaveCount(7)
  await expect(menu).toHaveCSS('scrollbar-width', 'none')
  await expect.poll(() => menu.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
  await page.setViewportSize({ width: 320, height: 480 })
  await expect.poll(() => menu.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0)
  await page.keyboard.press('End')
  await expect(rows.last()).toBeFocused()
  await expect(rows.last()).toBeInViewport({ ratio: 0.99 })
  await rows.last().tap()
  await expect(rows.last()).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: /Убрать метку/ })).toHaveCount(1)
})

const sizes = [
  [320, 480],
  [320, 710],
  [390, 844],
  [1024, 390],
  [1440, 900],
]

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [width, height] of sizes) {
    const size = width + 'x' + height + '-' + colorScheme
    test('Несколько меток без сдвига меню · ' + size, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await fixture(page, (data) => {
        const cards = data.projects[0].boards[0].columns.flatMap((column) => column.cards)
        cards.forEach((card, i) => {
          card.labels = ['Версия ' + i, 'Проверка интерфейса ' + i, 'Тестирование приложения ' + i]
        })
      })
      await connect(page, 'member-1')
      await button(page, 'Новая задача').click()
      await settleSheet(page)
      const field = button(page, 'Выбрать метки')
      const menu = page.getByRole('menu', { name: 'Выбрать метки' })
      const items = menu.getByRole('menuitemcheckbox')
      const last = items.last()
      const sheet = page.locator('.task-sheet .sheet-inner')
      const group = page.locator('.labels-group')
      const closed = await sheet.boundingBox()
      const heightBefore = (await group.boundingBox())!.height
      await field.press('Enter')
      await expect(items.first()).toBeFocused()
      await capture(page, 'tags-open-' + size)
      const previous = items.nth((await items.count()) - 2)
      await page.keyboard.press('End')
      await expect(last).toBeFocused()
      await expect(last).toBeInViewport({ ratio: 0.99 })
      await boxCheck(page)
      async function position() {
        await page.evaluate(() => new Promise(requestAnimationFrame))
        return {
          menu: await menu.boundingBox(),
          field: await field.boundingBox(),
          scroll: await menu.evaluate((el) => el.scrollTop),
        }
      }
      const before = await position()
      const body = (await page.locator('.sheet-body').boundingBox())!
      const bounds = before.menu!
      const trigger = before.field!
      expect(await sheet.boundingBox()).toEqual(closed)
      expect((await group.boundingBox())!.height).toBe(heightBefore)
      expect(bounds.width).toBe(176)
      expect(Math.abs(bounds.y - trigger.y - trigger.height - 6)).toBeLessThan(1)
      expect(Math.abs(bounds.x + bounds.width - trigger.x - trigger.width)).toBeLessThan(1)
      expect(trigger.y).toBeGreaterThanOrEqual(body.y - 1)
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(body.y + body.height + 1)
      await expect(button(page, 'Закрыть')).toBeInViewport({ ratio: 1 })
      await expect(button(page, 'Создать задачу')).toBeInViewport({ ratio: 1 })
      expect(before.scroll).toBeGreaterThan(0)
      await expect(menu).toHaveCSS('scrollbar-width', 'none')
      expect(await menu.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('none')
      await last.tap()
      await expect(last).toBeFocused()
      await expect(last).toBeChecked()
      expect(await position()).toEqual(before)
      await page.keyboard.press('ArrowUp')
      await expect(previous).toBeFocused()
      await expect(previous).toBeInViewport({ ratio: 0.99 })
      const moved = await position()
      expect(moved.field).toEqual(before.field)
      expect(moved.menu).toEqual(before.menu)
      await page.keyboard.press('Space')
      await expect(previous).toBeChecked()
      await expect(last).toBeChecked()
      expect(await position()).toEqual(moved)
      expect((await group.boundingBox())!.height).toBe(heightBefore)
      // Даже у длинного названия оба конца полностью круглые.
      for (const pills of [page.locator('.labels-input .label'), menu.locator('.label')]) {
        const round = await pills.evaluateAll((nodes) =>
          nodes.every(
            (node) =>
              parseFloat(getComputedStyle(node).borderRadius) >= node.getBoundingClientRect().height / 2
          )
        )
        expect(round).toBe(true)
      }
      await capture(page, 'tags-multiple-' + size)
      await last.click()
      await expect(last).toBeFocused()
      await expect(last).not.toBeChecked()
      await previous.click()
      await expect(previous).toBeFocused()
      await expect(previous).not.toBeChecked()
      await expect(field).toHaveAccessibleDescription('Не выбраны')
      expect((await position()).menu).toEqual(before.menu)
      await page.keyboard.press('Enter')
      await expect(previous).toBeChecked()
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(field).toBeFocused()
      const remove = page.getByRole('button', { name: /Убрать метку/ })
      await expect(remove).toHaveCount(1)
      await field.tap()
      await expect(previous).toBeChecked()
      await field.tap()
      await expect(menu).toHaveCount(0)
      await expect(field).toBeFocused()
      await field.press('ArrowUp')
      await page.keyboard.press('Tab')
      await expect(menu).toHaveCount(0)
      await expect(remove).toBeFocused()
      await field.press('Enter')
      await expect(items.first()).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(menu).toHaveCount(0)
      await expect(button(page, 'Календарь')).toBeFocused()

      // Меню перекрывает правую часть формы. После его закрытия видны
      // все выбранные метки, а прикрепление файла срабатывает с первого раза.
      await field.press('Enter')
      await expect(items.first()).toBeFocused()
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press('Space')
        await page.keyboard.press('ArrowDown')
      }
      await expect(menu.getByRole('menuitemcheckbox', { checked: true })).toHaveCount(6)
      await field.click()
      await expect(menu).toHaveCount(0)
      await expect(remove).toHaveCount(6)
      const attach = button(page, 'Прикрепить файл')
      await Promise.all([
        page.waitForEvent('filechooser', { timeout: 6000 }),
        width < 741 ? attach.tap() : attach.click(),
      ])
    })
  }
}
