import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { action, button, capture, column, connect, boxCheck, fixture, settleSheet } from './helpers.ts'

for (const theme of ['light', 'dark'] as const) {
  test('Размеры и расположение панелей проектов, участников, задач и профиля на 375 × 812 · ' + theme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: 375, height: 812 })
    await connect(page, 'member-1')
    const shot = async (name: string) => {
      await page.mouse.move(1, 1)
      await capture(page, 'ref-' + name + '-' + theme)
    }
    await button(page, 'Открыть меню').click()
    await page.locator('.workspace-button').click()
    await shot('project')
    const sheet = page.locator('.sheet-inner')
    // Контентные панели стоят на нижней границе экрана. Отступ до первой
    // строки отсчитываем от шапки, даже если на экране всего один проект.
    async function top() {
      await settleSheet(page)
      const bounds = (await sheet.boundingBox())!
      expect(bounds).toMatchObject({ x: 0, width: 375 })
      expect(bounds.y + bounds.height).toBe(812)
      return bounds.y
    }
    const projects = await top()
    const firstProject = page.locator('.person-button').first()
    expect(await firstProject.boundingBox()).toMatchObject({ y: projects + 68, height: 64 })
    expect(await firstProject.locator('.glyph').boundingBox()).toMatchObject({
      x: 319,
      width: 20,
      height: 20,
    })
    expect(await page.locator('.projects-sheet .bottom').boundingBox()).toMatchObject({
      x: 16,
      y: 735,
      width: 343,
      height: 52,
    })
    await button(page, 'Закрыть').click()
    await button(page, 'Открыть меню').click()
    await page.locator('.nav-row').filter({ hasText: 'Участники' }).click()
    await shot('members')
    const people = await top()
    const firstFour = page.locator('.person-row .avatar')
    for (let i = 0; i < 4; i++) {
      expect(await firstFour.nth(i).boundingBox()).toMatchObject({
        x: 30,
        y: people + 144 + i * 60,
        width: 40,
        height: 40,
      })
    }
    expect(await page.locator('.member-tools .search-field').boundingBox()).toMatchObject({
      x: 16,
      y: people + 70,
      width: 283,
      height: 48,
    })
    expect(await button(page, 'Пригласить участника').boundingBox()).toMatchObject({
      x: 311,
      y: people + 70,
      width: 48,
      height: 48,
    })
    await button(page, 'Роль — Пэм Бисли').click()
    await boxCheck(page)
    expect(await page.locator('.popup').boundingBox()).toMatchObject({ width: 180 })
    await shot('role')
    await page.keyboard.press('Escape')
    await button(page, 'Пригласить участника').click()
    await shot('invitation')
    await button(page, 'Назад').click()
    await expect(button(page, 'Пригласить участника')).toBeFocused()
    await button(page, 'Закрыть').click()
    await button(page, 'Новая задача').click()
    await shot('task')
    const task = await top()
    expect(await page.getByPlaceholder('Название задачи').boundingBox()).toMatchObject({ y: task + 64 })
    const last = (await page.locator('.files-group').boundingBox())!
    expect((await button(page, 'Создать задачу').boundingBox())!.y - last.y - last.height).toBe(24)
    expect(await button(page, 'Колонка').boundingBox()).toMatchObject({ height: 52 })
    await button(page, 'Закрыть').click()
    await button(page, 'Открыть меню').click()
    await page.locator('.profile').click()
    await shot('profile')
    const profile = await top()
    expect(await page.locator('.profile-intro .avatar').boundingBox()).toMatchObject({
      y: profile + 74,
      x: (375 - 84) / 2,
      width: 84,
      height: 84,
    })
    await button(page, 'Выйти').click()
    await expect(page.getByRole('heading', { name: 'Выберите профиль' })).toBeVisible()
    await shot('login')
  })
}

test('Длинный список проектов прокручивается отдельно от нижней кнопки', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await fixture(page, (data) => {
    const first = data.projects[0]
    data.projects = Array.from({ length: 14 }, (_, i) =>
      i === 0 ? first : { ...first, id: 'project-' + i, name: 'Проект ' + i }
    )
  })
  await connect(page, 'member-1')
  await button(page, 'Открыть меню').click()
  await page.locator('.workspace-button').click()
  await settleSheet(page)
  const create = button(page, 'Новый проект')
  const last = page.locator('.projects-sheet .person-button').last()
  const position = await create.boundingBox()
  expect(position).toMatchObject({ x: 16, y: 735, width: 343, height: 52 })
  await expect(last).not.toBeInViewport()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport({ ratio: 1 })
  expect(await create.boundingBox()).toEqual(position)
  await last.press('Tab')
  await expect(create).toBeFocused()
  await create.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Новый проект' })).toBeVisible()
})

