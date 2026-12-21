import { test, expect, type Locator } from '@playwright/test'
import { boxCheck, button, connect, fixture } from './helpers.ts'

async function settle(control: Locator) {
  await control.evaluate(async (node) => {
    await Promise.allSettled(node.getAnimations({ subtree: true }).map((a) => a.finished))
  })
}

async function hoverPill(control: Locator) {
  const box = (await control.boundingBox())!
  await control.hover()
  await settle(control)
  await expect(control).toHaveCSS('text-decoration-line', 'none')
  await expect(control).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  expect(await control.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius))).toBeGreaterThanOrEqual(
    box.height / 2
  )
  expect(await control.boundingBox()).toEqual(box)
}

for (const colorScheme of ['light', 'dark'] as const) {
  test('Шапка и нажатие кнопок без сдвига меню · ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await connect(page, 'member-1')
    const context = page.locator('.board-name .context')
    const heading = page.locator('.board-heading')
    await expect(context).toHaveText('Команда разработки')
    await expect(page.locator('.profile small')).toHaveText('Мой аккаунт')
    const top = (await heading.boundingBox())!.y
    for (const name of ['Скрыть меню', 'Открыть меню']) {
      await button(page, name).click()
      await expect(context).toBeVisible()
      expect((await heading.boundingBox())!.y).toBe(top)
    }

    const filters = button(page, 'Фильтры')
    await filters.hover()
    const before = await filters.boundingBox()
    const icon = filters.locator('.glyph')
    await page.mouse.down()
    await expect(icon).not.toHaveCSS('scale', 'none')
    expect(await filters.boundingBox()).toEqual(before)
    await page.mouse.up()
    await expect(page.getByRole('listbox', { name: 'Фильтры' })).toBeVisible()
    await boxCheck(page)
    const popup = await page.locator('.popup').boundingBox()
    await settle(filters)
    expect(await page.locator('.popup').boundingBox()).toEqual(popup)
    await page.keyboard.press('Escape')

    const column = button(page, 'Добавить колонку')
    await column.hover()
    await page.mouse.down()
    await expect(column).not.toHaveCSS('scale', 'none')
    await page.mouse.up()
    await button(page, 'Закрыть').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await column.hover()
    await page.mouse.down()
    await expect(column).toHaveCSS('scale', 'none')
    await page.mouse.up()
  })

  test('Отмена и отказ от приглашения без подчёркивания · ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await fixture(page, (data) => {
      data.invites = [{
        id: 'preview', projectId: 'other', projectName: 'Новый проект', person: data.me, role: 'editor',
      }]
    })
    await connect(page, 'member-1')
    await button(page, 'Поиск по доске').click()
    const cancel = button(page, 'Отмена')
    await hoverPill(cancel)
    await cancel.click()
    await button(page, 'Приглашения').click()
    const accept = button(page, 'Принять приглашение')
    const reject = button(page, 'Отклонить')
    await settle(page.locator('.sheet-inner'))
    await hoverPill(reject)
    const top = (await accept.boundingBox())!
    const bottom = (await reject.boundingBox())!
    expect(bottom.width).toBe(top.width)
    expect(bottom.height).toBe(top.height)
    expect(bottom.y - top.y - top.height).toBeCloseTo(10)
    await page.mouse.down()
    await expect(reject).not.toHaveCSS('scale', 'none')
    await page.mouse.move(1, 1)
    await page.mouse.up()
    await expect(reject).toBeVisible()
  })
}
