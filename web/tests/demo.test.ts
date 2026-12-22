import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { Pool } from 'pg'
import { createDemoCore } from '../server/demo/index.ts'
import { currentUser, view, type State } from '../server/demo/workspace.ts'
import { seedProjects } from '../server/seed.ts'
import { parseChange } from '../server/validation.ts'
import { columnSettings, defaultColumnSettings } from '../shared/columnSettings.ts'
import { ApiError, type CardFields, type Change, type Command, type Workspace } from '../shared/model.ts'

const owner = { userId: 'member-1' }
const editor = { userId: 'member-2' }
const stranger = { userId: 'member-5' }
const fields: CardFields = {
  title: 'Подготовить отчёт',
  description: 'Проверить даты и слайды',
  assigneeIds: [editor.userId],
  dueDate: '2027-01-19',
  labels: ['Запуск', 'API'],
}
const file = { name: 'Файл.bin', base64: Buffer.from([0, 1, 254, 255]).toString('base64') }
const status = (code: number) => (error: unknown) => error instanceof ApiError && error.status === code

function request(command: Command, files: Change['files'] = []) {
  return parseChange({ requestId: randomUUID(), command, files })
}

function column(workspace: Pick<Workspace, 'projects'>, id: string) {
  const match = workspace.projects
    .flatMap((p) => p.boards)
    .flatMap((b) => b.columns)
    .find((c) => c.id === id)
  assert.ok(match, 'Колонка должна быть доступна')
  return match
}

test('Валидация формы, дат, идентификаторов и вложений до вызова адаптера', () => {
  const card = { type: 'createCard' as const, columnId: 'doing', fields }
  assert.deepEqual(request(card, [file]).command, card)
  for (const invalid of [
    { title: ' ' },
    { title: 'ы'.repeat(201) },
    { description: 'а'.repeat(5001) },
    { description: 'a\0b' },
    { title: '\ud800' },
    { dueDate: '2026-02-29' },
    { assigneeIds: ['one', 'one'] },
    { labels: [''] },
    { labels: ['а'.repeat(33)] },
    { labels: Array.from({ length: 11 }, (_, i) => String(i)) },
  ]) {
    assert.throws(() => request({ ...card, fields: { ...fields, ...invalid } }), status(400))
  }
  assert.throws(() => parseChange({ requestId: 'invalid', command: card }), status(400))
  assert.throws(() => request({ type: 'createProject', name: 'а'.repeat(81) }), status(400))
  assert.throws(() => request({ type: 'createProject', name: 'Новый' }, [file]), status(400))
  const move = { type: 'moveColumn' as const, columnId: 'doing' }
  const rename = { type: 'renameColumn' as const, columnId: 'doing', name: 'В процессе' }
  assert.throws(() => parseChange({ requestId: randomUUID(), command: rename }), status(400))
  assert.throws(() => request({ ...rename, expectedName: '  ' }), status(400))
  assert.throws(() => request({ ...move, beforeId: '' }), status(400))
  assert.throws(() => request(move, [file]), status(400))
  assert.throws(
    () => parseChange({ requestId: randomUUID(), command: { ...move, boardId: 'b' } }),
    status(400)
  )
  assert.throws(() => request(card, Array(6).fill(file)), status(400))
  assert.throws(() => request(card, [{ ...file, name: '../путь' }]), status(400))
  assert.throws(() => request(card, [{ ...file, base64: 'не base64' }]), status(400))
  const max = 5 * 1024 * 1024
  request(card, [{ ...file, base64: Buffer.alloc(max).toString('base64') }])
  assert.throws(
    () => request(card, [{ ...file, base64: Buffer.alloc(max + 1).toString('base64') }]),
    status(400)
  )
})

