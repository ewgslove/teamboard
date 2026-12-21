import { test, expect, type Page } from '@playwright/test'
import { button, capture, column, connect } from './helpers.ts'
import type { Workspace } from '../shared/model.ts'

test.use({ hasTouch: true })

async function extraColumns(page: Page) {
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch()
    const data: Workspace = await response.json()
    const columns = data.projects[0].boards[0].columns
    for (const name of ['Согласование', 'Публикация', 'Измерение результатов', 'Архив']) {
      columns.push({ id: 'extra-' + columns.length, name, cards: [] })
    }
    await route.fulfill({ response, json: data })
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  test('Список помнит видимую группу при создании и возврате на доску · ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await connect(page, 'member-1')
    for (const [width, height] of [
      [1440, 900],
      [768, 980],
      [390, 844],
      [320, 710],
    ]) {
      await page.setViewportSize({ width, height })
      await button(page, 'Список').tap()
      if (width >= 1000) {
        const labels = page.locator('.assigned span:is(.assignee-names,.assignee-short):visible')
        await expect(labels.first()).toHaveText('Пэм Бисли')
        expect(
          await labels.evaluateAll((els) => els.every((el) => el.clientWidth + 1 >= el.scrollWidth))
        ).toBe(true)
      }
      const track = page.locator('.lanes.as-list')
      await track.evaluate((el) => (el.scrollTop = el.scrollHeight))
      await expect(column(page, 'Готово').locator('[data-card]').last()).toBeInViewport({ ratio: 1 })
      await button(page, 'Новая задача').tap()
      await expect(page.locator('input[name=columnId]')).toHaveValue('done')
      await button(page, 'Закрыть').tap()
      await button(page, 'Доска').tap()
      await expect(column(page, 'Готово')).toBeInViewport({ ratio: 0.95 })
      if (width < 741) {
        const nav = page.getByRole('navigation', { name: 'Колонки' })
        await expect(nav.getByRole('button', { name: 'Готово' })).toHaveAttribute('aria-pressed', 'true')
        await nav.getByRole('button', { name: 'К выполнению' }).tap()
      } else if (width === 768) {
        const jump = button(page, 'Перейти к колонке')
        await expect(jump).toHaveAccessibleDescription('Готово')
        await jump.tap()
        await page.getByRole('option', { name: 'К выполнению' }).tap()
        await expect(column(page, 'К выполнению')).toBeInViewport({ ratio: 1 })
      }
    }
  })

  test(
    'Пустая колонка, состояние поиска и перезапуск поиска без потери вкладок · ' + colorScheme,
    async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      await page.setViewportSize({ width: 390, height: 844 })
      await connect(page, 'member-1')
      await button(page, 'Поиск по доске').tap()
      const search = page.getByPlaceholder('Поиск задач')
      await search.fill('ничего нет')
      await expect(page.locator('.empty-results')).toBeInViewport()
      await expect(page.locator('.lane-placeholder')).toHaveCount(0)
      await capture(page, 'search-empty-390-' + colorScheme)
      await search.fill('github')
      await expect(page.getByRole('option')).toHaveCount(1)
      await button(page, 'Показать на доске').tap()
      await expect(column(page, 'В работе')).toBeInViewport({ ratio: 0.98 })
      await expect(page.locator('[data-card]')).toHaveCount(1)
      await button(page, 'Сбросить').tap()
      await expect(button(page, 'Поиск по доске')).toBeFocused()
      await button(page, 'Выбрать доску').tap()
      await page.getByRole('option', { name: 'Идеи' }).tap()
      await page.getByRole('navigation', { name: 'Колонки' }).getByRole('button').last().tap()
      const add = column(page, 'Выбрано').getByRole('button', { name: 'Добавить задачу', exact: true })
      await expect(add).toBeInViewport({ ratio: 1 })
      await capture(page, 'empty-lane-390-' + colorScheme)
      await add.tap()
      await expect(button(page, 'Колонка')).toHaveAccessibleDescription('Выбрано')
      await button(page, 'Закрыть').tap()
      await expect(add).toBeFocused()
    }
  )

  test('Настольное и мобильное приглашение для нового участника · ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.route('**/api/workspace', async (route) => {
      const response = await route.fetch()
      const data: Workspace = await response.json()
      data.invites = [
        {
          id: 'sample',
          projectId: 'project-1',
          person: data.me,
          projectName: 'Команда разработки',
          role: 'editor',
        },
      ]
      await route.fulfill({ response, json: data })
    })
    await connect(page, 'member-5')
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: width === 320 ? 710 : 900 })
      const invites = button(page, 'Открыть приглашения')
      await expect(invites).toBeInViewport({ ratio: 1 })
      await capture(page, 'inbox-' + width + '-' + colorScheme)
      await invites.tap()
      await expect(button(page, 'Принять приглашение')).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('Escape')
      await expect(invites).toBeFocused()
    }
  })

  test('Пролистывание и клавиатура на доске с восемью колонками · ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await extraColumns(page)
    await page.setViewportSize({ width: 320, height: 710 })
    await connect(page, 'member-1')
    const tabs = page.getByRole('navigation', { name: 'Колонки' }).getByRole('button')
    for (const width of [320, 390, 740]) {
      await page.setViewportSize({ width, height: 820 })
      await tabs.first().press('End')
      await expect(tabs.last()).toBeFocused()
      await expect(tabs.last()).toHaveAttribute('aria-pressed', 'true')
      await expect(column(page, 'Архив')).toBeInViewport({ ratio: 0.95 })
      await expect(tabs.last()).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('ArrowLeft')
      await expect(tabs.nth(6)).toBeInViewport({ ratio: 1 })
      await expect(column(page, 'Измерение результатов')).toBeInViewport({ ratio: 0.95 })
      if (width === 320) await capture(page, 'tabs-long-' + colorScheme)
      await page.keyboard.press('Home')
      await expect(tabs.first()).toBeInViewport({ ratio: 1 })
      await expect(column(page, 'К выполнению')).toBeInViewport({ ratio: 0.95 })
    }
    const jump = button(page, 'Перейти к колонке')
    await page.setViewportSize({ width: 768, height: 820 })
    await expect(tabs).toHaveCount(0)
    await jump.tap()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(column(page, 'Архив')).toBeInViewport({ ratio: 1 })
    await jump.tap()
    await page.keyboard.press('Home')
    await page.keyboard.press('Enter')
    await expect(column(page, 'К выполнению')).toBeInViewport({ ratio: 1 })
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(jump).toHaveAccessibleDescription('К выполнению')
    await jump.click()
    const last = page.getByRole('option', { name: 'Архив' })
    await last.hover()
    await page.keyboard.press('End')
    await expect(last).toBeFocused()
    await capture(page, 'jump-1440-' + colorScheme)
    await page.keyboard.press('Escape')
    await expect(jump).toBeFocused()
    await expect(jump).toHaveAccessibleDescription('К выполнению')
    await jump.press('Enter')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(column(page, 'Архив')).toBeInViewport({ ratio: 1 })
    await expect(jump).toHaveAccessibleDescription('Архив')
    await capture(page, 'wide-' + colorScheme)
    await jump.tap()
    await page.keyboard.press('Tab')
    await expect(button(page, 'Фон доски')).toBeFocused()
    await jump.click()
    await page.locator('.board-tools').click({ position: { x: 550, y: 18 } })
    await expect(page.getByRole('listbox', { name: 'Перейти к колонке' })).toHaveCount(0)
    await expect(jump).toBeFocused()
    await jump.tap()
    await page.getByRole('option', { name: 'К выполнению' }).tap()
    await expect(column(page, 'К выполнению')).toBeInViewport({ ratio: 1 })
    await jump.click()
    await last.click()
    await expect(column(page, 'Архив')).toBeInViewport({ ratio: 1 })
    await button(page, 'Новая задача').click()
    await expect(page.locator('input[name=columnId]')).toHaveValue('extra-7')
  })
}

