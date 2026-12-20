import { z } from 'zod'
import { columnColors, columnIcons, columnStatuses } from '../shared/columnSettings.ts'
import { ApiError, type Change } from '../shared/model.ts'

const maxBytes = 5 * 1024 * 1024
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const version = z.int().positive()
const role = z.enum(['editor', 'viewer'])
// PostgreSQL jsonb не принимает нулевой символ и одиночные суррогаты Unicode.
const text = z.string().regex(/^[^\u0000\p{Surrogate}]*$/u)
const name = text.trim().min(1).max(80)
const different = (values: string[]) => new Set(values).size === values.length

// 32 случайных байта без заполнения. Исключаем неоднозначную запись последнего символа.
const token = z
  .string()
  .refine((s) => s.length === 43 && Buffer.from(s, 'base64url').toString('base64url') === s)
export const invitationPreview = z.strictObject({ token })
// Знаки соединения внутри эмодзи допустимы, но невидимые символы сами по себе не образуют имя.
export function hasVisibleName(value: string) {
  return /[^\p{Separator}\p{Other}\p{Mark}\p{Default_Ignorable_Code_Point}\u2800]/u.test(value)
}

export const demoProfile = z.strictObject({
  requestId: z.uuid(),
  name: text
    .trim()
    .min(1)
    .max(64)
    .regex(/^[^\p{Cc}\p{Bidi_Control}]+$/u)
    .refine(hasVisibleName),
})

const fields = z.strictObject({
  title: text.trim().min(1).max(200),
  description: text.max(5000),
  assigneeIds: z.array(id).refine(different),
  dueDate: z.iso.date().nullable(),
  labels: z.array(text.trim().min(1).max(32)).max(10).refine(different),
})

export const columnSettingsSchema = z.strictObject({
  icon: z.enum(columnIcons),
  color: z.enum(columnColors),
  status: z.enum(columnStatuses),
})

const command = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('createProject'), name }),
  z.strictObject({ type: z.literal('createBoard'), projectId: id, name }),
  z.strictObject({
    type: z.literal('createColumn'),
    boardId: id,
    name,
    settings: columnSettingsSchema.optional(),
  }),
  z.strictObject({ type: z.literal('renameColumn'), columnId: id, expectedName: name, name }),
  z.strictObject({
    type: z.literal('updateColumn'),
    columnId: id,
    expectedName: name,
    expectedSettings: columnSettingsSchema,
    name,
    settings: columnSettingsSchema,
  }),
  z.strictObject({ type: z.literal('moveColumn'), columnId: id, beforeId: id.optional() }),
  z.strictObject({ type: z.literal('invite'), projectId: id, userId: id, role }),
  z.strictObject({ type: z.literal('createInviteLink'), projectId: id, role, token }),
  z.strictObject({ type: z.literal('revokeInviteLink'), linkId: id }),
  z.strictObject({ type: z.literal('joinByLink'), token, expectedRole: role }),
  z.strictObject({ type: z.literal('respond'), inviteId: id, accept: z.boolean() }),
  z.strictObject({ type: z.literal('cancelInvite'), inviteId: id }),
  z.strictObject({
    type: z.literal('access'),
    projectId: id,
    userId: id,
    role: role.or(z.literal('remove')),
  }),
  z.strictObject({ type: z.literal('createCard'), columnId: id, fields }),
  z.strictObject({
    type: z.literal('updateCard'),
    cardId: id,
    version,
    fields,
    columnId: id,
    removeFiles: z.array(id).max(5).refine(different),
  }),
  z.strictObject({
    type: z.literal('moveCard'),
    cardId: id,
    version,
    columnId: id,
    beforeId: id.optional(),
  }),
])

const file = z.strictObject({
  name: text
    .trim()
    .min(1)
    .max(255)
    .regex(/^[^/\\\p{Cc}]+$/u),
  base64: z.string().refine((value) => {
    if (value.length > 4 * Math.ceil(maxBytes / 3)) return false
    const bytes = Buffer.from(value, 'base64')
    return bytes.length <= maxBytes && bytes.toString('base64') === value
  }),
})

const change = z.strictObject({
  requestId: z.uuid(),
  command,
  files: z.array(file).max(5).optional(),
})

const hints: Record<string, string> = {
  token: 'Проверьте ссылку приглашения.',
  userId: 'Проверьте ID пользователя Teamboard.',
  name: 'Введите название длиной до 80 символов.',
  expectedName: 'Обновите страницу и откройте колонку заново.',
  expectedSettings: 'Обновите страницу и откройте настройки колонки заново.',
  settings: 'Проверьте значок, цвет и статус колонки.',
  title: 'Введите название задачи длиной до 200 символов.',
  description: 'Сократите описание до 5000 символов.',
  labels: 'Добавьте до 10 разных меток длиной до 32 символов.',
  assigneeIds: 'Проверьте список исполнителей и уберите повторы.',
  dueDate: 'Укажите дату в формате ГГГГ-ММ-ДД или очистите поле.',
  files: 'Проверьте вложения. Допускается до 5 файлов по 5 МиБ каждый.',
}

export function parseChange(input: unknown): Change {
  const result = change.safeParse(input)
  if (!result.success) {
    const field = result.error.issues[0]?.path.find((key) => Object.hasOwn(hints, key))
    throw new ApiError(
      400,
      typeof field === 'string' ? hints[field] : 'Проверьте поля формы и повторите попытку.'
    )
  }
  const action = result.data.command.type
  if (result.data.files?.length && action !== 'createCard' && action !== 'updateCard') {
    throw new ApiError(400, 'Файл можно прикрепить только к задаче.')
  }
  return result.data
}
