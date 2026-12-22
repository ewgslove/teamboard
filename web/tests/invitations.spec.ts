import { test, expect, type Page } from '@playwright/test'
import {
  boxCheck,
  button,
  capture,
  command,
  connect,
  fixture,
  primary,
  secondary,
  settleSheet,
  workspace,
} from './helpers.ts'

// Каждый проект получает свой ID. В других тестах доски и права другой команды не меняются.
async function prepare(page: Page) {
  await connect(page, 'member-1')
  const projectId = (await command(page, { type: 'createProject', name: 'Проект по приглашению' })).id
  const boardId = (await command(page, { type: 'createBoard', projectId, name: 'Премьера' })).id
  await command(page, { type: 'createColumn', boardId, name: 'Монтаж' })
  await page.evaluate((id) => localStorage.setItem('teamboard.last.member-1', id + '/'), projectId)
  await page.reload()
  await expect(page.locator('h1')).toHaveText('Премьера')
  return projectId
}

async function link(page: Page) {
  await button(page, 'Пригласить в проект').click()
  await expect(button(page, 'Роль')).toHaveAccessibleDescription('Наблюдатель')
  await button(page, 'Создать ссылку').click()
  const url = await page.getByLabel('Ссылка на проект', { exact: true }).inputValue()
  expect(url.startsWith(primary + '/#invite=')).toBe(true)
  return url
}

test('Вход по приглашению из чистого браузера после исчерпания списка локальных профилей', async ({
  page,
  browser,
}) => {
  const projectId = await prepare(page)
  const waiting: string[] = []
  for (const n of [2, 3, 4, 5]) {
    const { id } = await command(page, { type: 'invite', userId: 'member-' + n, projectId, role: 'editor' })
    waiting.push(id)
  }
  const guest = await browser.newPage({
    viewport: { width: 390, height: 844 },
    colorScheme: 'dark',
    hasTouch: true,
  })
  try {
    await page.reload()
    await button(page, 'Участники проекта').click()
    await expect(button(page, 'Отменить')).toHaveCount(4)
    await button(page, 'Пригласить участника').click()
    await button(page, 'Лично').click()
    await expect(page.locator('.candidates')).toHaveCount(0)
    await expect(page.getByLabel('Имя или ID участника')).toBeEditable()
    await button(page, 'По ссылке').click()
    await button(page, 'Создать ссылку').click()
    const invitation = await page.getByLabel('Ссылка на проект', { exact: true }).inputValue()
    await button(page, 'Назад').click()
    await expect(button(page, 'Отозвать')).toBeVisible()
    await guest.goto(invitation.replace(primary, secondary))
    await expect(guest.getByRole('heading', { name: 'Приглашение в проект' })).toBeVisible()
    await expect(guest.locator('.workspace')).toHaveCount(0)
    await capture(guest, 'link-login')
    await guest.getByLabel('Ваше имя').fill('Новый участник')
    await button(guest, 'Создать профиль').tap()
    await expect(guest.locator('.join-sheet')).toContainText('Проект по приглашению')
    await expect(guest.locator('.join-sheet')).toContainText('Ваша роль — наблюдатель')
    const before = await workspace(guest)
    expect(before.projects).toEqual([])
    expect(before.me.name).toBe('Новый участник')
    await capture(guest, 'link-preview')
    await button(guest, 'Принять приглашение').tap()
    await expect(guest.locator('h1')).toHaveText('Премьера')
    expect(new URL(guest.url()).hash).toBe('')
    await guest.reload()
    await expect(guest.locator('h1')).toHaveText('Премьера')
    await expect(button(guest, 'Новая задача')).toHaveCount(0)
    await expect(button(page, 'Отозвать')).toHaveCount(0)
    await expect(page.locator('.person-row').filter({ hasText: 'Новый участник' })).toContainText(
      'Наблюдатель'
    )
    expect((await workspace(guest)).projects[0].members.find((m) => m.id === before.me.id)?.role).toBe(
      'viewer'
    )
    await guest.goto(invitation.replace(primary, secondary))
    await expect(guest.getByRole('alert')).toContainText('Ссылка больше не действует')
    await button(guest, 'Понятно').tap()
    await expect(guest.getByRole('dialog')).toHaveCount(0)
    expect((await workspace(guest)).projects[0].members).toHaveLength(2)
  } finally {
    await guest.close()
    for (const inviteId of waiting) await command(page, { type: 'cancelInvite', inviteId })
  }
})

