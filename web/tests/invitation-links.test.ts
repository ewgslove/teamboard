import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test, { type TestContext } from 'node:test'
import { Pool } from 'pg'
import { makeApp } from '../server/app.ts'
import { digest, randomKey } from '../server/auth/oauth.ts'
import { createDemoCore } from '../server/demo/index.ts'
import { liveCore } from '../server/live.ts'
import { parseChange } from '../server/validation.ts'
import { ApiError, type Change, type Command, type Core, type Workspace } from '../shared/model.ts'

const database = process.env.TEST_DATABASE_URL
const owner = { userId: 'member-1' }
const editor = { userId: 'member-2' }
const viewer = { userId: 'member-4' }
const guest = { userId: 'member-5' }
const status = (code: number) => (error: unknown) => error instanceof ApiError && error.status === code
const origin = 'https://web.test'
const profileRequest = (name: string) => ({ name, requestId: randomUUID() })

function request(command: Command): Change {
  return parseChange({ requestId: randomUUID(), command })
}

const issue = (projectId: string, token: string, role: 'editor' | 'viewer' = 'viewer') =>
  request({ type: 'createInviteLink', projectId, token, role })
const join = (token: string, expectedRole: 'editor' | 'viewer' = 'viewer') =>
  request({ type: 'joinByLink', token, expectedRole })

async function start(t: TestContext, pool: Pool, core: Core, mode: 'demo' | 'live' = 'demo') {
  const options =
    mode === 'demo'
      ? { mode, origin }
      : { mode, origin, issuer: 'https://auth.test', resource: 'urn:test', clientId: 'web' }
  const app = await makeApp(pool, options, core)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return (path: string, cookie = '', post?: object, expected = '') =>
    fetch('http://127.0.0.1:' + address.port + '/api/' + path, {
      method: post ? 'POST' : 'GET',
      headers: { origin, cookie, 'Content-Type': 'application/json', 'X-Teamboard-User': expected },
      body: JSON.stringify(post),
    })
}

function cookieOf(res: Response, name: string) {
  const line = res.headers.getSetCookie().findLast((s) => s.startsWith('__Host-tb_' + name + '='))
  assert.ok(line)
  assert.match(line, /HttpOnly/)
  assert.match(line, /Secure/)
  assert.match(line, /SameSite=Lax/)
  return line.split(';')[0]
}

test('Ссылки допускают только ключи из 32 байт и роли участника или наблюдателя', () => {
  const token = randomKey()
  for (const bad of [token.slice(1), token + '=', '/'.repeat(43), token.slice(0, 42) + 'B']) {
    assert.throws(() => issue('project-1', bad), status(400))
    assert.throws(() => join(bad), status(400))
  }
  for (const command of [
    { type: 'createInviteLink', token, projectId: 'project-1', role: 'owner' },
    { type: 'joinByLink', token },
    { type: 'joinByLink', token, expectedRole: 'owner' },
    { type: 'joinByLink', token, expectedRole: 'viewer', role: 'editor' },
    { type: 'joinByLink', token, expectedRole: 'viewer', userId: owner.userId },
    { type: 'revokeInviteLink', linkId: '' },
  ])
    assert.throws(() => parseChange({ requestId: randomUUID(), command }), status(400))
})

