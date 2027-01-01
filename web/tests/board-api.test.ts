import assert from 'node:assert/strict'
import test from 'node:test'
import { z } from 'zod'
import api from '../../docs/api/openapi.json' with { type: 'json' }
import mcp from '../../docs/mcp/examples.json' with { type: 'json' }
import { apply, type State } from '../server/demo/workspace.ts'
import { invitationPreview, parseChange } from '../server/validation.ts'
import { ApiError, type Command, type Workspace } from '../shared/model.ts'

// Zod читает локальные ссылки JSON Schema через $defs. Сам файл остаётся обычным OpenAPI.
const definitions = JSON.parse(
  JSON.stringify(api.components.schemas).replaceAll('#/components/schemas/', '#/$defs/')
)
function validator(ref: string) {
  assert.ok(ref.startsWith('#/components/schemas/'))
  return z.fromJSONSchema({ $ref: ref.replace('#/components/schemas/', '#/$defs/'), $defs: definitions })
}

const json = 'application/json'
const read = api.paths['/workspace'].get.responses[200].content[json]
const write = api.paths['/changes'].post
const changes = write.requestBody.content[json]
const replies = write.responses[200].content[json]
const change = validator(changes.schema.$ref)

test('OpenAPI. Все маршруты используют токен ядра и существующие схемы ошибок', () => {
  assert.deepEqual(api.security, [{ coreBearer: [] }])
  assert.equal(api.components.securitySchemes.coreBearer.scheme, 'bearer')
  for (const route of Object.values(api.paths)) {
    for (const operation of Object.values(route)) {
      assert.ok(!('security' in operation))
      assert.ok('401' in operation.responses && '403' in operation.responses)
      for (const [status, response] of Object.entries(operation.responses)) {
        if (status === '200') continue
        assert.deepEqual(response, { $ref: `#/components/responses/Error${status}` })
        assert.ok(Object.hasOwn(api.components.responses, `Error${status}`))
      }
    }
  }
})

test('OpenAPI. Все команды Web имеют примеры, которые принимает и схема, и обработчик', () => {
  const examples: Record<Command['type'], unknown> = changes.examples
  const types = new Set<string>()
  for (const [key, { value }] of Object.entries(changes.examples)) {
    assert.deepEqual(change.parse(value), value, key)
    const parsed = parseChange(value)
    assert.deepEqual(parsed, value)
    assert.ok(Object.hasOwn(examples, parsed.command.type))
    types.add(parsed.command.type)
  }
  const { Command: command, ...schemas } = api.components.schemas
  const expected = command.oneOf.map(({ $ref }) => {
    const name = $ref.split('/').at(-1)!
    const schema = schemas[name as keyof typeof schemas]
    assert.ok('properties' in schema && 'type' in schema.properties)
    return schema.properties.type.const
  })
  assert.deepEqual([...types].sort(), expected.sort())
  assert.deepEqual(changes.examples.createCard.value, mcp.create_card.change)
  assert.deepEqual(replies.examples.createCard.value, mcp.create_card.response)
})

test('OpenAPI. Чтение, приглашения, вложения, записи и ошибки соответствуют схемам ответов', () => {
  const preview = api.paths['/invitations/preview'].post
  const request = preview.requestBody.content[json]
  invitationPreview.parse(request.examples.preview.value)
  const media = [
    request, read, replies, preview.responses[200].content[json],
    api.paths['/files/{id}'].get.responses[200].content[json],
    ...Object.values(api.components.responses).map((response) => response.content[json]),
  ]
  for (const { schema, examples } of media) {
    const validate = validator(schema.$ref)
    for (const { value } of Object.values(examples)) assert.deepEqual(validate.parse(value), value)
  }
  assert.deepEqual(read.examples.initial.value, mcp.initial)
  assert.equal(read.examples.invited.value.invites[0].person.id, read.examples.invited.value.me.id)
  for (const { status, body } of mcp.errors) {
    const key = `Error${status}` as keyof typeof api.components.responses
    validator(api.components.responses[key].content[json].schema.$ref).parse(body)
  }
})

test('OpenAPI. После назначения исполнителя перенос с прежней версией отклоняется', () => {
  const { me, projects, invites } = validator(read.schema.$ref).parse(
    structuredClone(read.examples.initial.value)
  ) as Workspace
  const state: State = { projects, invites }
  const snapshot = () => ({ me, people: [], projects: state.projects, invites: state.invites })
  for (const type of ['createCard', 'updateCard', 'moveCard'] as const) {
    const { command } = parseChange(changes.examples[type].value)
    if (type === 'moveCard') {
      const stale = parseChange(mcp.move_card.change).command
      const before = structuredClone(state)
      assert.throws(() => apply(state, me, stale, []), (e) => e instanceof ApiError && e.status === 409)
      assert.deepEqual(state, before)
    }
    const { id } = apply(state, me, command, [])
    const expected = replies.examples[type].value
    if (type === 'createCard') {
      const card = state.projects[0].boards[0].columns[0].cards[0]
      assert.equal(card.id, id)
      card.id = expected.id // После создания следующие команды ссылаются на ID из примера.
    } else assert.equal(id, expected.id)
    assert.deepEqual(snapshot(), expected.workspace)
  }
})

test('OpenAPI. Некорректные изменения отклоняются до записи', () => {
  const { moveCard, updateCard, attachFile } = changes.examples
  const move = moveCard.value.command
  const edit = updateCard.value.command
  for (const value of [
    { ...moveCard.value, requestId: 'abc' },
    { ...moveCard.value, command: { ...move, version: 0 } },
    { ...moveCard.value, command: { ...move, userId: 'member-2' } },
    { ...moveCard.value, files: attachFile.value.files },
    { ...updateCard.value, command: { ...edit, removeFiles: ['file-1', 'file-1'] } },
    { ...attachFile.value, files: [{ name: 'folder/notes.txt', base64: 'T0s=' }] },
    { ...attachFile.value, files: [{ name: '   ', base64: 'T0s=' }] },
    { ...attachFile.value, files: Array(6).fill(attachFile.value.files[0]) },
  ]) {
    assert.equal(change.safeParse(value).success, false)
    assert.throws(() => parseChange(value), (e) => e instanceof ApiError && e.status === 400)
  }
})
