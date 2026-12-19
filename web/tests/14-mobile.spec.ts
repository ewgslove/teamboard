import { expect, test, type Locator, type Page } from '@playwright/test'
import { boxCheck, button, capture, connect, settleSheet } from './helpers.ts'

test.use({ hasTouch: true })

async function openTask(page: Page, input: 'tap' | 'click' = 'tap') {
  await button(page, 'Новая задача')[input]()
  await settleSheet(page)
  return page.locator('.task-sheet .sheet-inner')
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [width, height] of [
    [320, 568],
    [411, 981],
  ]) {
    const size = width + 'x' + height + '-' + colorScheme
    test('Мобильная панель у левого края и форма по содержимому · ' + size, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await connect(page, 'member-1')
      await page.evaluate(() => document.fonts.ready)
      const board = page.locator('.board-main')
      const start = await board.boundingBox()
      const trigger = button(page, 'Открыть меню')
      await trigger.tap()
      const panel = page.getByRole('dialog', { name: 'Навигация' })
      await expect(button(page, 'Скрыть меню')).toBeFocused()
      await panel.evaluate(async (el) => {
        await Promise.allSettled(el.getAnimations().map((a) => a.finished))
      })
      const box = (await panel.boundingBox())!
      expect(box).toEqual({ x: 0, y: 0, width: Math.min(336, width - 44), height })
      for (const corner of ['top', 'bottom']) {
        await expect(panel).toHaveCSS('border-' + corner + '-left-radius', '0px')
        await expect(panel).toHaveCSS('border-' + corner + '-right-radius', '28px')
      }
      const controls = panel.locator(
        '.panel-toggle,.workspace-button > .glyph,.nav-row small,.section-title .tool,button.section-title .glyph,.account-row > .tool'
      )
      const centers = await controls.evaluateAll((nodes) =>
        nodes.map((el) => {
          const rect = el.getBoundingClientRect()
          return rect.left + rect.width / 2
        })
      )
      expect(centers.length).toBeGreaterThanOrEqual(6)
      for (const x of centers) expect(x).toBeCloseTo(box.width - 38, 0)
      await expect(panel.locator('.profile')).toBeInViewport({ ratio: 1 })
      await expect(page.locator('.dock')).toHaveCSS('opacity', '0')
      expect(await board.boundingBox()).toEqual(start)
      await capture(page, 'mobile-menu-' + size)
      await page.touchscreen.tap(width - 16, height / 2)
      await expect(panel).toBeHidden()
      await expect(trigger).toBeFocused()
      expect(await board.boundingBox()).toEqual(start)

      const sheet = await openTask(page)
      const form = (await sheet.boundingBox())!
      expect(form.x).toBe(0)
      expect(form.y + form.height).toBe(height)
      const create = button(page, 'Создать задачу')
      const file = page.locator('.files-group')
      await expect(file).toBeInViewport({ ratio: 1 })
      await expect(create).toBeInViewport({ ratio: 1 })
      const row = (await file.boundingBox())!
      const footer = (await create.boundingBox())!
      expect(footer.y - row.y - row.height).toBe(height < 650 ? 12 : 24)
      await capture(page, 'mobile-task-' + size)
      const date = page.getByLabel('Срок', { exact: true })
      await expect(date).toHaveAttribute('placeholder', 'Без срока')
      await date.tap()
      await expect(date).toHaveAttribute('placeholder', 'ДД.ММ.ГГГГ')
      const calendar = button(page, 'Календарь')
      await calendar.tap()
      await expect(calendar).toHaveAttribute('aria-expanded', 'true')
      await expect(calendar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await page.keyboard.press('Escape')
      await expect(calendar).toBeFocused()
      await page
        .getByPlaceholder('Название задачи')
        .fill('Согласовать план запуска проекта со всеми участниками команды')
      await page.getByPlaceholder('Описание').fill('Собрать предложения и выбрать дату показа')
      const picker = button(page, 'Выбрать метки')
      await picker.tap()
      await boxCheck(page)
      for (const name of ['Web', 'Ядро'])
        await page.getByRole('menuitemcheckbox', { name, exact: true }).tap()
      await picker.tap()
      await expect(page.locator('.labels-input .label')).toHaveCount(2)
      await expect(page.locator('.labels-input')).toBeInViewport({ ratio: 1 })
      await expect(create).toBeInViewport({ ratio: 1 })
      await capture(page, 'mobile-filled-' + size)
      await button(page, 'Закрыть').tap()
      await button(page, 'Вернуться к задаче').tap()
      await expect(page.getByRole('dialog')).toHaveCount(1)
      await expect(page.getByPlaceholder('Название задачи')).toHaveValue(/^Согласовать/)
      await button(page, 'Закрыть').tap()
      await button(page, 'Закрыть без сохранения').tap()
      await expect(sheet).toBeHidden()
      await expect(button(page, 'Новая задача')).toBeFocused()
    })
  }
  test('Поиск сохраняет высоту списка участников · ' + colorScheme, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme })
    await connect(page, 'member-1')
    await button(page, 'Открыть меню').tap()
    await button(page, 'Участники').tap()
    await settleSheet(page)
    const panel = page.locator('.team-sheet .sheet-inner')
    const bounds = await panel.boundingBox()
    const field = page.getByLabel('Найти участника')
    await field.fill('Саша')
    await expect(page.locator('.person-row')).toHaveCount(1)
    expect(await panel.boundingBox()).toEqual(bounds)
    await button(page, 'Роль — Саша Власова').tap()
    await boxCheck(page)
    await capture(page, 'mobile-role-' + colorScheme)
    await page.keyboard.press('Escape')
    await field.fill('нет имени')
    await expect(page.getByText(/Никого не нашли/)).toBeVisible()
    expect(await panel.boundingBox()).toEqual(bounds)
    await button(page, 'Закрыть').tap()
    await expect(button(page, 'Открыть меню')).toBeFocused()
  })
}