test('Приглашения между двумя экземплярами Web', { skip: !database }, async (t) => {
  const schema = 'links_' + randomUUID().replaceAll('-', '')
  const admin = new Pool({ connectionString: database })
  const url = new URL(database!)
  url.searchParams.set('options', '-c search_path=' + schema)
  const pools = [1, 2].map(() => new Pool({ connectionString: url.href }))
  t.after(async () => {
    await Promise.all(pools.map((p) => p.end()))
    try {
      await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
    } finally {
      await admin.end()
    }
  })
  await admin.query('CREATE SCHEMA ' + schema)
  // Промежуточная версия уже сохраняла профили, но без идентификаторов запросов.
  const oldBrowser = randomKey()
  const oldProfile = { id: randomUUID(), name: 'Первый профиль' }
  await pools[0].query(`CREATE TABLE web_demo_profiles (
      id text PRIMARY KEY, name text NOT NULL, browser_hash text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`)
  await pools[0].query('INSERT INTO web_demo_profiles (id, name, browser_hash) VALUES ($1, $2, $3)', [
    oldProfile.id,
    oldProfile.name,
    digest('demo|||:' + oldBrowser),
  ])
  const [web, second] = await Promise.all(pools.map(createDemoCore))
  const [from, to] = await Promise.all([start(t, pools[0], web), start(t, pools[1], second)])
  const send = (change: Change) => web.change(owner, change)
  const projectId = 'project-1'
  const browser = async () => cookieOf(await from('session'), 'demo_profiles')

  await t.test('После обновления старый профиль по-прежнему доступен только своему браузеру', async () => {
    const cookie = '__Host-tb_demo_profiles=' + oldBrowser
    const own = await (await from('session', cookie)).json()
    assert.equal(own.users.length, 6)
    assert.deepEqual(own.users[5], oldProfile)
    const body = { userId: oldProfile.id }
    assert.equal((await to('demo/login', cookie, body)).status, 204)
    assert.equal((await from('demo/login', await browser(), body)).status, 400)
    await pools[0].query('UPDATE web_demo_browsers SET expires_at = now() WHERE browser_hash = $1', [
      digest('demo|||:' + oldBrowser),
    ])
    assert.equal((await to('demo/login', cookie, body)).status, 400)
    assert.equal((await from('demo/profile', cookie, profileRequest('Тест'))).status, 400)
    const refreshed = await to('session', cookie)
    assert.notEqual(cookieOf(refreshed, 'demo_profiles'), cookie)
    assert.equal((await refreshed.json()).users.length, 5)
  })

  await t.test('Рабочий режим не позволяет создать локальную сессию', async () => {
    const live = await start(t, pools[0], liveCore('https://core.test'), 'live')
    assert.equal((await live('demo/profile', '', profileRequest('Пользователь'))).status, 400)
    assert.equal((await live('demo/login', '', owner)).status, 400)
    assert.deepEqual(await (await live('session')).json(), { mode: 'live', signedIn: false, users: [] })
  })

  await t.test('Только владелец видит и отзывает свои ссылки. Повтор POST безопасен', async () => {
    const token = randomKey()
    const create = issue(projectId, token)
    for (const actor of [editor, viewer, guest])
      await assert.rejects(second.change(actor, create), status(403))
    const [a, b] = await Promise.all([send(create), second.change(owner, create)])
    assert.equal(a.id, b.id)
    assert.notEqual(a.id, token)
    const expiresAt = a.workspace.inviteLinks![0].expiresAt
    assert.ok(Math.abs(Date.parse(expiresAt) - Date.now() - 7 * 86400000) < 30000)
    const link = { id: a.id, projectId, role: 'viewer', expiresAt }
    assert.deepEqual((await second.read(owner)).inviteLinks, [link])
    const stored = JSON.stringify((await pools[0].query('SELECT document FROM web_demo_state')).rows[0])
    assert.equal(stored.includes(token), false)
    assert.ok(stored.includes(digest(token)))
    await assert.rejects(send(issue(projectId, token)), status(409))
    const revoke = request({ type: 'revokeInviteLink', linkId: a.id })
    for (const actor of [editor, viewer, guest]) {
      assert.deepEqual((await second.read(actor)).inviteLinks, [])
      await assert.rejects(second.change(actor, revoke), status(403))
    }
    await assert.rejects(second.preview({ userId: 'missing' }, token), status(401))
    await assert.rejects(second.change(editor, join(token)), status(409))
    await send(revoke)
    assert.deepEqual((await send(revoke)).workspace.inviteLinks, [])
    await assert.rejects(second.preview(guest, token), status(404))
    await assert.rejects(second.change(guest, join(token)), status(404))
    await assert.rejects(send(issue(projectId, token)), status(409))
  })

  await t.test('Просроченная ссылка не попадает в снимок и не даёт доступ', async () => {
    const token = randomKey()
    const { id } = await send(issue(projectId, token))
    const { document } = (await pools[0].query('SELECT document FROM web_demo_state')).rows[0]
    document.links.find((l: { id: string }) => l.id === id).expiresAt = new Date(0).toISOString()
    await pools[0].query('UPDATE web_demo_state SET document = $1', [document])
    assert.deepEqual((await second.read(owner)).inviteLinks, [])
    await assert.rejects(web.preview(guest, token), status(404))
    await assert.rejects(second.change(guest, join(token)), status(404))
  })

  await t.test(
    'Одну ссылку может использовать ровно один человек, повтор не восстанавливает доступ',
    async () => {
      const project = (await send(request({ type: 'createProject', name: 'Планирование' }))).id
      const token = randomKey()
      await send(issue(project, token))
      await assert.rejects(second.change(guest, join(token, 'editor')), status(409))
      const change = join(token)
      const results = await Promise.allSettled([web.change(editor, change), second.change(guest, change)])
      const rejected = results.find((result) => result.status === 'rejected')
      assert.ok(rejected && status(404)(rejected.reason))
      const winner = results[0].status === 'fulfilled' ? editor : guest
      const repeated = await second.change(winner, change)
      assert.equal(repeated.id, project)
      const members = repeated.workspace.projects.find((p) => p.id === project)!.members
      assert.equal(members.length, 2)
      assert.equal(members.find((m) => m.id === winner.userId)?.role, 'viewer')
      await assert.rejects(second.preview(guest, token), status(404))
      await assert.rejects(web.change(winner, join(token)), status(404))
      await send(request({ type: 'access', projectId: project, userId: winner.userId, role: 'remove' }))
      await assert.rejects(second.change(winner, change), status(403))
    }
  )

  await t.test('Имя должно быть видимым. Пробелы и невидимые символы не заменяют имя', async () => {
    const cookie = await browser()
    const path = 'demo/profile'
    for (const name of ['', ' ', 'А'.repeat(65), '\u200B', '\u200D', '\u2800', '\u3164', ' \u200B\uFE0F ']) {
      assert.equal((await from(path, cookie, profileRequest(name))).status, 400)
    }
    assert.equal((await from(path, cookie, { name: 'Тест' })).status, 400)
    assert.equal((await from(path, cookie, { ...profileRequest('Тест'), id: owner.userId })).status, 400)
    assert.equal((await to(path, cookie, profileRequest('🧑‍💻'))).status, 204)
    const users = (await (await from('session', cookie)).json()).users
    assert.equal(users.length, 6)
    assert.equal(users[5].name, '🧑‍💻')
  })

  await t.test('При потере ответа и одновременном повторе новый профиль остаётся единственным', async () => {
    const device = await browser()
    const path = 'demo/profile'
    const create = profileRequest('Первый тест')
    assert.equal((await from(path, '', create)).status, 400)
    const unknown = '__Host-tb_demo_profiles=' + randomKey()
    assert.equal((await from(path, unknown, create)).status, 400)
    const pending = await Promise.all([from(path, device, create), to(path, device, create)])
    // У первого ответа утрачены все заголовки, у клиента остаётся только исходная cookie браузера.
    const retry = await to(path, device, create)
    const ids = new Set<string>()
    for (const response of [...pending, retry]) {
      assert.equal(response.status, 204)
      const { me } = await (await from('workspace', cookieOf(response, 'session'))).json()
      assert.equal(me.name, create.name)
      ids.add(me.id)
    }
    assert.equal(ids.size, 1)
    const own = await (await to('session', device)).json()
    assert.equal(own.users.length, 6)
    assert.ok(ids.has(own.users[5].id))
    assert.equal((await from(path, device, { ...create, name: 'Другое имя' })).status, 409)
    const other = await browser()
    const prior = cookieOf(await to('demo/login', other, viewer), 'session')
    const collision = await from(path, other + '; ' + prior, create)
    assert.equal(collision.status, 409)
    assert.equal(collision.headers.get('set-cookie'), null)
    assert.equal((await (await to('workspace', prior)).json()).me.id, viewer.userId)
    assert.equal((await (await from('session', other)).json()).users.length, 5)
  })

  await t.test('Сбой выдачи сессии не создаёт профиль и не завершает прежний вход', async (t) => {
    const device = await browser()
    const prior = cookieOf(await from('demo/login', device, owner), 'session')
    const cookie = device + '; ' + prior
    const request = profileRequest('После повтора')
    const log = t.mock.method(console, 'error', () => {})
    await pools[0].query(
      'ALTER TABLE web_sessions ADD CONSTRAINT test_reject_session CHECK (false) NOT VALID'
    )
    try {
      const failed = await from('demo/profile', cookie, request)
      assert.equal(failed.status, 500)
      assert.equal(failed.headers.get('set-cookie'), null)
      assert.deepEqual(log.mock.calls[0].arguments, ['Ошибка Web', 'error', '23514'])
    } finally {
      await pools[0].query('ALTER TABLE web_sessions DROP CONSTRAINT test_reject_session')
    }
    assert.equal((await (await to('session', cookie)).json()).users.length, 5)
    assert.equal((await (await to('workspace', prior)).json()).me.id, owner.userId)
    const retry = await to('demo/profile', cookie, request)
    assert.equal(retry.status, 204)
    assert.equal((await from('workspace', prior)).status, 401)
    const own = await (await from('session', device)).json()
    assert.equal(own.users.length, 6)
    assert.equal(own.users[5].name, request.name)
    assert.deepEqual((await (await from('workspace', cookieOf(retry, 'session'))).json()).me, own.users[5])
  })

  await t.test('При понижении роли новые и повторные запросы не меняют карточки обеих досок', async () => {
    const boards = async () => (await web.read(owner)).projects.find((p) => p.id === projectId)!.boards
    const changeRole = (role: 'viewer' | 'editor') =>
      send(request({ type: 'access', projectId, userId: editor.userId, role }))
    const move = (cardId: string, version: number, columnId: string) =>
      request({ type: 'moveCard', cardId, version, columnId })
    const session = cookieOf(await to('demo/login', '', editor), 'session')
    const post = (body: Change) => to('changes', session, body, editor.userId)
    const forward = [move('card-1', 1, 'doing'), move('card-14', 1, 'selected')]
    const back = [move('card-1', 2, 'backlog'), move('card-14', 2, 'ideas')]
    for (const body of forward) assert.equal((await post(body)).status, 200)
    const before = await boards()
    await changeRole('viewer')
    for (const body of [...forward, ...back]) assert.equal((await post(body)).status, 403)
    assert.deepEqual(await boards(), before)
    await changeRole('editor')
    for (const body of back) assert.equal((await post(body)).status, 200)
    const after = await boards()
    for (const [i, id] of ['card-1', 'card-14'].entries()) {
      assert.equal(before[i].columns[1].cards.find((c) => c.id === id)?.version, 2)
      assert.equal(after[i].columns[0].cards.find((c) => c.id === id)?.version, 3)
    }
    assert.deepEqual(after[2], before[2])
  })

  await t.test(
    'Дополнительные профили доступны только своему браузеру и принимают приглашения по ID',
    async () => {
      const path = 'demo/profile'
      const device = await browser()
      const first = await from(path, device, profileRequest('  Первый участник  '))
      assert.equal(first.status, 204)
      const session = cookieOf(first, 'session')
      const me = ((await (await to('workspace', session)).json()) as Workspace).me
      assert.equal(me.name, 'Первый участник')
      assert.match(me.id, /^[\da-f-]{36}$/)
      const again = await to(path, device + '; ' + session, profileRequest('Второй участник'))
      assert.equal(again.status, 204)
      assert.equal((await to('workspace', session)).status, 401)
      const own = await (await from('session', device)).json()
      assert.equal(own.users.length, 7)
      assert.deepEqual(own.users[5], me)
      assert.equal(own.users[6].name, 'Второй участник')
      const other = await browser()
      assert.equal((await to(path, other, profileRequest('Другой браузер'))).status, 204)
      const foreign = await (await from('session', other)).json()
      assert.equal(foreign.users.length, 6)
      assert.equal(JSON.stringify(foreign).includes(me.id), false)
      const known = { userId: me.id }
      for (const cookie of ['', other]) {
        assert.equal((await to('demo/login', cookie, known)).status, 400)
      }
      const seed = await to('demo/login', device + '; ' + cookieOf(again, 'session'), owner)
      const back = await from('demo/login', device + '; ' + cookieOf(seed, 'session'), known)
      assert.equal(back.status, 204)
      assert.deepEqual((await (await to('workspace', cookieOf(back, 'session'))).json()).me, me)
      assert.equal(JSON.stringify(await web.read(owner)).includes(me.id), false)
      assert.equal((await second.read(known)).people.length, 5)
      const invite = request({ type: 'invite', projectId, userId: me.id, role: 'editor' })
      const sent = await send(invite)
      assert.ok(sent.workspace.invites.some((i) => i.id === sent.id && i.person.id === me.id))
      assert.ok((await second.read(known)).invites.some((i) => i.id === sent.id))
      assert.deepEqual((await second.read(editor)).invites, [])
      await second.change(known, request({ type: 'respond', inviteId: sent.id, accept: true }))
      assert.ok((await web.read(known)).projects.some((p) => p.id === projectId))
      const { rows } = await pools[0].query('SELECT browser_hash FROM web_demo_profiles WHERE id = $1', [
        me.id,
      ])
      assert.ok(rows[0].browser_hash && !device.includes(rows[0].browser_hash))
    }
  )

  await t.test(
    'Предпросмотр без вступления, ограничение прав и повторная проверка роли при подтверждении',
    async () => {
      const profile = await to('demo/profile', await browser(), profileRequest('Приглашённый'))
      const cookie = cookieOf(profile, 'session')
      const { me } = (await (await from('workspace', cookie)).json()) as Workspace
      const invite = request({ type: 'invite', projectId, userId: me.id, role: 'viewer' })
      const sent = await send(invite)
      const token = randomKey()
      const { workspace } = await send(issue(projectId, token, 'editor'))
      const path = 'invitations/preview'
      assert.equal((await from(path, '', { token })).status, 401)
      assert.equal((await from(path, cookie, { token }, owner.userId)).status, 401)
      assert.equal((await from(path, cookie, { token: 'bad' })).status, 400)
      assert.equal((await from(path, cookie, { token, role: 'owner' })).status, 400)
      const preview = await from(path, cookie, { token }, me.id)
      assert.equal(preview.status, 200)
      assert.match(preview.headers.get('cache-control')!, /no-store/)
      assert.deepEqual(await preview.json(), {
        projectId,
        projectName: workspace.projects.find((p) => p.id === projectId)!.name,
        role: 'viewer',
        expiresAt: workspace.inviteLinks![0].expiresAt,
      })
      assert.deepEqual((await web.read({ userId: me.id })).projects, [])
      assert.equal((await to('changes', cookie, join(token, 'editor'), me.id)).status, 409)
      await send(request({ type: 'cancelInvite', inviteId: sent.id }))
      assert.equal((await to('changes', cookie, join(token), me.id)).status, 409)
      assert.equal((await (await to(path, cookie, { token })).json()).role, 'editor')
      await send(request(invite.command))
      const change = join(token)
      const joined = await to('changes', cookie, change, me.id)
      assert.equal(joined.status, 200)
      assert.equal((await joined.json()).id, projectId)
      assert.equal((await from('changes', cookie, change, me.id)).status, 200)
      assert.equal((await from(path, cookie, { token })).status, 404)
      const another = randomKey()
      await send(issue(projectId, another, 'editor'))
      assert.equal((await to('changes', cookie, join(another, 'editor'))).status, 409)
      const updated = await second.read(owner)
      assert.deepEqual(updated.invites, [])
      assert.equal(updated.inviteLinks?.length, 1)
      const project = updated.projects.find((p) => p.id === projectId)!
      assert.deepEqual(
        project.members.filter((m) => m.id === me.id),
        [{ ...me, role: 'viewer' }]
      )
    }
  )
})
