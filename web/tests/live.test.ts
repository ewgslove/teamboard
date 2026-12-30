import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { test, type TestContext } from 'node:test'
import express from 'express'
import examples from '../../docs/mcp/examples.json' with { type: 'json' }
import { createOAuth, randomKey } from '../server/auth/oauth.ts'
import { apply } from '../server/demo/workspace.ts'
import { liveCore } from '../server/live.ts'
import { parseChange } from '../server/validation.ts'
import { defaultColumnSettings } from '../shared/columnSettings.ts'
import { ApiError, type Change, type Workspace } from '../shared/model.ts'

// Каждый тест получает свободный порт на этом компьютере. База и реальные ключи не нужны.
async function listen(t: TestContext, app: express.Express) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return 'http://127.0.0.1:' + address.port
}

const me = { id: 'student', name: 'Ирина' }
const actor = { userId: me.id, accessToken: 'test-token' }
const empty = { me, people: [], projects: [], invites: [] }
const change: Change = { requestId: randomUUID(), command: { type: 'createProject', name: 'Поддержка' } }
const status = (code: number) => (error: unknown) =>
  error instanceof ApiError && error.status === code && !error.message.includes(actor.accessToken)

test('MCP. Примеры пяти инструментов согласуются с HTTP-клиентом и командами доски', async (t) => {
  const { initial, list_projects, list_boards, create_card, get_board, move_card } = examples
  const user = { ...actor, userId: initial.me.id }
  const app = express()
  let snapshot: unknown = initial
  const writes: unknown[] = []
  app.use(express.json(), (req, res, next) => {
    if (req.get('Authorization') !== 'Bearer ' + user.accessToken) return res.sendStatus(401)
    next()
  })
  app.get('/v1/workspace', (_req, res) => res.json(snapshot))
  app.post('/v1/changes', (req, res) => {
    const example = [create_card, move_card][writes.length]
    writes.push(req.body)
    snapshot = example.response.workspace
    res.json(example.response)
  })
  const core = liveCore((await listen(t, app)) + '/v1')
  const state = await core.read(user)
  assert.deepEqual(state, initial)
  const summary = ({ id, name }: { id: string; name: string }) => ({ id, name })
  assert.deepEqual(list_projects.arguments, {})
  assert.deepEqual(list_projects.result, { projects: state.projects.map(summary) })
  const project = state.projects.find((p) => p.id === list_boards.arguments.projectId)
  assert.ok(project)
  assert.deepEqual(list_boards.result, { boards: project.boards.map(summary) })

  const create = parseChange(create_card.change)
  const move = parseChange(move_card.change)
  assert.notEqual(create.requestId, move.requestId)
  assert.deepEqual(create.command, {
    type: 'createCard', columnId: create_card.arguments.columnId,
    fields: { title: create_card.arguments.title, description: '', assigneeIds: [], dueDate: null, labels: [] },
  })
  assert.deepEqual(move.command, { type: 'moveCard', ...move_card.arguments })

  function checkCard(data: Workspace, expected: typeof create_card.result) {
    const board = data.projects.flatMap((p) => p.boards).find((b) => b.id === expected.boardId)
    assert.ok(board)
    const cards = board.columns.flatMap((col) => col.cards.map(({ id, title, version, assigneeIds }) =>
      ({ id, title, version, assigneeIds, boardId: board.id, columnId: col.id })))
    assert.deepEqual(cards, [expected])
    return board
  }

  // Встроенная доска генерирует случайный ID. Только для сравнения подставляем ID из примера.
  const created = await core.change(user, create)
  const generated = apply(state, state.me, create.command, [])
  const card = project.boards.flatMap((b) => b.columns).flatMap((c) => c.cards).find((c) => c.id === generated.id)
  assert.ok(card)
  card.id = created.id
  assert.deepEqual(created, { id: create_card.result.id, workspace: state })
  const afterCreate = await core.read(user)
  assert.deepEqual(afterCreate, state)
  const board = checkCard(afterCreate, create_card.result)
  assert.equal(board.id, get_board.arguments.boardId)
  assert.deepEqual(get_board.result, {
    ...summary(board),
    columns: board.columns.map((col) => ({
      ...summary(col),
      cards: col.cards.map(({ id, title, version, assigneeIds }) => ({ id, title, version, assigneeIds })),
    })),
  })

  const moved = await core.change(user, move)
  const saved = apply(state, state.me, move.command, [])
  assert.deepEqual(moved, { id: saved.id, workspace: state })
  assert.deepEqual(writes, [create_card.change, move_card.change])
  checkCard(moved.workspace, move_card.result)
  assert.throws(() => apply(state, state.me, move.command, []), status(409))
  assert.deepEqual(await core.read(user), state)
})