test('Панель задачи едет от нижней границы, закрывается из текущего положения', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await connect(page, 'member-1')
  await page.evaluate(() => document.fonts.ready)
  const task = button(page, 'Новая задача')
  const positions = await task.evaluate(async (trigger: HTMLButtonElement) => {
    trigger.click()
    await new Promise(requestAnimationFrame)
    const panel = document.querySelector<HTMLElement>('.sheet-inner')!
    const top = () => panel.getBoundingClientRect().top
    const target = panel.closest('dialog')!.getBoundingClientRect().top
    const [opening] = panel.getAnimations()
    opening.pause()
    await opening.ready
    opening.currentTime = 0
    const start = top()
    opening.currentTime = 70
    const middle = top()
    panel.querySelector<HTMLButtonElement>('.sheet-close')!.click()
    const exit = panel.getAnimations().find((a) => a !== opening)!
    exit.pause()
    await exit.ready
    exit.currentTime = 0
    const reverse = top()
    exit.currentTime = 175
    const end = top()
    exit.finish()
    return { start, middle, target, reverse, end }
  })
  expect(positions.start).toBeGreaterThanOrEqual(844)
  expect(positions.middle).toBeGreaterThan(positions.target)
  expect(positions.middle).toBeLessThan(positions.start)
  expect(positions.reverse).toBeCloseTo(positions.middle, 0)
  expect(positions.end).toBeGreaterThan(positions.reverse)
  await expect(task).toBeFocused()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await task.tap()
  const sheet = page.locator('.sheet-inner')
  expect(await sheet.evaluate((node) => node.getAnimations().length)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(task).toBeFocused()
})

test('Быстрый выбор колонки с клавиатуры во время открытия формы', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await connect(page, 'member-1')
  // Фиксируем начало движения, чтобы скорость машины не влияла на проверку.
  await button(page, 'Новая задача').evaluate(async (trigger: HTMLButtonElement) => {
    trigger.click()
    await new Promise(requestAnimationFrame)
    const [opening] = document.querySelector('.task-sheet .sheet-inner')!.getAnimations()
    opening.pause()
    await opening.ready
    opening.currentTime = 20
  })
  const field = button(page, 'Колонка')
  const value = page.locator('input[name=columnId]')
  const before = await value.inputValue()
  await field.press('ArrowDown')
  await expect(page.getByRole('option', { selected: true })).toBeFocused()
  await boxCheck(page)
  await page.keyboard.press('End')
  await page.keyboard.press('Escape')
  await expect(field).toBeFocused()
  await expect(value).toHaveValue(before)
  await expect(field).toBeInViewport({ ratio: 1 })
})

