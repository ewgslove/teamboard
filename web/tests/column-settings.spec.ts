import { test, expect, type Page } from '@playwright/test'
import { action, boxCheck, button, capture, column, command, connect, fixture, option, settleSheet, workspace } from './helpers.ts'
import { columnColors, columnIcons, defaultColumnSettings } from '../shared/columnSettings.ts'

const name = (page: Page) => page.getByRole('textbox', { name: 'Название', exact: true })
const radio = (page: Page, text: string) => page.getByRole('radio', { name: text, exact: true })
const status = (page: Page) => button(page, 'Статус задач')
const settings = { icon: 'rocket', color: 'purple', status: 'done' } as const

// Каждая запись идёт в новый проект. Начальная доска остаётся прежней.
async function prepare(page: Page, title: string) {
  await connect(page, 'member-1')
  const projectId = (await command(page, { type: 'createProject', name: title })).id
  const boardId = (await command(page, { type: 'createBoard', projectId, name: title })).id
  const first = (await command(page, { type: 'createColumn', boardId, name: 'План' })).id
  await page.reload()
  await button(page, 'Выбрать проект').click()
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(title) }).click()
  await expect(page.locator('.board-heading')).toHaveText(title)
  const columns = async () => (await workspace(page)).projects.find((p) => p.id === projectId)!.boards[0].columns
  return { first, columns, boardId }
}

test('Свой значок, произвольное название, срок и независимое изменение статуса', async ({ page }) => {
  const { columns } = await prepare(page, 'Проверка оформления')
  await button(page, 'Добавить колонку').click()
  await expect(page.getByRole('radio')).toHaveCount(columnIcons.length + columnColors.length)
  await expect(button(page, 'Создать')).toBeDisabled()
  await name(page).fill('Релиз')
  await radio(page, 'Ракета').click()
  await radio(page, 'Фиолетовый').click()
  await status(page).press('ArrowDown')
  await expect(option(page, 'К выполнению')).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(status(page)).toBeFocused()
  await expect(radio(page, 'Ракета')).toBeChecked()
  await expect(radio(page, 'Фиолетовый')).toBeChecked()
  await button(page, 'Создать').click()
  const lane = column(page, 'Релиз')
  await expect(lane).toBeVisible()
  const saved = (await columns()).find((c) => c.name === 'Релиз')!
  expect(saved.settings).toEqual(settings)
  const fields = {
    title: 'Проверить дату релиза', description: '', labels: [], dueDate: '2021-08-03', assigneeIds: ['member-1'],
  }
  await command(page, { type: 'createCard', columnId: saved.id, fields })
  await page.reload()
  await expect(lane.locator('.lane-title')).toHaveAttribute('data-status', 'done')
  await expect(lane).toHaveAccessibleDescription('Статус задач — Готово')
  await expect(lane.locator('[data-column-color="purple"] [data-icon="rocket"]')).toBeVisible()
  await expect(lane.locator('time')).toBeVisible()
  await expect(lane.locator('time')).not.toHaveClass(/late/)
  await lane.locator('h2').dblclick()
  const quick = page.getByRole('textbox', { name: 'Название колонки' })
  await quick.fill('Запущено')
  await quick.press('Enter')
  await expect(column(page, 'Запущено')).toBeVisible()
  expect((await columns())[1].settings).toEqual(settings)
  await button(page, 'Список').click()
  await expect(column(page, 'Запущено').locator('[data-icon="rocket"]')).toBeVisible()
  await button(page, 'Настроить колонку «Запущено»').click()
  await action(page, 'Изменить колонку').click()
  await expect(radio(page, 'Ракета')).toBeChecked()
  await expect(radio(page, 'Фиолетовый')).toBeChecked()
  await expect(status(page)).toHaveAccessibleDescription('Готово')
  await name(page).fill('Готово')
  await status(page).click()
  await option(page, 'На проверке').click()
  await button(page, 'Сохранить').click()
  await expect(column(page, 'Готово')).toHaveAccessibleDescription('Статус задач — На проверке')
  await expect(column(page, 'Готово').locator('time')).toHaveClass(/late/)
  await button(page, 'Просрочено').click()
  await expect(button(page, fields.title)).toBeVisible()
  await button(page, 'Просрочено').click()
  await button(page, 'Поиск по доске').click()
  await expect(page.locator('.search-hit [data-column-color="purple"] [data-icon="rocket"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, fields.title).click()
  await expect(button(page, 'Переместить').locator('[data-icon="rocket"]')).toBeVisible()
  await button(page, 'Переместить').click()
  await expect(option(page, 'Готово').locator('[data-icon="rocket"]')).toBeVisible()
  await expect(option(page, 'Готово').locator('[data-icon="check"]')).toBeVisible()
  expect((await columns())[1].settings).toEqual({ ...settings, status: 'review' })
})

test('Конфликт настроек требует подтверждения и сохраняет чужой цвет', async ({ page }) => {
  const { columns, first } = await prepare(page, 'Общее редактирование')
  await button(page, 'Настроить колонку «План»').click()
  await action(page, 'Изменить колонку').click()
  await radio(page, 'Сердце').click()
  await command(page, {
    type: 'updateColumn', columnId: first, name: 'План', expectedName: 'План',
    settings: { ...defaultColumnSettings, color: 'pink' }, expectedSettings: defaultColumnSettings,
  })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('alert')).toContainText('Розовый')
  await expect(button(page, 'Сохранить')).toBeDisabled()
  await button(page, 'Продолжить со своим вариантом').click()
  await expect(radio(page, 'Розовый')).toBeChecked()
  await expect(radio(page, 'Сердце')).toBeChecked()
  expect((await columns())[0].settings?.icon).toBe('empty')
  await button(page, 'Сохранить').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await columns())[0].settings).toEqual({ ...defaultColumnSettings, color: 'pink', icon: 'heart' })
})