test('Настройки колонки принимают только известные значки, цвета и статусы', () => {
  const create = { type: 'createColumn', boardId: 'board-1', name: 'План' }
  const update = {
    type: 'updateColumn',
    columnId: 'doing',
    expectedName: 'В работе',
    expectedSettings: defaultColumnSettings,
    name: 'План',
    settings: defaultColumnSettings,
  }
  for (const invalid of [{ icon: 'x' }, { color: '#fff' }, { status: 'new' }, { extra: 1 }]) {
    const settings = { ...defaultColumnSettings, ...invalid }
    const commands = [
      { ...create, settings },
      { ...update, settings },
      { ...update, expectedSettings: settings },
    ]
    for (const command of commands) {
      assert.throws(() => parseChange({ requestId: randomUUID(), command }), status(400))
    }
  }
  const missing = [
    { expectedSettings: undefined },
    { settings: undefined },
    { expectedName: '' },
    { settings: {} },
  ]
  for (const invalid of missing) {
    const command = { ...update, ...invalid }
    assert.throws(() => parseChange({ requestId: randomUUID(), command }), status(400))
  }
})

test('На существующих досках меняются имена, но сохраняются роли, назначения и приглашения', () => {
  const [project] = seedProjects()
  const member = project.members.find((m) => m.id === editor.userId)!
  member.name = 'Старое имя'
  member.role = 'viewer'
  const state: State = {
    projects: [project],
    invites: [
      {
        id: 'invite-1',
        projectId: project.id,
        projectName: project.name,
        person: { id: stranger.userId, name: 'Прежнее имя' },
        role: 'editor',
      },
    ],
  }
  const original = structuredClone(state)
  const data = view(state, currentUser(owner.userId))
  assert.deepEqual(
    data.projects[0].members.find((m) => m.id === editor.userId),
    {
      ...currentUser(editor.userId),
      role: 'viewer',
    }
  )
  assert.deepEqual(data.projects[0].boards, original.projects[0].boards)
  assert.deepEqual(data.invites, [{ ...state.invites[0], person: currentUser(stranger.userId) }])
  assert.deepEqual(view(state, currentUser(stranger.userId)).invites, data.invites)
  assert.deepEqual(view(state, currentUser(editor.userId)).invites, [])
  assert.deepEqual(state, original)
})