test('Утерянный ответ, отзыв после перезагрузки и уже открытое приглашение', async ({ page, browser }) => {
  const projectId = await prepare(page)
  let attempts = 0
  await page.route('**/api/changes', async (route) => {
    if (route.request().postDataJSON().command.type === 'createInviteLink' && ++attempts === 1) {
      await route.fetch()
      await route.abort()
    } else await route.continue()
  })
  await button(page, 'Пригласить в проект').click()
  await button(page, 'Создать ссылку').click()
  await expect(page.getByRole('alert')).toContainText('Не удалось связаться')
  await button(page, 'Создать ссылку').click()
  const url = await page.getByLabel('Ссылка на проект', { exact: true }).inputValue()
  expect(attempts).toBe(2)
  const active = (await workspace(page)).inviteLinks!.filter((l) => l.projectId === projectId)
  expect(active).toHaveLength(1)
  expect(JSON.stringify(active).includes(url.split('=')[1])).toBe(false)
  const guest = await browser.newPage()
  try {
    await connect(guest, 'member-4')
    await guest.goto(url)
    await expect(button(guest, 'Принять приглашение')).toBeVisible()
    await page.reload()
    await button(page, 'Участники проекта').click()
    await button(page, 'Отозвать').click()
    await expect(button(page, 'Отозвать')).toHaveCount(0)
    await button(guest, 'Принять приглашение').click()
    await expect(guest.getByRole('alert')).toContainText('Ссылка больше не действует')
    await expect(button(guest, 'Принять приглашение')).toHaveCount(0)
    await expect(button(guest, 'Понятно')).toBeVisible()
    expect((await workspace(guest)).projects.some((p) => p.id === projectId)).toBe(false)
    expect((await workspace(page)).projects.find((p) => p.id === projectId)?.members).toHaveLength(1)
  } finally {
    await guest.close()
  }
})

