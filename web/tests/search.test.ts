import assert from 'node:assert/strict'
import test from 'node:test'
import type { Board, Card, Member } from '../shared/model.ts'
import { findTasks, highlightParts } from '../src/search.ts'

const members: Member[] = [
  { id: 'm1', name: 'Саша Власова', role: 'editor' },
  { id: 'm2', name: 'Алина Каримова', role: 'owner' },
]
function task(id: string, title: string, fields: Partial<Card> = {}): Card {
  return {
    id,
    title,
    description: '',
    labels: [],
    assigneeIds: [],
    dueDate: null,
    attachments: [],
    version: 1,
    ...fields,
  }
}
const board: Board = {
  id: 'board',
  name: 'Первая версия',
  columns: [
    {
      id: 'todo',
      name: 'К выполнению',
      cards: [
        task('notes', 'Дизайн для Саши', {
          description: 'Введение. '.repeat(60) + 'Прочесть\nотчёт о запуске. ' + 'Подробности. '.repeat(60),
        }),
        task('middle', 'Прочесть отчёт'),
        task('start', 'Отчёт за неделю'),
      ],
    },
    {
      id: 'doing',
      name: 'В работе',
      cards: [
        task('another', 'Утвердить отчёт'),
        task('exact', 'Отчёт', {
          labels: ['Дизайн'],
          assigneeIds: ['m1'],
          attachments: [{ id: 'file', name: 'План (v1).pdf', size: 15 }],
        }),
      ],
    },
  ],
}
const search = (query: string) => findTasks(board, members, query)
const ids = (query: string) => search(query).map((hit) => hit.card.id)

test('Порядок совпадений от точного названия до описания, без изменений самой доски', () => {
  const before = structuredClone(board)
  assert.deepEqual(ids('  ОТЧЕТ  '), ['exact', 'start', 'middle', 'another', 'notes'])
  assert.deepEqual(ids(' \n '), ['notes', 'middle', 'start', 'another', 'exact'])
  assert.deepEqual(ids('отчет прочесть'), ['middle', 'notes'])
  assert.deepEqual(board, before)
})

test('Слова в любом порядке ищутся в разных полях одной задачи', () => {
  const hits = search('  @ВЛАСОВА  отчет\t#Дизайн   PDF ')
  assert.equal(hits.length, 1)
  assert.equal(hits[0].card.id, 'exact')
  assert.equal(hits[0].column.id, 'doing')
  assert.deepEqual(hits[0].people, [members[0]])
  assert.deepEqual(hits[0].terms, ['власова', 'отчет', 'дизайн', 'pdf'])
  assert.deepEqual(ids('Саша дизайн план'), ['exact'])
  assert.deepEqual(ids('Саша неделя'), [])
  assert.deepEqual(ids('Алина'), [])
})

test('Префиксы @ и # ограничивают поиск исполнителем и меткой', () => {
  assert.deepEqual(ids('дизайн'), ['notes', 'exact'])
  assert.deepEqual(ids('#дизайн'), ['exact'])
  assert.deepEqual(ids('@саш'), ['exact'])
  assert.deepEqual(ids('@ #'), ['exact'])
  assert.deepEqual(ids('@дизайн'), [])
  assert.deepEqual(ids('#Саша'), [])
})

test('Подпись объясняет совпадение вне заголовка и оставляет найденный фрагмент на виду', () => {
  assert.equal(search('отчет')[0].detail, undefined)
  assert.equal(search('власова')[0].detail, 'Саша Власова')
  assert.equal(search('#дизайн')[0].detail, '#Дизайн')
  assert.equal(search('(v1).p')[0].detail, 'План (v1).pdf')
  const excerpt = search('отчет').at(-1)?.detail
  assert.ok(excerpt && excerpt.length <= 80)
  assert.match(excerpt, /^….*Прочесть отчёт.*…$/)
})

test('Подсветка сохраняет исходные символы, объединяет перекрытия и не исполняет введённые шаблоны', () => {
  assert.deepEqual(ids('.*'), [])
  assert.deepEqual(highlightParts('Отчёт (v1). ОТЧЕТ', ['отч', 'чет', '(v1).', '']), [
    { text: 'Отчёт', match: true },
    { text: ' ', match: false },
    { text: '(v1).', match: true },
    { text: ' ', match: false },
    { text: 'ОТЧЕТ', match: true },
  ])
  assert.deepEqual(highlightParts('<a>.*</a>', ['.*']), [
    { text: '<a>', match: false },
    { text: '.*', match: true },
    { text: '</a>', match: false },
  ])
  assert.deepEqual(highlightParts('Задача', []), [{ text: 'Задача', match: false }])
})

test('Обрезка длинного описания и подсветка после İ сохраняют целые символы', () => {
  const copy = structuredClone(board)
  copy.columns[0].cards[0].description = '𐍈'.repeat(50) + ' Подпись ' + '𐍈'.repeat(50)
  const detail = findTasks(copy, members, 'подпись')[0].detail
  assert.ok(detail && detail.length <= 80 && detail.includes('Подпись'))
  assert.equal(Buffer.from(detail).toString(), detail)
  assert.deepEqual(highlightParts('İ Отчёт', ['отчет']), [
    { text: 'İ ', match: false },
    { text: 'Отчёт', match: true },
  ])
})
