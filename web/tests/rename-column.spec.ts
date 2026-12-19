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

const title = (page: Page) => page.locator('[data-column="backlog"] .lane-title h2')
const inline = (page: Page) => page.getByRole('textbox', { name: 'Название колонки', exact: true })

test('Двойной щелчок, отмена и запись без смещения карточек', async ({ page, peer }) => {
  const writes: unknown[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/changes')) writes.push(req.postDataJSON().command)
  })
  const card = page.locator('[data-column="backlog"] .task').first()
  const before = await card.boundingBox()
  const label = await title(page).boundingBox()
  await title(page).click()
  await expect(inline(page)).toHaveCount(0)
  await title(page).dblclick()
  await expect(inline(page)).toBeFocused()
  const selection = await inline(page).evaluate((el: HTMLTextAreaElement) => [
    el.selectionStart, el.selectionEnd,
  ])
  expect(selection).toEqual([0, original.length])
  const edit = await inline(page).boundingBox()
  expect(edit!.x).toBe(label!.x)
  expect(edit!.y).toBe(label!.y)
  await expect(inline(page)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(inline(page)).toHaveCSS('border-style', 'none')
  expect(await card.boundingBox()).toEqual(before)
  await inline(page).fill(updated)
  await inline(page).press('Escape')
  await expect(title(page)).toHaveText(original)
  const menu = button(page, 'Настроить колонку «' + original + '»')
  await menu.press('F2')
  await inline(page).fill(updated)
  await button(page, 'Отменить переименование').click()
  await expect(menu).toBeFocused()
  await expect(title(page)).toHaveText(original)
  await title(page).dblclick()
  await inline(page).fill('   ')
  await inline(page).press('Enter')
  await expect(title(page)).toHaveText(original)
  expect(writes).toEqual([])
  await title(page).dblclick()
  await inline(page).fill('  ' + updated + '  ')
  await inline(page).press('Enter')
  await expect(title(page)).toHaveText(updated)
  await expect(title(peer)).toHaveText(updated)
  expect(await card.boundingBox()).toEqual(before)
  expect(writes).toEqual([{ ...rename, name: updated }])
})

test('Черновик переживает сетевую ошибку и повтор по галочке', async ({ page, peer }) => {
  let attempts = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/api/changes')) attempts++
  })
  await page.route('**/api/changes', (route) => route.abort(), { times: 1 })
  await button(page, 'Список').click()
  await title(page).dblclick()
  await inline(page).fill(updated)
  await button(page, 'Сохранить название').click()
  await expect(page.locator('.toast')).toContainText('связаться с сервером')
  await page.locator('[data-column="backlog"] .task').first().focus()
  await expect(inline(page)).toHaveValue(updated)
  expect(attempts).toBe(1)
  expect(await stored(page)).toBe(original)
  await button(page, 'Сохранить название').click()
  await expect(title(page)).toHaveText(updated)
  await expect(title(peer)).toHaveText(updated)
})

test('Второй редактор не перезаписывает новое название при конфликте', async ({ page, peer }) => {
  const prior = await workspace(peer)
  await peer.route('**/api/workspace', (r) => r.fulfill({ json: prior }))
  await title(peer).dblclick()
  await inline(peer).fill('Новая очередь')
  await command(page, { ...rename, name: updated })
  const result = peer.waitForResponse('**/api/changes')
  await inline(peer).press('Enter')
  expect((await result).status()).toBe(409)
  await expect(peer.getByRole('alert')).toContainText(updated)
  await expect(nameField(peer)).toHaveValue('Новая очередь')
  await peer.unroute('**/api/workspace')
  await expect(button(peer, 'Продолжить со своим вариантом')).toBeVisible()
  await expect(button(peer, 'Сохранить')).toBeDisabled()
  await peer.keyboard.press('Escape')
  expect(await stored(page)).toBe(updated)
})

test('Клик по другой карточке сохраняет название один раз и оставляет фокус в карточке', async ({ page, peer }) => {
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/changes')) writes.push(req.postDataJSON().command.type)
  })
  await title(page).dblclick()
  await inline(page).fill(updated)
  await page.locator('[data-column="doing"] .task').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(title(peer)).toHaveText(updated)
  await expect(page.locator('dialog :focus')).toHaveCount(1)
  expect(writes).toEqual(['renameColumn'])
})