test('Доступ к обеим ссылкам входа с клавиатуры на телефоне и компьютере', async ({ page }) => {
  await page.route('**/api/session', (route) =>
    route.fulfill({ json: { mode: 'live', users: [], signedIn: false } })
  )
  await page.goto('/')
  const github = page.getByRole('link', { name: /GitHub/ })
  const yandex = page.getByRole('link', { name: /Яндекс ID/ })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [320, 600],
    ]) {
      await page.setViewportSize({ width, height })
      await expect(github).toBeInViewport({ ratio: 1 })
      await expect(yandex).toBeInViewport({ ratio: 1 })
      await github.focus()
      await page.keyboard.press('Tab')
      await expect(yandex).toBeFocused()
      await capture(page, 'providers-' + width + '-' + colorScheme)
    }
  }
})

test('Имя одиночного исполнителя видно даже на узкой карточке', async ({ page }) => {
  await connect(page, 'member-1')
  await page.evaluate(() => document.fonts.ready)
  const one = page.locator('[data-card="card-1"] .assignee-short')
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [1280, 720],
    [1024, 768],
    [390, 844],
    [320, 710],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(one).toBeInViewport({ ratio: 1 })
    await expect(one).toHaveText('Пэм')
    const footer = page.locator('[data-card="card-1"] .task-foot')
    expect(await footer.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientHeight <= 28)).toBe(
      true
    )
  }
})

