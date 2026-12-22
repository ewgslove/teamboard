import { test, expect } from '@playwright/test'
import { button, capture, connect, primary, secondary } from './helpers.ts'

test('Доска, тёмная тема, поиск, фильтры и снимки реальных состояний', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  let release!: () => void
  const pause = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/api/session',
    async (route) => {
      await pause
      await route.continue()
    },
    { times: 1 }
  )
  await page.goto('/')
  await expect(page.getByText('Открываем доску…')).toBeVisible()
  await capture(page, 'loading')
  release()
  await expect(page.locator('[data-card="card-1"]')).toBeVisible()
  await expect(page).toHaveTitle('Первая версия · Tandem')
  await expect(page.locator('.task')).toHaveCount(13)
  await expect(page.locator('[data-card="card-12"]')).toContainText('Подготовить стенд для показа')
  await expect(page.locator('.workspace')).not.toContainText(/демо|demo|учебная команда/i)
  await expect(page.locator('.cover')).toHaveCount(2)
  await expect
    .poll(() =>
      page.evaluate(() => Array.from(document.images).every((i) => i.complete && i.naturalWidth > 0))
    )
    .toBe(true)
  for (const dark of [false, true]) {
    if (dark) await button(page, 'Тёмная тема').click()
    const brand = page.locator('.brand')
    await expect(brand).toBeVisible()
    await expect(brand).toHaveText('Tandem')
    await expect(brand.locator('[data-icon="teamboard"]')).toHaveCSS(
      'background-color',
      dark ? 'rgb(255, 255, 255)' : 'rgb(0, 139, 255)'
    )
    await expect(page.locator('link[rel=icon]')).toHaveAttribute(
      'href',
      '/icons/teamboard.svg#' + (dark ? 'dark' : 'light')
    )
    await page.mouse.move(1, 1)
    for (const [width, height] of [
      [1440, 900],
      [1280, 800],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [320, 760],
    ]) {
      await page.setViewportSize({ width, height })
      await capture(page, (dark ? 'dark-' : 'board-') + width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
  }
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await button(page, 'Светлая тема').click()
  await button(page, 'Поиск по доске').click()
  await page.getByPlaceholder('Поиск задач').fill('GitHub')
  await expect(page.getByRole('option')).toHaveCount(1)
  await button(page, 'Показать на доске').click()
  await expect(page.locator('.task')).toHaveCount(1)
  await button(page, 'Сбросить').click()
  await button(page, 'Фильтры').click()
  await page.getByRole('option', { name: 'Без исполнителя' }).click()
  await expect(page.locator('.task')).toHaveCount(1)
  await button(page, 'Сбросить').click()
  await button(page, 'Идеи').click()
  await capture(page, 'empty-column')
  await button(page, 'Первая версия').click()
  const source = (await page.locator('[data-card=card-1]').boundingBox())!
  const second = (await page.locator('[data-column=doing] [data-card]').nth(1).boundingBox())!
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
  await page.mouse.down()
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 4, { steps: 20 })
  await expect(page.locator('.drop-zone')).toHaveAttribute('data-column', 'doing')
  await expect(page.locator('.insert-line')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.dragged')).toBeVisible()
  const line = (await page.locator('.insert-line').boundingBox())!
  const preview = (await page.locator('.dragged').boundingBox())!
  expect(preview.y + preview.height < line.y || preview.y > line.y + line.height).toBe(true)
  await capture(page, 'drag')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.locator('.dragged')).toHaveCount(0)
  await expect(page.locator('.toast')).toHaveText('Перенос отменён')
  await expect(page.locator('[data-card="card-1"]')).toBeFocused()
  // dnd-kit ещё 50 мс подавляет click, возникающий при отпускании кнопки мыши.
  await page.waitForTimeout(70)
  await button(page, 'Скрыть меню').click()
  await expect(page.locator('.context')).toBeVisible()
  await expect(page.locator('.toast')).toHaveCount(0)
  await page.mouse.move(1, 1)
  await capture(page, 'expanded')
  expect(errors).toEqual([])
})

