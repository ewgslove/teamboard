import { expect, test, type Page } from '@playwright/test'
import { boxCheck, button, capture, column, connect, option, settleSheet } from './helpers.ts'

test.use({ hasTouch: true })

const sizes = [
  [1440, 900],
  [390, 844],
  [320, 710],
] as const

for (const [width, height] of sizes)
  for (const colorScheme of ['light', 'dark'] as const) {
    const size = width + '-' + colorScheme
    test('Метки и вложения в редакторе · ' + size, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      await page.setViewportSize({ width, height })
      await connect(page, 'member-1')
      if (width < 741) await page.getByRole('navigation', { name: 'Колонки' }).getByText('В работе').tap()
      await button(page, 'Оформить экран входа').tap()
      const field = button(page, 'Выбрать метки')
      const attach = button(page, 'Прикрепить файл')
      const selected = page.getByRole('menuitemcheckbox', { name: 'Дизайн' })
      const tag = page.getByRole('menuitemcheckbox', { name: 'Web' })
      const input = page.getByPlaceholder('Добавить метку')
      await expect(attach).toBeInViewport({ ratio: 1 })
      await expect(page.locator('.file-preview')).toBeVisible()
      await attach.focus()
      await page.keyboard.press('Tab')
      await expect(page.getByRole('link', { name: 'Обложка.jpg' })).toBeFocused()
      await attach.focus()
      await expect(field).toHaveAccessibleDescription('Дизайн')
      await capture(page, 'edit-file-' + size)
      await field.tap()
      await expect(selected).toHaveAttribute('aria-checked', 'true')
      await boxCheck(page)
      await tag.hover()
      await capture(page, 'tag-menu-' + size)
      await page.keyboard.press('Escape')
      await expect(field).toBeFocused()
      await expect(field).toHaveAccessibleDescription('Дизайн')
      await field.press('Enter')
      await page.keyboard.press('Home')
      await page.keyboard.press('ArrowDown')
      await expect(tag).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(tag).toBeFocused()
      await expect(field).toHaveAttribute('aria-expanded', 'true')
      await expect(button(page, 'Убрать метку Web')).toBeVisible()
      await expect(tag).toHaveAttribute('aria-checked', 'true')
      await tag.tap()
      await expect(tag).toBeFocused()
      await expect(tag).toHaveAttribute('aria-checked', 'false')
      await expect(field).toHaveAccessibleDescription('Дизайн')
      // На телефоне меню может закрывать поле ввода. Подпись слева остаётся доступной.
      if (width < 741) await page.locator('.tag-heading label').tap()
      else await input.click({ position: { x: 6, y: 14 } })
      await expect(page.locator('.popup')).toHaveCount(0)
      await expect(input).toBeFocused()
      await field.press('ArrowUp')
      await page.keyboard.press('Tab')
      await expect(button(page, 'Убрать метку Дизайн')).toBeFocused()
      for (let i = 1; i <= 8; i++) {
        await input.fill('Дополнение ' + i)
        await input.press('Enter')
      }
      await input.fill('Десятая')
      await field.click()
      await expect(tag).toBeDisabled()
      await expect(selected).toBeEnabled()
      await page.keyboard.press('Escape')
      await expect(input).toHaveValue('Десятая')
      await input.press('Enter')
      await expect(button(page, 'Убрать метку Десятая')).toBeVisible()
      await expect(page.getByText('10 из 10')).toBeVisible()
      await field.click()
      await expect(tag).toBeDisabled()
      await expect(selected).toBeEnabled()
      await page.keyboard.press('End')
      await expect(selected).toBeFocused()
      await boxCheck(page)
      await capture(page, 'tag-limit-' + size)
      await page.keyboard.press('Space')
      await expect(selected).not.toBeChecked()
      await expect(tag).toBeEnabled()
      await selected.tap()
      await expect(selected).toBeChecked()
      await expect(tag).toBeDisabled()
      await expect(selected).toBeFocused()
      await page.keyboard.press('Escape')
      await button(page, 'Закрыть').click()
      await button(page, 'Закрыть без сохранения').click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })

    test('Панель, участники и возврат из приглашения · ' + size, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      await page.setViewportSize({ width, height })
      await connect(page, 'member-1')
      if (width < 741) await button(page, 'Открыть меню').tap()
      const current = page.locator('.board-link[aria-current=page]')
      await expect(current).toHaveText('Первая версия')
      await expect(page.locator('.workspace-button')).toContainText('Владелец проекта')
      await expect(button(page, 'Без исполнителя')).toBeInViewport({ ratio: 1 })
      await capture(page, 'sidebar-' + size)
      await button(page, 'Участники').tap()
      const find = page.getByRole('textbox', { name: 'Найти участника' })
      await find.fill('Джим')
      const line = page.locator('.person-list .person-row')
      await expect(line).toHaveCount(1)
      await settleSheet(page)
      const nameBox = (await line.locator('.identity').boundingBox())!
      await page.touchscreen.tap(nameBox.x + 10, nameBox.y + 12)
      await expect(option(page, 'Наблюдатель')).toBeVisible()
      await page.keyboard.press('Escape')
      await button(page, 'Пригласить участника').click()
      await expect(page.getByRole('dialog', { name: 'Пригласить' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(find).toHaveValue('Джим')
      await expect(button(page, 'Пригласить участника')).toBeFocused()
      await expect(line).toHaveCount(1)
      await find.fill('  ШРУТ  Дуайт')
      await expect(line).toHaveCount(1)
      await expect(line).toContainText('Дуайт Шрут')
      await button(page, 'Очистить поиск').tap()
      await expect(find).toBeFocused()
      await expect(find).toHaveValue('')
      await expect(line).toHaveCount(4)
      await button(page, 'Закрыть').click()
      if (width < 741) await expect(button(page, 'Открыть меню')).toBeFocused()
    })
  }

test('Сочетание клавиш, отсутствие результатов, отбор по имени и текущая доска', async ({ page }) => {
  await connect(page, 'member-1')
  const search = button(page, 'Поиск по доске')
  const input = page.getByPlaceholder('Поиск задач')
  await page.keyboard.press('Control+k')
  await expect(input).toBeFocused()
  await input.fill('такой задачи в проекте нет')
  await expect(page.getByRole('option')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Задачи не найдены' })).toBeVisible()
  await expect(page.locator('.lane-placeholder')).toHaveCount(0)
  await capture(page, 'no-results')
  await input.fill('Пэм Бисли')
  await expect(page.getByRole('option')).toHaveCount(4)
  await expect(page.locator('.match-count')).toHaveText('4 задачи')
  await expect(page.locator('[data-card]')).toHaveCount(13)
  await capture(page, 'search-person')
  await page.keyboard.press('Escape')
  await expect(search).toBeFocused()
  await expect(page.locator('.search-bar')).toHaveCount(0)

  for (const name of ['Мои задачи', 'На сегодня', 'Просрочено', 'Без исполнителя']) {
    const quick = button(page, name)
    const n = Number(await quick.locator('small').innerText())
    await quick.click()
    await expect(quick).toHaveAttribute('aria-pressed', 'true')
    await expect(button(page, 'Первая версия')).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('[data-card]')).toHaveCount(n)
    if (name === 'Мои задачи') await capture(page, 'mine')
    await quick.click()
    await expect(page.locator('[data-card]')).toHaveCount(13)
  }
  await button(page, 'Скрыть меню').click()
  await expect(button(page, 'Открыть меню')).toBeFocused()
  await button(page, 'Идеи').click()
  await expect(page.locator('h1')).toHaveText('Идеи')
  await page.reload()
  await expect(page.locator('h1')).toHaveText('Идеи')
  await button(page, 'Открыть меню').click()
  await expect(button(page, 'Скрыть меню')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('.workspace-button')).toBeFocused()
  await button(page, 'Первая версия').click()
  await button(page, 'Добавить колонку').click()
  await expect(page.getByPlaceholder('Название', { exact: true })).toBeEditable()
})

async function allVisible(page: Page) {
  const clipped = await page
    .locator(
      '.lane-title h2,.board-link>span:not(.glyph),.workspace-button b,.task-foot time,.column-jump .full-count,.dock .column-jump'
    )
    .evaluateAll((nodes) =>
      nodes.filter((el) => el.clientWidth && el.clientWidth + 1 < el.scrollWidth).map((el) => el.textContent)
    )
  expect(clipped).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width)
}

