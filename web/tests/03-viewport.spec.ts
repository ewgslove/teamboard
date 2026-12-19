import { test, expect, type Locator, type Page } from '@playwright/test'
import { button, capture, connect } from './helpers.ts'
import { mkdir } from 'node:fs/promises'

test.use({ hasTouch: true })

// Настольные браузеры Playwright не показывают системную клавиатуру.
// В тесте меняются только её последствия для VisualViewport.
async function viewport(page: Page, height: number, offsetTop: number, scale = 1) {
  await page.evaluate(
    ({ height, offsetTop, scale }) => {
      const view = window.visualViewport!
      Object.defineProperties(view, {
        height: { configurable: true, value: height },
        offsetTop: { configurable: true, value: offsetTop },
        scale: { configurable: true, value: scale },
      })
      view.dispatchEvent(new Event('resize'))
    },
    { height, offsetTop, scale }
  )
}
async function inside(control: Locator, top: number, height: number) {
  await expect
    .poll(() =>
      control.evaluate(
        (node, { top, height }) => {
          const rect = node.getBoundingClientRect()
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
          return rect.top >= top - 1 && rect.bottom <= top + height + 1 && node.contains(hit)
        },
        { top, height }
      )
    )
    .toBe(true)
}

for (const scheme of ['light', 'dark'] as const) {
  test(
    'Имитация экранной клавиатуры. Фокус, кнопка сохранения и возврат высоты · ' + scheme,
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await connect(page, 'member-1')
      for (const [width, height, visible, top] of [
        [320, 710, 310, 36],
        [390, 844, 401, 0],
      ]) {
        await page.setViewportSize({ width, height })
        await button(page, 'Новая задача').tap()
        const title = page.getByPlaceholder('Название задачи')
        const tag = page.getByPlaceholder('Добавить метку')
        const save = button(page, 'Создать задачу')
        const sheet = page.getByRole('dialog')
        await title.fill('Проверить авторизацию')
        await viewport(page, visible, top)
        await inside(title, top, visible)
        await inside(save, top, visible)
        await tag.focus()
        await tag.fill('Сессии')
        await viewport(page, visible - 18, top + 8)
        await inside(tag, top + 8, visible - 18)
        await inside(save, top + 8, visible - 18)
        await expect(tag).toBeFocused()
        if (process.env.EVIDENCE_DIR) {
          await mkdir(process.env.EVIDENCE_DIR, { recursive: true })
          await page.screenshot({
            path: process.env.EVIDENCE_DIR + '/keyboard-' + width + '-' + scheme + '.png',
            animations: 'disabled',
            clip: { x: 0, y: top + 8, width, height: visible - 18 },
          })
        }
        await viewport(page, 196, top)
        await inside(tag, top, 196)
        await viewport(page, visible, top, 1.5)
        await expect(sheet).not.toHaveAttribute('data-keyboard', /./)
        await viewport(page, height, 0)
        await inside(save, 0, height)
        await expect(title).toHaveValue('Проверить авторизацию')
        await expect(tag).toHaveValue('Сессии')
        await button(page, 'Закрыть').tap()
        await button(page, 'Закрыть без сохранения').tap()
      }
    }
  )
}

for (const scheme of ['light', 'dark'] as const) {
  test('Поиск над экранной клавиатурой и возврат к списку · ' + scheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await connect(page, 'member-1')
    for (const [width, height, visible, top] of [
      [320, 710, 310, 36],
      [390, 844, 401, 0],
    ]) {
      await page.setViewportSize({ width, height })
      // Дожидаемся смены навигации после первого перехода с широкой версии.
      await page.locator('.mobile-tools').getByRole('button', { name: 'Поиск по доске' }).tap()
      const field = page.getByRole('combobox', { name: 'Поиск задач' })
      await viewport(page, visible, top)
      await inside(field, top, visible)
      await field.fill('Саша')
      await field.press('Control+End')
      const last = page.getByRole('option', { selected: true })
      await expect(last).toContainText('Подготовить стенд')
      await inside(last, top, visible)
      await inside(button(page, 'Показать на доске'), top, visible)
      await capture(page, 'find-keyboard-' + width + '-' + scheme)
      await button(page, 'Очистить поиск').tap()
      await expect(field).toBeFocused()
      await viewport(page, height, 0)
      await expect(page.locator('.board-search')).not.toHaveAttribute('data-keyboard', 'open')
      await button(page, 'Отмена').tap()
      await expect(button(page, 'Поиск по доске')).toBeFocused()
    }
  })
}