test('Свой профиль, ручное копирование ID и личное приглашение без общего каталога', async ({
  page,
  browser,
}) => {
  const projectId = await prepare(page)
  const person = await browser.newPage()
  try {
    await person.addInitScript(() => {
      localStorage.setItem('teamboard.visited', '1')
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
    })
    await person.goto(secondary)
    await button(person, 'Создать профиль').click()
    await expect(person.getByRole('heading', { name: 'Новый профиль' })).toBeVisible()
    const field = person.getByLabel('Ваше имя')
    await field.fill('Александра   Райс')
    await person.route(
      '**/api/demo/profile',
      async (route) => {
        await route.fetch()
        await route.abort()
      },
      { times: 1 }
    )
    await button(person, 'Создать профиль').click()
    await expect(person.getByRole('alert')).toContainText('Не удалось связаться')
    await expect(field).toHaveValue('Александра   Райс')
    await button(person, 'Создать профиль').click()
    await person.locator('.profile').click()
    await expect(person.locator('.profile-intro .avatar')).toHaveText('АР')
    await expect(person.locator('.profile-intro .subtle')).toHaveText('В этом браузере')
    await button(person, 'Скопировать ID').click()
    const id = await person.locator('.copy-manually input').inputValue()
    expect(id).toBe((await workspace(person)).me.id)
    await button(person, 'Сменить аккаунт').click()
    await expect(button(person, 'Александра Райс')).toHaveCount(1)
    await button(person, 'Назад').click()
    await button(person, 'Выйти').click()
    await button(person, 'Александра Райс').click()
    await expect(person.locator('.profile')).toContainText('Райс')
    expect((await workspace(person)).me.id).toBe(id)

    // Так отвечает старая версия ядра без inviteLinks.
    await fixture(page, (w) => {
      delete w.inviteLinks
      w.people = []
    })
    await page.reload()
    await button(page, 'Пригласить в проект').click()
    await expect(button(page, 'По ссылке')).toHaveCount(0)
    const search = page.getByLabel('Имя или ID участника')
    await search.fill('unknown-id')
    await button(page, 'Отправить приглашение').click()
    await expect(page.getByRole('alert')).toContainText('Пользователь не найден')
    await expect(search).toHaveValue('unknown-id')
    await expect(button(page, 'Отправить приглашение')).toBeDisabled()
    await search.fill(id)
    await expect(button(page, 'Отправить приглашение')).toBeEnabled()
    await button(page, 'Роль').click()
    await page.getByRole('option', { name: /Участник/ }).click()
    await button(page, 'Отправить приглашение').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await button(person, 'Открыть приглашения').click()
    await button(person, 'Принять приглашение').click()
    await expect(person.locator('h1')).toHaveText('Премьера')
    await expect(button(person, 'Новая задача')).toBeVisible()
    const members = (await workspace(page)).projects.find((p) => p.id === projectId)!.members
    expect(members.filter((m) => m.id === id)).toEqual([{ id, name: 'Александра   Райс', role: 'editor' }])
  } finally {
    await person.close()
  }
})

test('Приглашение можно закрыть без автоматического входа владельцем и без смены проекта', async ({
  page,
}) => {
  await page.goto('/#invite=broken')
  await expect(page.getByRole('heading', { name: 'Неполная ссылка' })).toBeVisible()
  await button(page, 'Закрыть приглашение').click()
  await expect(page.locator('.demo-login')).toBeVisible()
  await page.reload()
  await expect(page.locator('.demo-login')).toBeVisible()
  expect((await page.request.get(primary + '/api/workspace')).status()).toBe(401)
  const projectId = await prepare(page)
  const url = await link(page)
  await button(page, 'Закрыть').click()
  await page.goto(url)
  await expect(page.getByText('Вы уже в проекте')).toBeVisible()
  await button(page, 'Открыть проект').click()
  expect(new URL(page.url()).hash).toBe('')
  const w = await workspace(page)
  expect(w.projects.find((p) => p.id === projectId)?.members).toHaveLength(1)
  expect(w.inviteLinks!.filter((l) => l.projectId === projectId)).toHaveLength(1)
  await button(page, 'Участники проекта').click()
  await button(page, 'Отозвать').click()
  await expect(button(page, 'Отозвать')).toHaveCount(0)
})

