import { readFileSync } from 'node:fs'
import { defaultColumnSettings } from '../shared/columnSettings.ts'
import type { Card, Person, Project } from '../shared/model.ts'
import { demoProfiles } from '../shared/demoProfiles.ts'

export const people: Person[] = demoProfiles.map(({ id, name }) => ({ id, name }))

const photo = (path: string) =>
  readFileSync(new URL('./fixtures/' + path, import.meta.url)).toString('base64')
export const seedFiles: Record<string, { name: string; base64: string }> = {
  'file-cover': { name: 'Обложка.jpg', base64: photo('cover.jpg') },
  'file-desk': { name: 'Рабочее место.jpg', base64: photo('desk.jpg') },
  'file-api': {
    name: 'Пример карточки.json',
    base64: Buffer.from(
      JSON.stringify(
        {
          id: 'card-1',
          boardId: 'board-1',
          columnId: 'doing',
          title: 'Подготовить отчёт',
          assigneeIds: ['member-1'],
        },
        null,
        2
      )
    ).toString('base64'),
  },
}

// Даты рассчитываются один раз при создании команды.
function card(
  id: number,
  title: string,
  labels: string[],
  members: number[],
  days: number | null,
  description = '',
  file?: string
): Card {
  const date = new Date(Date.now() + (days ?? 0) * 86400000)
  const value = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(date)
  return {
    id: 'card-' + id,
    title,
    labels,
    description,
    version: 1,
    assigneeIds: members.map((n) => 'member-' + n),
    dueDate: days === null ? null : value,
    attachments: file
      ? [{ id: file, name: seedFiles[file].name, size: Buffer.from(seedFiles[file].base64, 'base64').length }]
      : [],
  }
}

export const releaseBoardName = 'План релиза'
export const initialProjectName = 'Команда разработки'
export const initialStandTitle = 'Подготовить стенд для показа'

export function seedProjects(): Project[] {
  return [
    {
      id: 'project-1',
      name: initialProjectName,
      members: people
        .slice(0, 4)
        .map((person, i) => ({ ...person, role: i === 0 ? 'owner' : i === 3 ? 'viewer' : 'editor' })),
      boards: [
        {
          id: 'board-1',
          name: 'Первая версия',
          columns: [
            {
              id: 'backlog',
              name: 'К выполнению',
              settings: { ...defaultColumnSettings },
              cards: [
                card(
                  1,
                  'Собрать сценарии для Telegram-бота',
                  ['Telegram'],
                  [2],
                  3,
                  'Создание задачи, выбор доски и смена исполнителя.'
                ),
                card(2, 'Добавить фильтры по сроку и участникам', ['Web', 'Дизайн'], [1, 3], 5),
                card(
                  3,
                  'Описать формат ответа API',
                  ['Ядро'],
                  [3],
                  7,
                  'Сверить поля задачи с командой.',
                  'file-api'
                ),
                card(4, 'Проверить сборку на чистой машине', ['Тесты'], [], null),
              ],
            },
            {
              id: 'doing',
              name: 'В работе',
              settings: { icon: 'clock', color: 'blue', status: 'doing' },
              cards: [
                card(5, 'Оформить экран входа', ['Дизайн'], [2], 0, '', 'file-cover'),
                card(6, 'Настроить вход через GitHub и Яндекс ID', ['Ядро', 'Web'], [3, 1], 1),
                card(
                  7,
                  'Переносить задачи с клавиатуры',
                  ['Web'],
                  [1],
                  3,
                  'Сохранить фокус на карточке после переноса.'
                ),
              ],
            },
            {
              id: 'review',
              name: 'На проверке',
              settings: { icon: 'wait', color: 'orange', status: 'review' },
              cards: [
                card(
                  8,
                  'Проверить права участников проекта',
                  ['Тесты'],
                  [3],
                  -1,
                  'Что увидит участник, если во время редактирования ему закроют доступ?'
                ),
                card(9, 'Связать MCP с доской', ['MCP'], [1], 1),
                card(10, 'Согласовать тексты ошибок', ['Дизайн'], [2], 2),
              ],
            },
            {
              id: 'done',
              name: 'Готово',
              settings: { icon: 'done', color: 'green', status: 'done' },
              cards: [
                card(11, 'Создать репозиторий команды', ['Ядро'], [1], -3),
                card(12, initialStandTitle, ['Команда'], [2, 3], -2, '', 'file-desk'),
                card(13, 'Собрать первую версию меню бота', ['Telegram'], [3], 0),
              ],
            },
          ],
        },
        {
          id: 'board-2',
          name: 'Идеи',
          columns: [
            {
              id: 'ideas',
              name: 'Обсудить',
              settings: { ...defaultColumnSettings },
              cards: [
                card(
                  14,
                  'Показать историю изменений каждой задачи в отдельной вкладке с поиском по участникам и датам',
                  ['Web'],
                  [1],
                  null
                ),
              ],
            },
            { id: 'selected', name: 'Выбрано', settings: { ...defaultColumnSettings }, cards: [] },
          ],
        },
        {
          id: 'board-3',
          name: releaseBoardName,
          columns: [
            {
              id: 'todo-talk',
              name: 'План',
              settings: { ...defaultColumnSettings },
              cards: [card(15, 'Провести одну карточку через все четыре модуля', ['Команда'], [1, 2, 3], 10)],
            },
            {
              id: 'done-talk',
              name: 'Готово',
              settings: { icon: 'done', color: 'green', status: 'done' },
              cards: [],
            },
          ],
        },
      ],
    },
  ]
}