test('Повторная попытка после отказа сервера не меняет выбранные значения', async ({ page }) => {
  const { columns } = await prepare(page, 'Повтор настроек')
  await button(page, 'Настроить колонку «План»').click()
  await action(page, 'Изменить колонку').click()
  await radio(page, 'Молния').click()
  await page.route('**/api/changes', (route) => route.fulfill({ status: 503, json: { error: 'Ошибка' } }), { times: 1 })
  await button(page, 'Сохранить').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(radio(page, 'Молния')).toBeChecked()
  await button(page, 'Сохранить').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await columns())[0].settings?.icon).toBe('bolt')
})

test.describe('Колонки на сенсорном экране', () => {
  test.use({ hasTouch: true })

  test('Создание на телефоне, поворот экрана, двойное касание и редактирование', async ({ page }) => {
    const { boardId, columns } = await prepare(page, 'Мобильный проект')
    for (const label of ['Дела', 'Контроль', 'Отчёты']) {
      await command(page, { type: 'createColumn', boardId, name: label })
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await button(page, 'Настроить колонку «План»').tap()
    await action(page, 'Добавить колонку').tap()
    await name(page).fill('Публикация')
    await radio(page, 'Ракета').tap()
    await radio(page, 'Фиолетовый').tap()
    await status(page).tap()
    await option(page, 'Готово').tap()
    await button(page, 'Создать').tap()
    const tab = button(page, 'Публикация')
    await expect(tab).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.dock .column-jump [data-icon="rocket"]')).toBeVisible()
    await tab.tap()
    await tab.tap()
    await expect(name(page)).toHaveValue('Публикация')
    await expect(radio(page, 'Ракета')).toBeChecked()
    await expect(status(page)).toHaveAccessibleDescription('Готово')
    await radio(page, 'Бирюзовый').tap()
    await page.setViewportSize({ width: 844, height: 390 })
    await expect(radio(page, 'Бирюзовый')).toBeChecked()
    await button(page, 'Сохранить').tap()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect((await columns()).at(-1)?.settings).toEqual({ ...settings, color: 'cyan' })
  })

  for (const colorScheme of ['light', 'dark'] as const) {
    test('Статус, клавиатура и отмена · ' + colorScheme, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      await connect(page, 'member-1')
      for (const [width, height] of [[1440, 900], [390, 844], [320, 568], [844, 390]]) {
        await page.setViewportSize({ width, height })
        if (width <= 740) {
          const tabs = page.locator('.column-tabs')
          expect(await tabs.evaluate((n) => n.scrollWidth <= n.clientWidth + 1)).toBe(true)
          await button(page, 'Настроить колонку «К выполнению»').tap()
          await action(page, 'Добавить колонку').tap()
        } else await button(page, 'Добавить колонку').click()
        await settleSheet(page)
        await expect(name(page)).toBeFocused()
        await name(page).fill('Подготовка презентации проекта и обсуждение результатов')
        await page.keyboard.press('Tab')
        await expect(radio(page, 'Круг')).toBeFocused()
        await page.keyboard.press('ArrowRight')
        await expect(radio(page, 'Часы')).toBeChecked()
        await page.keyboard.press('Tab')
        await expect(radio(page, 'Серый')).toBeFocused()
        await page.keyboard.press('ArrowLeft')
        await expect(radio(page, 'Фиолетовый')).toBeChecked()
        await page.keyboard.press('ArrowRight')
        await expect(radio(page, 'Серый')).toBeChecked()
        await page.keyboard.press('Tab')
        const picker = status(page)
        await expect(picker).toBeFocused()
        await picker.press('ArrowDown')
        await expect(option(page, 'К выполнению')).toBeFocused()
        await boxCheck(page)
        if (height >= 568) {
          const menu = (await page.getByRole('listbox').boundingBox())!
          const anchor = (await picker.boundingBox())!
          expect(menu.y + menu.height).toBeLessThanOrEqual(anchor.y)
        }
        await page.keyboard.press('End')
        await expect(option(page, 'Готово')).toBeFocused()
        await capture(page, 'status-' + width + '-' + colorScheme)
        await page.keyboard.press('Escape')
        await expect(picker).toBeFocused()
        await expect(picker).toHaveAccessibleDescription('К выполнению')
        await picker.tap()
        await expect(page.getByRole('listbox')).toBeVisible()
        await page.keyboard.press('Tab')
        await expect(page.getByRole('listbox')).toHaveCount(0)
        await expect(button(page, 'Создать')).toBeFocused()
        await picker.tap()
        await name(page).tap()
        await expect(page.getByRole('listbox')).toHaveCount(0)
        await expect(name(page)).toBeFocused()
        await button(page, 'Закрыть').tap()
        await expect(page.getByRole('dialog')).toHaveCount(0)
      }
    })
  }
})

test('Утрата права изменения блокирует поля, сохраняя черновик названия', async ({ page }) => {
  let revoked = false
  await fixture(page, (data) => {
    if (revoked) data.projects[0].members.find((m) => m.id === data.me.id)!.role = 'viewer'
  })
  await connect(page, 'member-2')
  await button(page, 'Добавить колонку').click()
  await name(page).fill('Мой черновик')
  await radio(page, 'Звезда').click()
  revoked = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('alert')).toContainText('отозван')
  await expect(name(page)).toHaveValue('Мой черновик')
  await expect(name(page)).not.toBeEditable()
  await expect(radio(page, 'Звезда')).toBeDisabled()
  await expect(status(page)).toBeDisabled()
  await expect(button(page, 'Создать')).toBeDisabled()
})
