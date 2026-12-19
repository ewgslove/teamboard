import { expect, test as base, type Page } from '@playwright/test'
import { action, button, capture, command, connect, secondary, workspace } from './helpers.ts'

const original = 'К выполнению'
const updated = 'В очереди'
const rename = { type: 'renameColumn' as const, columnId: 'backlog', expectedName: original }
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Название', exact: true })
const stored = async (page: Page) =>
  (await workspace(page)).projects[0].boards[0].columns.find((c) => c.id === rename.columnId)!.name

// Два браузера с разными участниками и экземплярами Web. Возвращаем название общей демоколонки.
const test = base.extend<{ peer: Page }>({
  peer: async ({ page, browser }, use) => {
    const peer = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    try {
      await connect(page, 'member-1')
      await connect(peer, 'member-2', secondary)
      await use(peer)
    } finally {
      await peer.close()
      const current = await stored(page)
      if (current !== original) await command(page, { ...rename, expectedName: current, name: original })
    }
  },
})

async function openRename(page: Page) {
  await button(page, 'Настроить колонку «' + original + '»').click()
  await action(page, 'Переименовать колонку').click()
  await expect(nameField(page)).toHaveValue(original)
}

test('Открытая форма без правок не отменяет чужое переименование', async ({ page, peer }) => {
  await openRename(page)
  await openRename(peer)
  const writes: string[] = []
  peer.on('request', (req) => {
    if (req.url().endsWith('/api/changes')) writes.push(req.url())
  })
  await expect(button(peer, 'Сохранить')).toBeDisabled()
  await nameField(page).fill(updated)
  await nameField(page).press('Enter')
  await expect(peer.getByRole('alert')).toContainText(updated)
  await expect(button(peer, 'Сохранить')).toBeDisabled()
  await nameField(peer).press('Enter')
  await button(peer, 'Взять текущее название').click()
  await expect(nameField(peer)).toBeFocused()
  await expect(nameField(peer)).toHaveValue(updated)
  await nameField(peer).fill(' ' + updated + ' ')
  await expect(button(peer, 'Сохранить')).toBeDisabled()
  await nameField(peer).press('Enter')
  await button(peer, 'Закрыть').click()
  await expect(peer.getByRole('dialog')).toHaveCount(0)
  expect(writes).toEqual([])
  expect(await stored(page)).toBe(updated)
})

test('При конфликте до опроса сохраняется черновик, замена требует подтверждения', async ({ page, peer }) => {
  const snapshot = await workspace(peer)
  await peer.route('**/api/workspace', (route) => route.fulfill({ json: snapshot }))
  await openRename(peer)
  const draft = 'На этой неделе'
  await nameField(peer).fill(draft)
  await command(page, { ...rename, name: updated })
  const response = peer.waitForResponse('**/api/changes')
  await button(peer, 'Сохранить').click()
  expect((await response).status()).toBe(409)
  await expect(peer.getByRole('alert')).toContainText(updated)
  await peer.unroute('**/api/workspace')
  const confirm = button(peer, 'Продолжить со своим вариантом')
  await expect(confirm).toBeVisible()
  await expect(nameField(peer)).toHaveValue(draft)
  await expect(button(peer, 'Сохранить')).toBeDisabled()
  await nameField(peer).press('Enter')
  for (const width of [1440, 390]) {
    await peer.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await peer.emulateMedia({ colorScheme })
      await expect(peer.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(confirm).toBeInViewport({ ratio: 1 })
      await nameField(peer).focus()
      await expect(nameField(peer)).toHaveCSS('outline-style', 'solid')
      const clearance = await nameField(peer).evaluate((input) => {
        const style = getComputedStyle(input)
        const space = input.getBoundingClientRect().top - input.closest('.sheet-body')!.getBoundingClientRect().top
        return space - parseFloat(style.outlineOffset) - parseFloat(style.outlineWidth)
      })
      expect(clearance).toBeGreaterThanOrEqual(0)
      await capture(peer, 'rename-conflict-' + width + '-' + colorScheme)
    }
  }
  await confirm.press('Enter')
  await expect(nameField(peer)).toBeFocused()
  await expect(nameField(peer)).toHaveValue(draft)
  expect(await stored(page)).toBe(updated)
  await nameField(peer).press('Enter')
  await expect(peer.getByRole('dialog')).toHaveCount(0)
  expect(await stored(page)).toBe(draft)
})