test('Нет проектов, подтверждение устройства, выход и выбор аккаунта', async ({ page }) => {
  await connect(page, 'member-5')
  await expect(page.getByText('Нет проектов')).toBeVisible()
  await capture(page, 'empty')
  await page.goto('/oauth2/device/confirm?user_code=W7KD-Q3RT')
  await expect(button(page, 'Одобрить')).toBeVisible()
  await capture(page, 'device')
  await button(page, 'Отклонить').click()
  await expect(page.getByText('Вход отклонён.')).toBeVisible()
  await button(page, 'Готово').click()
  await page.locator('.profile').click()
  await expect(page.locator('.profile-intro b')).toHaveText('Тоби Флендерсон')
  await capture(page, 'account')
  await button(page, 'Сменить аккаунт').click()
  await expect(button(page, 'Тоби Флендерсон')).toHaveAttribute('aria-current', 'true')
  await expect(button(page, 'Тоби Флендерсон')).toHaveAccessibleDescription('А мне пришлют ссылку?')
  await capture(page, 'switch-account')
  await button(page, 'Создать профиль').click()
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Новый профиль')
  await expect(page.getByText('Войти в этот профиль можно только из этого браузера.')).toBeVisible()
  await button(page, 'Назад').click()
  await button(page, 'Назад').click()
  const old = await page.context().cookies()
  expect(old.find((c) => c.name === 'tb_session')?.httpOnly).toBe(true)
  await button(page, 'Выйти').click()
  await expect(page.getByRole('heading', { name: 'Выберите профиль' })).toBeVisible()
  await expect(page).toHaveTitle('Tandem')
  await expect(page.locator('.brand')).toHaveText('Tandem')
  await capture(page, 'login-demo')
  const res = await page.request.get(secondary + '/api/workspace', {
    headers: { cookie: old.map((c) => c.name + '=' + c.value).join('; ') },
  })
  expect(res.status()).toBe(401)
  await button(page, 'Майкл Скотт').click()
  await expect(page.locator('h1')).toHaveText('Первая версия')
  await page.goto(secondary)
  await expect(page.locator('.profile')).toContainText('Майкл')
  const foreign = await page.request.post(primary + '/api/logout', {
    headers: { Origin: 'https://example.org' },
    data: {},
  })
  expect(foreign.status()).toBe(403)
})

test('На узком экране у всех локальных профилей доступны имя, статус и портрет', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.addInitScript(() => localStorage.setItem('teamboard.visited', '1'))
  await page.goto('/')
  const rows = page.locator('.demo-users .person-button')
  await expect(rows).toHaveCount(5)
  await page.evaluate(() => document.fonts.ready)
  const pictures = await rows.locator('img').evaluateAll(async (images: HTMLImageElement[]) => {
    await Promise.all(images.map((image) => image.decode()))
    return images.map(({ currentSrc, naturalWidth, naturalHeight }) => ({
      src: currentSrc,
      side: Math.min(naturalWidth, naturalHeight),
    }))
  })
  expect(new Set(pictures.map((p) => p.src)).size).toBe(5)
  // Оставляем запас разрешения для крупного портрета в «Аккаунте» на экране с DPR 2.
  for (const picture of pictures) expect(picture.side).toBeGreaterThanOrEqual(200)
  for (const row of await rows.all()) {
    await expect(row).toBeInViewport({ ratio: 1 })
    await expect(row.locator('small')).toHaveText(/\S/)
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    for (const line of await row.locator('.identity > *').all()) {
      expect(await line.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
  }
  const pam = button(page, 'Пэм Бисли')
  await expect(pam).toHaveAccessibleDescription('Джим, желе готово')
  await pam.press('Enter')
  await expect(page.locator('[data-card="card-1"] .assignee-short')).toHaveText('Пэм')
  await button(page, 'Открыть меню').click()
  await button(page, 'Аккаунт · Пэм Бисли').click()
  await button(page, 'Сменить аккаунт').click()
  await expect(pam).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press('Escape')
  await button(page, 'Выйти').click()
  await expect(page.locator('.demo-login')).toBeVisible()
})

test('У аккаунта live даже с тем же ID остаются инициалы и обычное имя', async ({ page }) => {
  await page.route('**/api/session', (route) =>
    route.fulfill({ json: { mode: 'live', users: [], signedIn: true } })
  )
  await connect(page, 'member-1')
  const card = page.locator('[data-card="card-1"]')
  await expect(card.locator('.assignee-short')).toHaveText('Пэм')
  await expect(card.locator('.avatar')).toHaveText('ПБ')
  await expect(page.locator('.avatar img')).toHaveCount(0)
  await page.locator('.profile').click()
  await expect(page.locator('.profile-intro .avatar')).toHaveText('МС')
  await expect(page.locator('.demo-users')).toHaveCount(0)
})

test('Страница входа live без обращения к внешним провайдерам', async ({ page }) => {
  await page.route('**/api/session', (route) =>
    route.fulfill({ json: { mode: 'live', users: [], signedIn: false } })
  )
  await page.goto('/')
  await expect(page.getByRole('link', { name: /GitHub/ })).toHaveAttribute('href', '/login?type=github')
  await expect(page.getByRole('link', { name: /Яндекс ID/ })).toHaveAttribute('href', '/login?type=yandex')
  await expect(page.getByRole('link', { name: /Войти по коду/ })).toHaveAttribute('href', '/login?type=code')
  await capture(page, 'login-providers')
})