test.describe('Перемещение мышью', () => {
  test.use({ hasTouch: false })
  test('Короткий жест возвращает шапку, длинный закрывает только чистую форму', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await connect(page, 'member-1')
    const sheet = await openTask(page, 'click')
    const original = (await sheet.boundingBox())!
    async function pull(distance: number) {
      await page.mouse.move(165, original.y + 10)
      await page.mouse.down()
      await page.mouse.move(165, original.y + 10 + distance, { steps: 5 })
      expect((await sheet.boundingBox())!.y).toBeCloseTo(original.y + distance, 0)
      await page.mouse.up()
    }
    await pull(32)
    await settleSheet(page)
    expect(await sheet.boundingBox()).toEqual(original)
    await pull(130)
    await expect(sheet).toBeHidden()
    await openTask(page, 'click')
    const title = page.getByPlaceholder('Название задачи')
    await title.fill('Проверить свайп')
    await pull(130)
    await expect(page.getByRole('dialog')).toHaveCount(2)
    await button(page, 'Вернуться к задаче').click()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await expect(title).toHaveValue('Проверить свайп')
    expect(await sheet.boundingBox()).toEqual(original)
    await page.keyboard.press('Escape')
    await button(page, 'Закрыть без сохранения').click()
    await expect(sheet).toBeHidden()
  })
})

test('Касание шапки, отмена системой и вертикальная прокрутка внутри формы', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Для пути касания и отмены нужен Chromium CDP')
  await page.setViewportSize({ width: 390, height: 720 })
  await connect(page, 'member-1')
  const sheet = await openTask(page)
  const top = (await sheet.boundingBox())!.y
  const cdp = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', y?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: y === undefined ? [] : [{ x: 160, y, id: 1, radiusX: 2, radiusY: 2 }],
    })
  await send('touchStart', top + 13)
  await send('touchMove', top + 43)
  await send('touchMove', top + 143)
  await expect.poll(async () => (await sheet.boundingBox())!.y).toBeCloseTo(top + 130, 0)
  await capture(page, 'mobile-pull')
  await send('touchCancel')
  await settleSheet(page)
  expect((await sheet.boundingBox())!.y).toBe(top)
  await send('touchStart', top + 16)
  await send('touchMove', top + 65)
  await send('touchMove', top + 150)
  await send('touchEnd')
  await expect(sheet).toBeHidden()
  await page.setViewportSize({ width: 320, height: 480 })
  await openTask(page)
  const body = sheet.locator('.sheet-body')
  await send('touchStart', 320)
  await send('touchMove', 290)
  await send('touchMove', 220)
  await send('touchEnd')
  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(10)
  await expect(sheet).toBeVisible()
  await expect(button(page, 'Создать задачу')).toBeInViewport({ ratio: 1 })
})

async function pauseExit(page: Page, panel: Locator) {
  // Остановим выход посередине, чтобы последовательность клавиш
  // попадала в одни и те же 210 мс на разных браузерах и компьютерах.
  await panel.evaluate((dialog) => {
    const observer = new MutationObserver(() => {
      if (!dialog.hasAttribute('data-closing')) return
      observer.disconnect()
      const motion = dialog.querySelector('.sheet-inner')!.getAnimations()[0]
      motion.pause()
      motion.currentTime = 100
    })
    observer.observe(dialog, { attributes: true, attributeFilter: ['data-closing'] })
  })
  await page.keyboard.press('Escape')
  await expect(panel).toHaveAttribute('data-closing', '')
  await expect(panel.locator('.sheet-inner')).toHaveJSProperty('inert', true)
}

test('После отмены подтверждения быстрые Tab и Enter не удаляют черновик', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await connect(page, 'member-1')
  await openTask(page)
  const title = page.getByPlaceholder('Название задачи')
  await title.fill('Проверить срок')
  await page.keyboard.press('Escape')
  const ask = page.locator('.confirm-task')
  await expect(ask).toBeVisible()
  await settleSheet(page)
  await pauseExit(page, ask)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await ask.evaluate((dialog) => dialog.querySelector('.sheet-inner')!.getAnimations()[0].finish())
  await expect(ask).toBeHidden()
  await expect(title).toHaveValue('Проверить срок')
  await button(page, 'Закрыть').tap()
  await button(page, 'Закрыть без сохранения').tap()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('Enter во время закрытия не сохраняет карточку', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await connect(page, 'member-1')
  await page.locator('[data-card="card-3"]').tap()
  await settleSheet(page)
  const title = page.getByPlaceholder('Название задачи')
  await title.focus()
  const original = await title.inputValue()
  const dialog = page.locator('.task-sheet')
  await dialog.evaluate((node) => {
    node.addEventListener(
      'submit',
      (event) => {
        event.preventDefault()
        event.stopPropagation()
        node.setAttribute('data-submit', '')
      },
      true
    )
  })
  await pauseExit(page, dialog)
  await expect(title).not.toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('x')
  await expect(dialog).not.toHaveAttribute('data-submit', '')
  await expect(title).toHaveValue(original)
  await dialog.evaluate((node) => node.querySelector('.sheet-inner')!.getAnimations()[0].finish())
  await expect(dialog).toBeHidden()
})