for (const width of [390, 1440])
  for (const colorScheme of ['light', 'dark'] as const) {
    test(
      'Роль и поиск не сбрасываются между вкладками · ' + width + ' · ' + colorScheme,
      async ({ browser }) => {
        const page = await browser.newPage({
          viewport: { width, height: width === 390 ? 844 : 900 },
          colorScheme,
          hasTouch: true,
        })
        try {
          await connect(page, 'member-1')
          if (width === 390) {
            await button(page, 'Открыть меню').tap()
            await button(page, 'Участники').tap()
          } else await button(page, 'Участники проекта').click()
          await button(page, 'Пригласить участника').tap()
          await settleSheet(page)
          const tabs = page.locator('.invite-sheet .segmented')
          const before = await tabs.boundingBox()
          const role = button(page, 'Роль')
          await role.press('Enter')
          await boxCheck(page)
          await page.keyboard.press('ArrowUp')
          await page.keyboard.press('Escape')
          await expect(role).toBeFocused()
          await expect(role).toHaveAccessibleDescription('Наблюдатель')
          await role.click()
          await page.keyboard.press('Home')
          await page.keyboard.press('Enter')
          await expect(role).toHaveAccessibleDescription('Участник')
          await button(page, 'Лично').tap()
          const field = page.getByLabel('Имя или ID участника')
          await field.fill('Тоби')
          const position = await field.boundingBox()
          await button(page, 'Тоби Флендерсон').tap()
          expect(await field.boundingBox()).toEqual(position)
          await expect(role).toHaveAccessibleDescription('Участник')
          await role.tap()
          await boxCheck(page)
          await page.getByRole('heading', { name: 'Пригласить' }).tap()
          await expect(role).toHaveAttribute('aria-expanded', 'false')
          await button(page, 'По ссылке').click()
          await role.press('Enter')
          await page.keyboard.press('Tab')
          await expect(role).toHaveAttribute('aria-expanded', 'false')
          await button(page, 'Лично').click()
          expect(await tabs.boundingBox()).toEqual(before)
          await expect(role).toHaveAccessibleDescription('Участник')
          await expect(field).toHaveValue('Тоби')
          await expect(button(page, 'Тоби Флендерсон')).toHaveAttribute('aria-pressed', 'true')
          await expect(button(page, 'Отправить приглашение')).toBeEnabled()
          await button(page, 'Тоби Флендерсон').tap()
          await expect(button(page, 'Отправить приглашение')).toBeDisabled()
          await page.keyboard.press('Escape')
          await expect(button(page, 'Пригласить участника')).toBeFocused()
        } finally {
          await page.close()
        }
      }
    )
  }
test('Поиск остаётся в шапке при длинных именах и 100 участниках', async ({ page }) => {
  await fixture(page, (w) => {
    const people = w.projects[0].members
    people[0].name = 'Александра Фёдоровна Новикова-Рождественская'
    while (people.length < 100)
      people.push({ id: 'extra-' + people.length, name: 'Участник ' + people.length, role: 'viewer' })
  })
  await connect(page, 'member-1')
  await expect(page.locator('.head-members .avatar')).toHaveCount(4)
  await expect(page.locator('.head-members .more-people')).toHaveText('+97')
  await button(page, 'Участники проекта').click()
  const search = page.getByLabel('Найти участника')
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height })
    // В WebKit смена ширины сначала включает стили мобильной панели,
    // затем запускает её появление. Измеряем после обоих событий.
    await page.waitForFunction((w) => innerWidth === w, width)
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await settleSheet(page)
    const panel = page.locator('.team-sheet .sheet-inner')
    if (width <= 600) {
      await expect.poll(() => panel.evaluate((n) => n.getBoundingClientRect().bottom)).toBeCloseTo(height, 1)
    }
    const before = await panel.boundingBox()
    // Сравниваем всю строку. Внутри неё при вводе появляется кнопка очистки.
    const control = page.locator('.member-tools .search-field')
    const field = await control.boundingBox()
    const me = page.locator('.team-results .person-row').first().locator('small')
    await expect(me).toContainText('Вы')
    expect(await me.evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(true)
    await page.getByText('Участник 99', { exact: true }).scrollIntoViewIfNeeded()
    await expect(search).toBeInViewport({ ratio: 1 })
    await search.fill('нет имени')
    await expect(page.getByText('Никого не нашли')).toBeInViewport({ ratio: 1 })
    expect(await panel.boundingBox()).toEqual(before)
    expect(await control.boundingBox()).toEqual(field)
    await search.fill('extra-99')
    await expect(page.locator('.team-results .person-row')).toHaveCount(1)
    await expect(page.getByText('Участник 99', { exact: true })).toBeInViewport({ ratio: 1 })
    expect(await control.boundingBox()).toEqual(field)
    await search.fill('')
    await expect(page.locator('.team-results .person-row')).toHaveCount(100)
  }
})