test('Live. Чтение, запись и файл используют адрес ядра и Bearer', async (t) => {
  const project = { id: 'course', name: 'Поддержка', members: [{ ...me, role: 'owner' }], boards: [] }
  const result = { id: project.id, workspace: { ...empty, projects: [project] } }
  const file = { name: 'Отчёт.txt', base64: Buffer.from('API').toString('base64') }
  const app = express()
  let received: unknown
  app.use(express.json(), (req, res, next) => {
    if (req.get('Authorization') !== 'Bearer ' + actor.accessToken) return res.sendStatus(401)
    next()
  })
  app.get('/v1/workspace', (_req, res) => res.json({ ...empty, internal: 'скрыто' }))
  app.post('/v1/changes', (req, res) => {
    received = req.body
    res.json(result)
  })
  app.get('/v1/files/report-1', (_req, res) => res.json(file))

  const core = liveCore((await listen(t, app)) + '/v1')
  assert.deepEqual(await core.read(actor), empty)
  assert.deepEqual(await core.change(actor, change), result)
  assert.deepEqual(received, change)
  assert.deepEqual(await core.attachment(actor, 'report-1'), file)
})

test('Live. Пользователь видит свои проекты, входящие и отправленные им приглашения', async (t) => {
  const other = { id: 'guest', name: 'Участник' }
  const project = (id: string, role: string, person = me) => ({
    id,
    name: id,
    members: [{ ...person, role }],
    boards: [],
  })
  const invite = (projectId: string, person = other) => ({
    projectId,
    projectName: projectId,
    person,
    role: 'editor',
    id: randomUUID(),
  })
  const owned = project('own', 'owner')
  const shared = project('team', 'viewer')
  const secret = project('private', 'owner', other)
  const outgoing = invite(owned.id)
  const incoming = invite(secret.id, me)
  const payload = {
    me,
    projects: [owned, shared, secret],
    invites: [outgoing, incoming, invite(shared.id), invite(secret.id)],
  }
  for (const links of [false, true]) {
    const app = express()
    const workspace = links ? { ...payload, inviteLinks: [] } : payload
    app.get('/workspace', (_req, res) => res.json(workspace))
    app.post('/changes', (_req, res) => res.json({ id: owned.id, workspace }))
    const core = liveCore(await listen(t, app))
    const data = await core.read(actor)
    assert.deepEqual(data.projects, [owned, shared])
    assert.deepEqual(data.invites, [outgoing, incoming])
    assert.equal(Object.hasOwn(data, 'inviteLinks'), links)
    assert.deepEqual((await core.change(actor, change)).workspace, data)
  }
})

test('Live. Адресное приглашение работает без каталога и без поддержки ссылок', async (t) => {
  const projectId = 'project'
  const project = { id: projectId, name: 'Проект', members: [{ ...me, role: 'owner' }], boards: [] }
  const data = { me: { ...me, name: ' \u200B ' }, projects: [project], invites: [] }
  const person = { id: randomUUID(), name: '' }
  const invitation = { id: randomUUID(), person, projectId, projectName: project.name, role: 'viewer' }
  const app = express()
  app.get('/workspace', (_req, res) => res.json(data))
  app.post('/changes', express.json(), (req, res) => {
    if (req.body.command.userId !== person.id) return res.sendStatus(404)
    res.json({ id: invitation.id, workspace: { ...data, invites: [invitation] } })
  })
  const core = liveCore(await listen(t, app))
  const before = await core.read(actor)
  assert.equal(Object.hasOwn(before, 'inviteLinks'), false)
  assert.deepEqual(before.people, [])
  assert.equal(before.me.name, 'Пользователь ' + me.id.slice(0, 6))
  const invite = (userId: string, role: 'viewer' | 'editor') =>
    core.change(actor, { requestId: randomUUID(), command: { type: 'invite', userId, projectId, role } })
  await assert.rejects(invite('unknown', 'viewer'), status(404))
  await assert.rejects(invite(person.id, 'editor'), status(502))
  const saved = await invite(person.id, 'viewer')
  assert.equal(saved.id, invitation.id)
  assert.ok(saved.workspace.invites[0].person.name.trim())
})