for (const scheme of ['light', 'dark'] as const) {
  test('Границы сетки и короткие экраны · ' + scheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await connect(page, 'member-1')
    for (const width of [
      1440, 1366, 1341, 1300, 1280, 1240, 1239, 1151, 1024, 980, 979, 768, 741, 740, 390, 371, 360, 320,
    ]) {
      await test.step(width + ' px', async () => {
        const height = width >= 980 ? 768 : 844
        await page.setViewportSize({ width, height })
        const lane = column(page, 'К выполнению')
        await expect(lane).toBeInViewport({ ratio: 0.97 })
        if (width >= 980) await expect(column(page, 'Готово')).toBeInViewport({ ratio: 0.97 })
        if (width < 741) await expect(column(page, 'В работе')).not.toBeInViewport({ ratio: 0.02 })
        await allVisible(page)
        if ([1240, 980, 741].includes(width)) await capture(page, 'edge-' + width + '-' + scheme)
      })
    }
    for (const [width, height] of [
      [568, 320],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height })
      await button(page, 'Открыть меню').tap()
      await expect(button(page, 'Скрыть меню')).toBeFocused()
      await button(page, 'Защита проекта').scrollIntoViewIfNeeded()
      await expect(button(page, 'Защита проекта')).toBeInViewport({ ratio: 1 })
      await capture(page, 'landscape-nav-' + width + '-' + scheme)
      await button(page, 'Защита проекта').tap()
      await expect(page.locator('h1')).toHaveText('Защита проекта')
      if (width < 741) await button(page, 'Открыть меню').tap()
      else await expect(button(page, 'Скрыть меню')).toHaveAttribute('aria-expanded', 'true')
      await button(page, 'Первая версия').tap()
      await expect(page.locator('h1')).toHaveText('Первая версия')
    }
  })

  test('Последняя карточка, свайп и фокус над нижней панелью · ' + scheme, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 710 })
    await page.emulateMedia({ colorScheme: scheme })
    await page.route('**/api/workspace', async (route) => {
      const response = await route.fetch()
      const data = await response.json()
      const tasks = data.projects[0].boards[0].columns[0].cards
      for (let i = 0; i < 25; i++)
        tasks.push({ ...tasks[0], id: 'extra-' + i, title: 'Дополнительная задача ' + i })
      await route.fulfill({ response, json: data })
    })
    await connect(page, 'member-1')
    await expect(page.locator('.full-count')).toHaveText('29 задач')
    await allVisible(page)
    const last = page.locator('[data-card="extra-24"]')
    await last.scrollIntoViewIfNeeded()
    await last.focus()
    const above = async () => {
      const card = (await last.boundingBox())!
      const dock = (await page.locator('.dock-controls').boundingBox())!
      return card.y + card.height <= dock.y
    }
    await expect.poll(above).toBe(true)
    await last.press('Enter')
    await button(page, 'Закрыть').click()
    await expect(last).toBeFocused()
    await expect.poll(above).toBe(true)
    await capture(page, 'last-mobile-' + scheme)
  })
}

test('Перенос между группами в списке и возврат в доску', async ({ page }) => {
  await connect(page, 'member-1')
  await button(page, 'Список').click()
  const start = column(page, 'К выполнению').locator('[data-card="card-1"]')
  const target = column(page, 'В работе').locator('[data-card]').first()
  const from = (await start.boundingBox())!,
    to = (await target.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height * 0.26, { steps: 20 })
  await expect(page.locator('.drop-zone')).toHaveAttribute('data-column', 'doing')
  await expect(page.locator('.insert-line')).toBeInViewport({ ratio: 1 })
  await capture(page, 'drag-list')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(start).toBeFocused()
  await expect(page.locator('.toast')).toHaveText('Перенос отменён')
  await button(page, 'Доска').click()
  await expect(start).toBeVisible()
})