test('Вложения. Настоящее открытие изображения, скачивание, загрузка, удаление и повторная проверка', async ({
  page,
  browserName,
}) => {
  await connect(page, 'member-1')
  await page.locator('[data-card="card-5"]').click()
  const popup = page.waitForEvent('popup')
  await page.getByRole('link', { name: 'Обложка.jpg' }).click()
  const image = await popup
  await expect(image.locator('img')).toBeVisible()
  expect(await image.locator('img').evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await image.close()
  await button(page, 'Закрыть').click()
  await page.locator('[data-card=card-3]').click()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Пример карточки.json' }).click()
  const saved = await download
  expect(saved.suggestedFilename()).toBe('Пример карточки.json')
  expect(JSON.parse(await readFile(await saved.path(), 'utf8'))).toEqual({
    id: 'card-1',
    boardId: 'board-1',
    columnId: 'doing',
    title: 'Подготовить отчёт',
    assigneeIds: ['member-1'],
  })
  await button(page, 'Закрыть').click()
  await button(page, 'Новая задача').click()
  await page.getByPlaceholder('Название задачи').fill('Добавить вложения к инструкции')
  const files = page.locator('input[type=file]')
  await files.setInputFiles({
    name: 'big.txt',
    mimeType: 'text/plain',
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  })
  await expect(page.getByRole('alert')).toHaveText(/5 МиБ/)
  const source = 'server/fixtures/desk.jpg'
  // В WebKit для Windows даже на пустой странице FileReader иногда получает
  // NotFoundError при передаче пути. Отдаём ему те же байты файла из репозитория.
  const input =
    process.platform === 'win32' && browserName === 'webkit'
      ? { name: 'desk.jpg', mimeType: 'image/jpeg', buffer: await readFile(source) }
      : source
  await files.setInputFiles(input)
  await button(page, 'Создать задачу').click()
  const task = button(page, 'Добавить вложения к инструкции')
  await expect(task.locator('img.cover')).toBeVisible()
  await task.click()
  const path = await page.getByRole('link', { name: 'desk.jpg' }).getAttribute('href')
  expect(await (await page.request.get(path!)).body()).toEqual(await readFile(source))
  await button(page, 'Убрать desk.jpg').click()
  await button(page, 'Сохранить').click()
  await expect(task.locator('.cover')).toHaveCount(0)
  expect((await page.request.get(path!)).status()).toBe(404)
})

test('Поиск и управление колонками, приглашение, отмена и повторная отправка с другой ролью', async ({
  page,
}) => {
  await connect(page, 'member-1')
  await button(page, 'Идеи').click()
  await button(page, 'Настроить колонку «Обсудить»').click()
  await action(page, 'Изменить колонку').click()
  await page.getByPlaceholder('Название', { exact: true }).fill('Предложения')
  await button(page, 'Сохранить').click()
  await expect(column(page, 'Предложения')).toHaveCount(1)
  await page.reload()
  await expect(column(page, 'Предложения')).toHaveCount(1)
  await button(page, 'Участники проекта').click()
  const search = page.getByPlaceholder('Поиск', { exact: true })
  await search.fill('ШРУТ')
  await expect(page.locator('.person-row')).toHaveCount(1)
  await search.fill('')
  for (const name of ['Наблюдатель', 'Участник']) {
    await button(page, 'Пригласить участника').click()
    await button(page, 'Лично').click()
    await button(page, 'Тоби Флендерсон').click()
    await expect(button(page, 'Тоби Флендерсон')).toHaveAttribute('aria-pressed', 'true')
    await button(page, 'Роль').click()
    await page.getByRole('option', { name: new RegExp(name) }).click()
    await expect(page.locator('[name=role]')).toHaveValue(name === 'Участник' ? 'editor' : 'viewer')
    await button(page, 'Отправить приглашение').click()
    await page.locator('.person-row').filter({ hasText: 'Тоби' }).getByText(name, { exact: true }).waitFor()
    await button(page, 'Отменить').click()
    await expect(page.getByText('Ожидают ответа')).toHaveCount(0)
  }
})
test('При ошибке чтения вложения сохраняются имя файла и черновик, на сервер уходит одна запись', async ({
  page,
}) => {
  await connect(page, 'member-1')
  const title = 'Проверить повторное чтение вложения'
  const changes: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/changes')) changes.push(req.postDataJSON().command.type)
  })
  await button(page, 'Новая задача').click()
  const name = page.getByPlaceholder('Название задачи')
  await name.fill(title)
  const file = page.locator('input[type=file]')
  await file.setInputFiles({ name: 'макет.txt', mimeType: 'text/plain', buffer: Buffer.from('Пример') })
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function () {
      FileReader.prototype.readAsDataURL = read
      this.dispatchEvent(new ProgressEvent('error'))
    }
  })
  await button(page, 'Создать задачу').click()
  await expect(page.getByRole('alert')).toHaveText('Не удалось прочитать файл макет.txt')
  await expect(name).toHaveValue(title)
  await expect(button(page, 'Убрать макет.txt')).toBeVisible()
  expect(changes).toEqual([])
  await button(page, 'Создать задачу').click()
  await expect(button(page, title)).toHaveCount(1)
  expect(changes).toEqual(['createCard'])
  await page.reload()
  await button(page, title).click()
  await expect(page.getByRole('link', { name: 'макет.txt' })).toHaveCount(1)
})