test('Live. Предпросмотр, создание, отзыв и вступление требуют подтверждения ядра', async (t) => {
  const projectId = 'project'
  const project = { id: projectId, name: 'Проект', members: [{ ...me, role: 'owner' }], boards: [] }
  const token = randomKey()
  const expiresAt = new Date(Date.now() + 86400000).toISOString()
  const link = { id: randomUUID(), projectId, role: 'viewer', expiresAt }
  const preview = { projectId, projectName: project.name, role: 'viewer', expiresAt }
  const workspace = {
    ...empty,
    projects: [project],
    inviteLinks: [
      { ...link, token, hash: 'скрыто' },
      { ...link, projectId: 'private' },
      { ...link, id: 'expired', expiresAt: new Date(0).toISOString() },
    ],
  }
  const app = express()
  let received: unknown
  let result: unknown = { id: link.id, workspace }
  let code = 200
  app.use(express.json(), (req, res, next) => {
    if (req.get('Authorization') !== 'Bearer ' + actor.accessToken) return res.sendStatus(401)
    received = req.body
    next()
  })
  app.post('/invitations/preview', (_req, res) => res.status(code).json({ ...preview, token }))
  app.post('/changes', (_req, res) => res.status(code).json(result))
  const core = liveCore(await listen(t, app))
  assert.deepEqual(await core.preview(actor, token), preview)
  assert.deepEqual(received, { token })
  for (const error of [401, 403, 404, 410, 502]) {
    code = error
    await assert.rejects(core.preview(actor, token), status(error === 410 ? 404 : error))
  }
  code = 200
  const create: Change = {
    requestId: randomUUID(),
    command: { type: 'createInviteLink', projectId, token, role: 'viewer' },
  }
  const revoke: Change = { requestId: randomUUID(), command: { type: 'revokeInviteLink', linkId: link.id } }
  const join: Change = {
    requestId: randomUUID(),
    command: { type: 'joinByLink', token, expectedRole: 'viewer' },
  }
  const created = await core.change(actor, create)
  assert.deepEqual(received, create)
  assert.deepEqual(created.workspace.inviteLinks, [link])
  await assert.rejects(core.change(actor, revoke), status(502))
  result = { id: link.id, workspace: { ...workspace, inviteLinks: [] } }
  await assert.rejects(core.change(actor, create), status(502))
  assert.equal((await core.change(actor, revoke)).id, link.id)
  assert.deepEqual(received, revoke)
  result = { id: projectId, workspace }
  await assert.rejects(core.change(actor, join), status(502))
  project.members[0].role = 'viewer'
  const joined = await core.change(actor, join)
  assert.deepEqual(received, join)
  assert.equal(joined.id, projectId)
  assert.deepEqual(joined.workspace.inviteLinks, [])
})

test('Live. Старую колонку можно читать, при записи ядро должно вернуть сохранённые настройки', async (t) => {
  const column = { id: 'todo', name: 'План', cards: [], settings: undefined as unknown }
  const board = { id: 'board', name: 'Доска', columns: [column] }
  const project = { id: 'course', name: 'Поддержка', members: [{ ...me, role: 'owner' }], boards: [board] }
  const workspace = { ...empty, projects: [project] }
  const settings = { icon: 'pin', color: 'purple', status: 'doing' } as const
  const update: Change = {
    requestId: randomUUID(),
    command: {
      type: 'updateColumn',
      columnId: column.id,
      expectedName: column.name,
      expectedSettings: defaultColumnSettings,
      name: column.name,
      settings,
    },
  }
  const create: Change = {
    requestId: randomUUID(),
    command: { type: 'createColumn', boardId: board.id, name: column.name, settings },
  }
  const rename: Change = {
    requestId: randomUUID(),
    command: { type: 'renameColumn', columnId: column.id, expectedName: 'Было', name: column.name },
  }
  const app = express()
  let received: unknown
  app.get('/workspace', (_req, res) => res.json(workspace))
  app.post('/changes', express.json(), (req, res) => {
    received = req.body
    res.json({ id: column.id, workspace })
  })
  const core = liveCore(await listen(t, app))
  const legacy = await core.read(actor)
  assert.equal(legacy.projects[0].boards[0].columns[0].settings, undefined)
  await assert.rejects(core.change(actor, create), status(502))
  await assert.rejects(core.change(actor, update), status(502))
  await assert.rejects(core.change(actor, rename), status(502))
  column.settings = { ...settings, color: 'blue' }
  await assert.rejects(core.change(actor, update), status(502))
  column.settings = settings
  assert.deepEqual(await core.change(actor, create), { id: column.id, workspace })
  assert.deepEqual(await core.change(actor, rename), { id: column.id, workspace })
  assert.deepEqual(await core.change(actor, update), { id: column.id, workspace })
  assert.deepEqual(received, update)
  column.id = 'other'
  await assert.rejects(core.change(actor, update), status(502))
  column.settings = { ...settings, icon: 'unknown' }
  await assert.rejects(core.read(actor), status(502))
})

