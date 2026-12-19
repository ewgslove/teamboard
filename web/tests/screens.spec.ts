import { test, expect } from '@playwright/test'
import { action, button, capture, column, connect } from './helpers.ts'

for (const theme of ['light', 'dark'] as const) {
  test('Первый проект, доска и колонка с телефона · ' + theme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: 390, height: 844 })
    await connect(page, 'member-1')
    const name = page.getByRole('textbox', { name: 'Название', exact: true })
    const dialog = page.getByRole('dialog')
    const shot = async (key: string) => {
      await page.mouse.move(1, 1)
      for (const [width, height] of [
        [1440, 900],
        [320, 640],
        [390, 844],
      ]) {
        await page.setViewportSize({ width, height })
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
        if (await dialog.count()) {
          await expect(dialog).toBeInViewport({ ratio: 0.99 })
          await expect(name).toBeInViewport({ ratio: 1 })
          await expect(dialog.getByRole('button', { name: /^Создать$|^Сохранить$/ })).toBeInViewport({
            ratio: 1,
          })
        }
        await capture(page, key + '-' + width + '-' + theme)
      }
    }
    const create = async (label: string, key: string) => {
      await expect(button(page, 'Создать')).toBeDisabled()
      await name.fill(label)
      await shot(key)
      await button(page, 'Создать').click()
      await expect(dialog).toHaveCount(0)
    }
    await button(page, 'Открыть меню').click()
    await page.locator('.workspace-button').click()
    await button(page, 'Новый проект').click()
    await create('Курсовой проект', 'project-create')
    await expect(button(page, 'Создать доску')).toBeVisible()
    await expect(page.locator('.context')).not.toContainText('Курсовой проект')
    await shot('project-empty')
    await button(page, 'Создать доску').click()
    await create('Подготовка к защите', 'board-create')
    await expect(button(page, 'Добавить колонку')).toBeVisible()
    await expect(button(page, 'Фильтры')).toHaveCount(0)
    await shot('board-empty')
    await button(page, 'Добавить колонку').click()
    await create('План', 'column-create')
    await expect(column(page, 'План')).toBeVisible()
    await expect(button(page, 'Перейти к колонке')).toHaveCount(0)
    await button(page, 'Настроить колонку «План»').click()
    await action(page, 'Переименовать колонку').click()
    await name.fill('Первый этап')
    await shot('column-rename')
    await button(page, 'Сохранить').click()
    await expect(column(page, 'Первый этап')).toBeVisible()
    await page.reload()
    await expect(column(page, 'Первый этап')).toBeVisible()
  })
}