test('При быстром переносе превью остаётся рядом с курсором и не закрывает место вставки', async ({
  page,
}) => {
  await connect(page, 'member-1')
  await page.evaluate(() => document.fonts.ready)
  const first = page.locator('[data-card="card-1"]')
  const last = column(page, 'Готово').locator('.card-list')
  for (const steps of [4, 10, 20]) {
    const source = (await first.boundingBox())!
    const dest = (await last.boundingBox())!
    const x = dest.x + dest.width / 2
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
    await page.mouse.down()
    await page.mouse.move(x, dest.y + 30, { steps })
    const overlay = page.locator('.dragged')
    const line = page.locator('.insert-line')
    await expect(last.locator('.insert-line')).toHaveCount(1)
    await expect(overlay).toBeInViewport({ ratio: 1 })
    await expect
      .poll(async () => {
        const rect = (await overlay.boundingBox())!
        return Math.abs(rect.x + rect.width / 2 - x)
      })
      .toBeLessThan(3)
    const preview = (await overlay.boundingBox())!
    const boundary = (await line.boundingBox())!
    expect(preview.y + preview.height < boundary.y || preview.y > boundary.y + boundary.height).toBe(true)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(first).toBeFocused()
    await expect(overlay).toHaveCount(0)
  }
})

for (const list of [false, true]) {
  const name = list ? 'В списке перенос прокручивает группы' : 'На доске перенос открывает дальние колонки'
  test(name + ' без дополнительных движений мыши', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 650 })
    if (!list) await extraColumns(page)
    await connect(page, 'member-1')
    if (list) await button(page, 'Список').click()
    const first = page.locator('[data-card="card-1"]')
    const track = page.locator('.lanes')
    const source = (await first.boundingBox())!
    const area = (await track.boundingBox())!
    const position = () => track.evaluate((e, vertical) => (vertical ? e.scrollTop : e.scrollLeft), list)
    const x = area.x + area.width / 2
    const y = area.y + area.height / 2
    await page.mouse.move(source.x + 60, source.y + 32)
    await page.mouse.down()
    // Два события мыши, затем держим указатель неподвижно у края.
    await page.mouse.move(list ? x : area.x + area.width - 14, list ? area.y + area.height - 14 : y, {
      steps: 2,
    })
    await expect(page.locator('.dragged')).toBeVisible()
    await expect.poll(position).toBeGreaterThan(300)
    await expect(column(page, list ? 'Готово' : 'Архив')).toBeInViewport({ ratio: 0.75 })
    await page.mouse.move(list ? x : area.x + 14, list ? area.y + 14 : y, { steps: 2 })
    await expect.poll(position).toBeLessThan(2)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(first).toBeFocused()
    await expect(page.locator('.dragged,.insert-line')).toHaveCount(0)
    await expect(column(page, 'К выполнению').locator('[data-card]').first()).toHaveAttribute(
      'data-card',
      'card-1'
    )
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  test('После поиска и смены ширины выбранная вкладка совпадает с видимыми задачами · ' + colorScheme, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme })
    await connect(page, 'member-1')
    const working = column(page, 'В работе')
    await page.keyboard.press('Control+k')
    await page.getByPlaceholder('Поиск задач').fill('Оформить экран входа')
    await button(page, 'Показать на доске').click()
    await expect(working).toHaveAttribute('data-current')
    await page.keyboard.press('Escape')
    await button(page, 'Список').click()
    await button(page, 'Доска').click()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(working).toBeInViewport({ ratio: 0.99 })
    await button(page, 'Открыть меню').tap()
    await button(page, 'Мои задачи').tap()
    const own = working.locator('[data-card]')
    await expect(own).toHaveCount(2)
    await expect(own.first()).toBeInViewport({ ratio: 1 })
    await capture(page, 'resized-390-' + colorScheme)
    const tabs = page.getByRole('navigation', { name: 'Колонки' }).getByRole('button')
    for (const index of [1, 3]) {
      await tabs.nth(index).tap()
      const current = page.locator('.lane').nth(index)
      for (const width of [844, 390, 768, 1440, 320]) {
        await page.setViewportSize({ width, height: width === 844 ? 390 : 810 })
        await expect(current).toBeInViewport({ ratio: 0.97 })
        await expect(current).toHaveAttribute('data-current')
        if (width < 741) await expect(tabs.nth(index)).toHaveAttribute('aria-pressed', 'true')
        else await expect(tabs).toHaveCount(0)
      }
    }
    await button(page, 'Новая задача').tap()
    await expect(page.locator('input[name=columnId]')).toHaveValue('done')
  })
}