test('Live. Без токена нет запроса, при отказе сохраняется код ошибки', async (t) => {
  const app = express()
  let requests = 0
  let refusal = 401
  app.use((_req, res) => {
    requests++
    res.status(refusal).json({ error: actor.accessToken })
  })
  const core = liveCore(await listen(t, app))
  await assert.rejects(core.read({ userId: me.id }), status(401))
  assert.equal(requests, 0)
  for (const code of [401, 403, 409, 502, 503]) {
    refusal = code
    await assert.rejects(core.change(actor, change), status(code === 503 ? 502 : code))
  }
  assert.equal(requests, 5)
})

test('Live. Повреждённые данные и перенаправление дают 502', async (t) => {
  const app = express()
  app.get('/workspace', (_req, res) => res.json({ ...empty, projects: null }))
  app.post('/changes', (_req, res) => res.json({ workspace: empty })) // Нет id результата.
  app.get('/files/broken', (_req, res) => res.json({ name: 'a', base64: '???' }))
  app.get('/files/old', (_req, res) => res.redirect('/files/new'))
  app.get('/files/new', (_req, res) => res.json({ name: 'a', base64: 'YQ==' }))
  const core = liveCore(await listen(t, app))
  await assert.rejects(core.read(actor), status(502))
  await assert.rejects(core.change(actor, change), status(502))
  await assert.rejects(core.attachment(actor, 'broken'), status(502))
  await assert.rejects(core.attachment(actor, 'old'), status(502))
})

test('Live. Обрыв соединения не переключает режим, повтор читает данные ядра', async (t) => {
  const app = express()
  let online = false
  app.get('/workspace', (req, res) => {
    if (!online) return req.socket.destroy()
    res.json(empty)
  })
  const core = liveCore(await listen(t, app))
  await assert.rejects(core.read(actor), status(502))
  online = true
  assert.deepEqual(await core.read(actor), empty)
})

test('AUT-20. Пример настроек Web указывает на ядро, опечатки видны до начала входа', () => {
  const example = parseEnv(readFileSync(new URL('../.env.example', import.meta.url), 'utf8'))
  assert.equal(example.AUTH_RESOURCE, 'urn:core:internal')
  const options = {
    mode: 'live' as const,
    origin: 'https://web.test',
    issuer: 'https://auth.test',
    clientId: 'web',
  }
  assert.doesNotThrow(() => createOAuth({ ...options, resource: example.AUTH_RESOURCE }))
  for (const resource of [
    'urn:corp:internal',
    'urn:cor\u0435:internal',
    'urn:core:internal ',
    'invalid',
    options.issuer,
    options.issuer + '/',
  ]) {
    assert.throws(() => createOAuth({ ...options, resource }), /AUTH_RESOURCE/)
  }
})

test('AUT-26. Страница Web и серверное подтверждение устройства разделены по пути', async (t) => {
  const app = express()
  const origin = await listen(t, app)
  const options = { mode: 'live' as const, origin, issuer: origin, clientId: 'web', resource: 'urn:test' }
  assert.equal(createOAuth(options).deviceUrl, origin + '/oauth2/device/confirm')
  assert.equal(createOAuth({ ...options, deviceBase: origin + '/' }).deviceUrl, origin + '/oauth2/device/confirm')
  assert.throws(() => createOAuth({ ...options, deviceBase: 'http://remote.test' }), /HTTP/)

  app.get('/.well-known/oauth-authorization-server', (_req, res) =>
    res.json({
      issuer: origin,
      authorization_endpoint: origin + '/authorize',
      token_endpoint: origin + '/token',
      jwks_uri: origin + '/keys',
    })
  )
  const deviceBase = await listen(t, express())
  const oauth = createOAuth({ ...options, deviceBase })
  assert.equal(oauth.deviceUrl, deviceBase + '/oauth2/device/confirm')
  const url = new URL(await oauth.authorize('github', 'test-state', 'test-verifier'))
  assert.equal(url.origin, origin)
  assert.equal(url.searchParams.get('resource'), options.resource)
  assert.equal(url.searchParams.get('redirect_uri'), origin + '/login/callback')
})