const connectionString = process.env.TEST_DATABASE_URL
test(
  'Два экземпляра Web и общее хранилище PostgreSQL',
  {
    skip: !connectionString && 'Нужна переменная TEST_DATABASE_URL',
  },
  async (t) => {
    // У каждого запуска отдельная схема. Существующие таблицы проекта не затрагиваются.
    const schema = 'demo_test_' + randomUUID().replaceAll('-', '')
    const admin = new Pool({ connectionString })
    const pools = [1, 2].map(() => new Pool({ connectionString, options: '-c search_path=' + schema }))
    t.after(async () => {
      await Promise.all(pools.map((p) => p.end()))
      try {
        await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
      } finally {
        await admin.end()
      }
    })
    await admin.query('CREATE SCHEMA ' + schema)
    const [web, second] = await Promise.all(pools.map((pool) => createDemoCore(pool)))
    const send = (command: Command, files?: Change['files']) => web.change(owner, request(command, files))
    const projectId = (await send({ type: 'createProject', name: 'Запуск' })).id
    const boardId = (await send({ type: 'createBoard', projectId, name: 'Первая версия' })).id
    const doing = (await send({ type: 'createColumn', boardId, name: 'В работе' })).id
    const done = (await send({ type: 'createColumn', boardId, name: 'Готово' })).id

    await t.test('Старые подписи обновляются в ответах без перезаписи данных', async () => {
      const saved = async () =>
        (await pools[0].query<{ document: State }>('SELECT document FROM web_demo_state')).rows[0].document
      const store = (state: State) => pools[0].query('UPDATE web_demo_state SET document = $1', [state])
      const original = await saved()
      const legacy = structuredClone(original)
      const project = legacy.projects.find((p) => p.id === 'project-1')!
      const stand = (data: Pick<Workspace, 'projects'>) =>
        column(data, 'done').cards.find((c) => c.id === 'card-12')!
      const release = project.boards.find(b => b.id === 'board-3')!
      release.name = 'Защита проекта'
      project.name = 'Учебная команда'
      stand(legacy).title = 'Подготовить стенд для демо'
      legacy.invites.push({
        id: 'existing',
        projectId: project.id,
        projectName: project.name,
        person: currentUser(stranger.userId),
        role: 'viewer',
      })
      await store(legacy)
      try {
        const token = randomBytes(32).toString('base64url')
        const create = request({ type: 'createInviteLink', projectId: project.id, role: 'viewer', token })
        const first = await web.change(owner, create)
        const replay = await second.change(owner, create)
        for (const data of [first.workspace, replay.workspace, await second.read(owner)]) {
          assert.equal(data.projects.find((p) => p.id === project.id)?.name, 'Команда разработки')
          assert.equal(data.projects.find(p => p.id === project.id)?.boards.find(b => b.id === release.id)?.name, 'План релиза')
          assert.deepEqual(stand(data), { ...stand(legacy), title: 'Подготовить стенд для показа' })
        }
        assert.equal((await second.preview(stranger, token)).projectName, 'Команда разработки')
        assert.equal((await second.read(stranger)).invites[0].projectName, 'Команда разработки')
        const stored = await saved()
        assert.deepEqual(stored.projects, legacy.projects)
        assert.deepEqual(stored.invites, legacy.invites)
        project.name = 'Мой проект'
        release.name = 'Свой план'
        stand(legacy).title = 'Свой заголовок'
        await store(legacy)
        assert.deepEqual((await web.read(owner)).projects, legacy.projects)
      } finally {
        await store(original)
      }
    })

    await t.test('Новая колонка не наследует статус по названию', async () => {
      const settings = { icon: 'heart', color: 'cyan', status: 'review' } as const
      const created = await send({ type: 'createColumn', boardId, name: 'Готово', settings })
      const snapshot = await second.read(owner)
      assert.deepEqual(column(snapshot, doing).settings, defaultColumnSettings)
      assert.deepEqual(columnSettings(column(snapshot, done)), defaultColumnSettings)
      assert.deepEqual(column(snapshot, created.id).settings, settings)
    })

    await t.test('Первое переименование старой колонки фиксирует прежние значок, цвет и статус', async () => {
      const { rows } = await pools[0].query<{ document: State }>('SELECT document FROM web_demo_state')
      const { document } = rows[0]
      const old = column(document, 'review')
      delete old.settings
      await pools[0].query('UPDATE web_demo_state SET document = $1', [document])
      const settings = { icon: 'wait', color: 'orange', status: 'review' }
      assert.deepEqual(columnSettings(column(await second.read(editor), old.id)), settings)
      await send({ type: 'renameColumn', columnId: old.id, expectedName: old.name, name: 'Готово' })
      const saved = column(await second.read(editor), old.id)
      assert.deepEqual(saved, { ...old, name: 'Готово', settings })
      assert.deepEqual(columnSettings(saved), settings)
    })

    await t.test('Настройки колонки защищены правами и проверкой прежних значений', async () => {
      const original = column(await web.read(owner), 'ideas')
      const settings = { icon: 'star', color: 'pink', status: 'done' } as const
      const update = {
        type: 'updateColumn' as const,
        columnId: original.id,
        expectedName: original.name,
        expectedSettings: columnSettings(original),
        name: original.name,
        settings,
      }
      const change = request(update)
      await assert.rejects(second.change({ userId: 'member-4' }, change), status(403))
      await assert.rejects(second.change(stranger, change), status(403))
      const result = await second.change(editor, change)
      assert.equal(result.id, original.id)
      assert.deepEqual(column(result.workspace, original.id), { ...original, settings })
      const next = {
        ...update,
        name: 'Итоги',
        expectedSettings: settings,
        settings: { ...settings, color: 'red' as const },
      }
      await assert.rejects(send({ ...next, expectedSettings: { ...settings, color: 'blue' } }), status(409))
      await assert.rejects(send({ ...next, expectedName: 'План' }), status(409))
      assert.deepEqual(column(await web.read(owner), original.id), { ...original, settings })
      await send(next)
      const replay = await web.change(editor, change)
      const expected = { ...original, name: next.name, settings: next.settings }
      assert.deepEqual(column(replay.workspace, original.id), expected)
      await assert.rejects(web.change(editor, { ...change, command: next }), status(409))
    })

    await t.test('Одновременная смена значка и статуса без переименования даёт один конфликт', async () => {
      const base = {
        type: 'updateColumn' as const,
        columnId: 'selected',
        expectedName: 'Выбрано',
        expectedSettings: defaultColumnSettings,
        name: 'Выбрано',
      }
      const a = request({ ...base, settings: { ...defaultColumnSettings, icon: 'bolt' } })
      const b = request({ ...base, settings: { ...defaultColumnSettings, status: 'done' } })
      const results = await Promise.allSettled([web.change(owner, a), second.change(editor, b)])
      const winner = results.find((result) => result.status === 'fulfilled')
      const loser = results.find((result) => result.status === 'rejected')
      assert.ok(winner && loser && status(409)(loser.reason))
      const saved = column(winner.value.workspace, base.columnId)
      assert.deepEqual(column(await second.read(editor), base.columnId), saved)
    })

    await t.test(
      'Перенос сохраняет все задачи колонки, повтор запроса учитывает последующие правки',
      async () => {
        const columns = (data: Workspace) =>
          data.projects.flatMap((p) => p.boards).find((b) => b.id === 'board-1')!.columns
        const original = columns(await web.read(owner))
        const [todo, active, review, finished] = original
        const move = { type: 'moveColumn' as const, columnId: todo.id }
        const change = request({ ...move, beforeId: finished.id })
        const applied = await second.change(editor, change)
        assert.equal(applied.id, todo.id)
        assert.deepEqual(columns(applied.workspace), [active, review, todo, finished])
        assert.deepEqual(columns(await web.read(owner)), [active, review, todo, finished])

        const end = [active, review, finished, todo]
        assert.deepEqual(columns((await send(move)).workspace), end)
        const replay = await web.change(editor, change)
        assert.equal(replay.id, todo.id)
        assert.deepEqual(columns(replay.workspace), end)
        assert.deepEqual(columns((await send({ ...move, beforeId: todo.id })).workspace), end)
        await send({ ...move, beforeId: active.id })
        assert.deepEqual(columns(await second.read(editor)), original)
      }
    )

    await t.test('Перенос недоступен наблюдателю, за пределы доски и к устаревшей позиции', async () => {
      const before = await web.read(owner)
      const move = { type: 'moveColumn' as const, columnId: 'backlog' }
      await assert.rejects(second.change({ userId: 'member-4' }, request(move)), status(403))
      await assert.rejects(second.change(stranger, request(move)), status(403))
      await assert.rejects(send({ ...move, beforeId: 'ideas' }), status(409))
      await assert.rejects(send({ ...move, beforeId: 'deleted' }), status(409))
      assert.deepEqual(await second.read(owner), before)
    })

    await t.test('Из двух одновременных переименований проходит только первое', async () => {
      const base = { type: 'renameColumn' as const, columnId: 'backlog', expectedName: 'К выполнению' }
      const a = request({ ...base, name: 'В очереди' })
      const b = request({ ...base, name: 'В планах' })
      const results = await Promise.allSettled([web.change(owner, a), second.change(editor, b)])
      const winner = results.find((result) => result.status === 'fulfilled')
      const loser = results.find((result) => result.status === 'rejected')
      assert.ok(winner && loser && status(409)(loser.reason))
      const saved = column(winner.value.workspace, base.columnId).name
      assert.equal(saved, results[0].status === 'fulfilled' ? 'В очереди' : 'В планах')
      assert.equal(column(await second.read(editor), base.columnId).name, saved)
      await send({ ...base, expectedName: saved, name: base.expectedName })
    })

    await t.test('Начальные вложения открываются только у участников исходного проекта', async () => {
      const snapshot = await second.read(owner)
      const attachment = column(snapshot, 'backlog').cards.flatMap((c) => c.attachments)[0]
      const downloaded = await web.attachment(owner, attachment.id)
      assert.equal(downloaded.name, attachment.name)
      assert.equal(Buffer.from(downloaded.base64, 'base64').length, attachment.size)
      await assert.rejects(second.attachment(stranger, attachment.id), status(404))
    })

    await t.test('Обновляем только старый пример JSON, сохраняя доски, правки и другие файлы', async () => {
      const original = await web.read(owner)
      const demo = await web.attachment(owner, 'file-api')
      const contents = Buffer.from(demo.base64, 'base64')
      const legacy = Buffer.from(
        JSON.stringify(
          { id: 'card-1', title: 'Подготовить отчёт', columnId: 'doing', assigneeId: 'member-1' },
          null,
          2
        )
      )
      const pool = pools[0]
      const replaceFile = (bytes: Buffer) =>
        pool.query("UPDATE web_demo_files SET content = $1 WHERE id = 'file-api'", [bytes])
      const { rows } = await pool.query<{ document: Pick<Workspace, 'projects'> }>(
        'SELECT document FROM web_demo_state'
      )
      const { document } = rows[0]
      const sample = column(document, 'backlog').cards.find((c) => c.id === 'card-3')!.attachments[0]
      assert.equal(sample.size, contents.length)
      sample.size = legacy.length
      await pool.query('UPDATE web_demo_state SET document = $1', [document])
      await replaceFile(legacy)
      const cover = await web.attachment(owner, 'file-cover')
      await Promise.all(pools.map(createDemoCore))
      assert.deepEqual(await web.read(owner), original)
      assert.deepEqual(await second.attachment(owner, 'file-api'), demo)
      assert.deepEqual(await second.attachment(owner, 'file-cover'), cover)
      assert.deepEqual(JSON.parse(contents.toString('utf8')).assigneeIds, ['member-1'])

      const custom = Buffer.alloc(contents.length, 32)
      await replaceFile(custom)
      await createDemoCore(pool)
      assert.equal((await web.attachment(owner, 'file-api')).base64, custom.toString('base64'))
      await replaceFile(contents)
    })

    await t.test('Приглашение видят владелец и адресат, принять может только адресат', async () => {
      const invitation = {
        type: 'invite' as const,
        projectId,
        userId: editor.userId,
        role: 'editor' as const,
      }
      const inviteId = (await send(invitation)).id
      assert.ok((await second.read(editor)).invites.some((i) => i.id === inviteId))
      assert.ok(!(await second.read(stranger)).invites.some((i) => i.id === inviteId))
      await assert.rejects(send(invitation), status(409))
      const accept = request({ type: 'respond', inviteId, accept: true })
      await assert.rejects(second.change(stranger, accept), status(403))
      await second.change(editor, accept)
      await second.change(editor, accept)
      const project = (await web.read(editor)).projects.find((p) => p.id === projectId)
      assert.equal(project?.members.filter((m) => m.id === editor.userId).length, 1)
      await assert.rejects(
        second.change(editor, request({ ...invitation, userId: stranger.userId })),
        status(403)
      )
      const cancelled = await send({ ...invitation, userId: stranger.userId })
      await send({ type: 'cancelInvite', inviteId: cancelled.id })
      await assert.rejects(
        second.change(stranger, request({ type: 'respond', inviteId: cancelled.id, accept: true })),
        status(404)
      )
      const declined = await send({ ...invitation, userId: stranger.userId })
      await second.change(stranger, request({ type: 'respond', inviteId: declined.id, accept: false }))
      assert.ok(!(await web.read(stranger)).projects.some((p) => p.id === projectId))
    })

    await t.test('Имитация Telegram и MCP на границе API. Повтор и перенос без дубликата', async () => {
      const fromTelegram = request({ type: 'createCard', columnId: doing, fields }, [file])
      const [first, retry] = await Promise.all([
        web.change(editor, fromTelegram),
        second.change(editor, fromTelegram),
      ])
      assert.equal(first.id, retry.id)
      const [card] = column(await web.read(owner), doing).cards
      assert.equal(card.id, first.id)
      assert.equal(card.attachments[0].size, 4)
      const fromMcp = request({ type: 'moveCard', cardId: card.id, version: card.version, columnId: done })
      await assert.rejects(second.change(stranger, fromMcp), status(403))
      assert.equal(column(await web.read(owner), doing).cards.length, 1)
      await second.change(editor, fromMcp)
      await web.change(editor, fromMcp)
      const refreshed = await (await createDemoCore(pools[0])).read(owner)
      assert.equal(column(refreshed, doing).cards.length, 0)
      assert.deepEqual(column(refreshed, done).cards, [{ ...card, version: card.version + 1 }])
      const id = card.attachments[0].id
      assert.deepEqual(await second.attachment(owner, id), file)
      await assert.rejects(web.attachment(stranger, id), status(404))
      await assert.rejects(web.change(editor, { ...fromMcp, requestId: fromTelegram.requestId }), status(409))
      await assert.rejects(
        web.change(
          owner,
          request({
            type: 'moveCard',
            cardId: card.id,
            version: card.version + 1,
            columnId: 'doing',
          })
        ),
        status(403)
      )
      assert.equal(column(await web.read(editor), done).cards[0].id, card.id)
    })

    await t.test('Изменение полей и файла атомарно. Устаревший редактор получает конфликт', async () => {
      const [card] = column(await second.read(editor), done).cards
      const update: Command = {
        type: 'updateCard',
        cardId: card.id,
        version: card.version,
        columnId: doing,
        fields: { ...fields, description: 'Проверено', assigneeIds: [owner.userId, editor.userId] },
        removeFiles: [card.attachments[0].id],
      }
      await assert.rejects(send({ ...update, removeFiles: ['missing-file'] }), status(400))
      await assert.rejects(send({ ...update, removeFiles: [] }, Array(5).fill(file)), status(400))
      await assert.rejects(
        send({ ...update, fields: { ...fields, assigneeIds: [stranger.userId] } }),
        status(400)
      )
      assert.deepEqual(await web.attachment(owner, card.attachments[0].id), file)
      const other = { name: 'Новый.txt', base64: Buffer.from('текст').toString('base64') }
      const writes = await Promise.allSettled([
        send(update, [other]),
        second.change(editor, request(update, [other])),
      ])
      assert.equal(writes.filter((w) => w.status === 'fulfilled').length, 1)
      const rejected = writes.find((w) => w.status === 'rejected')
      assert.ok(rejected && status(409)(rejected.reason))
      const [after] = column(await second.read(editor), doing).cards
      assert.deepEqual(after, {
        ...update.fields,
        id: card.id,
        version: card.version + 1,
        attachments: after.attachments,
      })
      assert.equal(after.attachments.length, 1)
      assert.deepEqual(await web.attachment(owner, after.attachments[0].id), other)
      await assert.rejects(web.attachment(owner, card.attachments[0].id), status(404))
    })

    await t.test('Сортировка в колонке и откат при исчезновении точки вставки', async () => {
      const [first] = column(await web.read(owner), doing).cards
      const b = await send({ type: 'createCard', columnId: doing, fields: { ...fields, title: 'Б' } })
      const c = await send({ type: 'createCard', columnId: doing, fields: { ...fields, title: 'В' } })
      const move: Command = {
        type: 'moveCard',
        cardId: first.id,
        version: first.version,
        columnId: doing,
        beforeId: c.id,
      }
      await send(move)
      await assert.rejects(send({ ...move, version: first.version + 1, columnId: done }), status(409))
      const order = column(await web.read(owner), doing).cards.map((card) => card.id)
      assert.deepEqual(order, [b.id, first.id, c.id])
    })

    await t.test(
      'После понижения роли изменения отклоняются, после удаления закрывается чтение',
      async () => {
        const [card, withFile] = column(await web.read(editor), doing).cards
        const move = request({ type: 'moveCard', cardId: card.id, version: card.version, columnId: done })
        const access = { type: 'access' as const, projectId, userId: editor.userId }
        const rename = request({
          type: 'renameColumn',
          columnId: doing,
          expectedName: 'В работе',
          name: 'В процессе',
        })
        await second.change(editor, rename)
        assert.equal(column(await web.read(owner), doing).name, 'В процессе')
        await send({ ...access, role: 'viewer' })
        await assert.rejects(web.change(editor, rename), status(403))
        await assert.rejects(second.change(editor, move), status(403))
        assert.equal(column(await second.read(editor), doing).cards[0].id, card.id)
        await send({ ...access, role: 'remove' })
        const after = column(await web.read(owner), doing).cards
        assert.ok(after.every((c) => !c.assigneeIds.includes(editor.userId)))
        assert.equal(after[0].version, card.version + 1)
        assert.ok(!(await second.read(editor)).projects.some((p) => p.id === projectId))
        await assert.rejects(second.attachment(editor, withFile.attachments[0].id), status(404))
        await assert.rejects(send({ ...access, userId: owner.userId, role: 'remove' }), status(403))
        await assert.rejects(web.read({ userId: 'unknown' }), status(401))
      }
    )
  }
)