test('Правка соседней колонки и Tab не оставляют два открытых поля', async ({ page, peer }) => {
  await title(page).dblclick()
  await inline(page).fill(updated)
  const next = page.locator('[data-column="doing"] .lane-title h2')
  await next.dblclick()
  await expect(title(peer)).toHaveText(updated)
  await expect(inline(page)).toHaveCount(1)
  await expect(inline(page)).toHaveValue('В работе')
  await expect(inline(page)).toBeFocused()
  await inline(page).press('Tab')
  await expect(button(page, 'Сохранить название')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(button(page, 'Отменить переименование')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(next).toBeVisible()
  await expect(page.locator('[data-column="doing"] .task').first()).toBeFocused()
})

test('Уже полученное переименование требует сравнить варианты до отправки', async ({ page, peer }) => {
  await title(peer).dblclick()
  await inline(peer).fill('Планы')
  const writes: string[] = []
  peer.on('request', (req) => {
    if (req.url().endsWith('/api/changes')) writes.push(req.url())
  })
  await command(page, { ...rename, name: updated })
  await expect(peer.locator('[data-column="backlog"]')).toHaveAccessibleName(updated)
  await inline(peer).press('Enter')
  await expect(nameField(peer)).toHaveValue('Планы')
  await expect(peer.getByRole('alert')).toContainText(updated)
  await expect(button(peer, 'Сохранить')).toBeDisabled()
  await button(peer, 'Продолжить со своим вариантом').click()
  expect(writes).toEqual([])
  await button(peer, 'Сохранить').click()
  await expect(title(page)).toHaveText('Планы')
  expect(writes).toHaveLength(1)
})

test('При смене ширины черновик остаётся в мобильном окне без записи', async ({ page, peer }) => {
  await title(page).dblclick()
  await inline(page).fill(updated)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(nameField(page)).toHaveValue(updated)
  await expect(nameField(page)).toBeFocused()
  await button(page, 'Закрыть').click()
  await expect(page.locator('.column-tabs button').first()).toHaveText(original)
  await expect(title(peer)).toHaveText(original)
  expect(await stored(page)).toBe(original)
})

base('Наблюдатель не может открыть быструю правку', async ({ page }) => {
  await connect(page, 'member-4')
  await title(page).dblclick()
  await expect(inline(page)).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

base.describe('Мобильная шапка', () => {
  base.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  base('Два касания одной вкладки работают и без события dblclick', async ({ page }) => {
    await connect(page, 'member-2')
    // На сенсорном экране WebKit отправляет два click без dblclick.
    await page.locator('.column-tabs').evaluate((row) => {
      row.addEventListener('dblclick', (e) => e.stopPropagation(), true)
      row.addEventListener('click', (e) => {
        Object.defineProperty(e, 'detail', { value: 1 })
        Object.defineProperty(e, 'pointerType', { value: 'mouse' })
      }, true)
    })
    const tabs = page.locator('.column-tabs button')
    await tabs.nth(1).tap()
    await tabs.first().tap()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await tabs.first().tap()
    await expect(nameField(page)).toHaveValue(original)
    await button(page, 'Закрыть').tap()
    await expect(tabs.first()).toBeFocused()
  })

  base('Enter и пробел выбирают вкладку, F2 открывает правку', async ({ page }) => {
    await connect(page, 'member-2')
    const tab = page.locator('.column-tabs button').first()
    await tab.press('Enter')
    await tab.press('Space')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await tab.press('F2')
    await expect(nameField(page)).toHaveValue(original)
    await nameField(page).press('Escape')
    await expect(tab).toBeFocused()
  })

  base('Двойное касание вкладки открывает переименование, одиночное переключает колонку', async ({ page }) => {
    await connect(page, 'member-2')
    const tab = page.locator('.column-tabs button').nth(1)
    await tab.tap()
    await expect(tab).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await tab.tap()
    await expect(nameField(page)).toHaveValue('В работе')
    await nameField(page).fill('Планы')
    await button(page, 'Закрыть').tap()
    await expect(tab).toHaveText('В работе')
    await expect(tab).toBeFocused()
  })
})
