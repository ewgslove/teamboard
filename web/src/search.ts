import type { Board, Card, Column, Member } from '../shared/model.ts'

export interface SearchHit {
  card: Card
  column: Column
  people: Member[]
  detail?: string
  terms: string[]
}

export function normalizeSearch(text: string) {
  // У İ обычный toLowerCase() даёт два символа и сдвигает подсветку в исходной строке.
  return text.replaceAll('İ', 'i').toLowerCase().replaceAll('ё', 'е')
}

// Даже в длинном описании показываем место совпадения, сохраняя исходный регистр.
function snippet(source: string, word: string) {
  const text = source.trim().replace(/\s+/g, ' ')
  if (text.length <= 80) return text
  const position = normalizeSearch(text).indexOf(word)
  const context = Math.min(12, Math.max(0, 78 - word.length))
  const start = Math.max(0, Math.min(position - context, text.length - 78))
  const end = start + 78
  // Убираем оборванные на границе фрагмента половинки символов UTF-16.
  const fragment = text.slice(start, end).replace(/[\uD800-\uDFFF]/gu, '')
  return (start ? '…' : '') + fragment + (end < text.length ? '…' : '')
}

export function findTasks(board: Board, members: Member[], query: string): SearchHit[] {
  const words = normalizeSearch(query)
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const scope = token.startsWith('@') || token.startsWith('#') ? token[0] : ''
      return { scope, text: token.slice(scope.length) }
    })
  const terms = [...new Set(words.map((word) => word.text).filter(Boolean))]
  const titleWords = words.filter((word) => !word.scope)
  const phrase = titleWords.map((word) => word.text).join(' ')
  const results: { hit: SearchHit; rank: number }[] = []

  for (const column of board.columns) {
    for (const card of column.cards) {
      const people = members.filter((person) => card.assigneeIds.includes(person.id))
      const hit: SearchHit = { card, column, people, terms }
      if (!words.length) {
        results.push({ hit, rank: 0 })
        continue
      }

      const title = normalizeSearch(card.title).trim().replace(/\s+/g, ' ')
      const fields = [
        ...people.map((person) => ({ scope: '@', value: person.name })),
        ...card.labels.map((label) => ({ scope: '#', value: label.startsWith('#') ? label : '#' + label })),
        ...card.attachments.map((file) => ({ scope: '', value: file.name })),
        { scope: '', value: card.description },
      ].map((field) => ({ ...field, normalized: normalizeSearch(field.value) }))

      // Каждое слово обязательно, но слова могут оказаться в разных полях.
      let titleMatches = 0
      const matches = words.every(({ scope, text }) => {
        if (!scope && title.includes(text)) {
          titleMatches++
          return true
        }
        const field = fields.find((f) => (!scope || f.scope === scope) && f.normalized.includes(text))
        if (!field) return false
        hit.detail ??= snippet(field.value, text)
        return true
      })
      if (!matches) continue

      // При равном приоритете стабильная сортировка сохраняет порядок доски.
      let rank = 4
      if (phrase && title === phrase) rank = 0
      else if (phrase && title.startsWith(phrase)) rank = 1
      else if (titleMatches === titleWords.length) rank = 2
      else if (titleMatches) rank = 3
      results.push({ hit, rank })
    }
  }
  return results.sort((a, b) => a.rank - b.rank).map(({ hit }) => hit)
}

// Пересекающиеся совпадения образуют одну подсветку. React выведет фрагменты обычным текстом.
export function highlightParts(text: string, terms: string[]) {
  const value = normalizeSearch(text)
  const marks: boolean[] = Array(text.length).fill(false)
  for (const term of terms) {
    if (!term) continue
    const word = normalizeSearch(term)
    let index = value.indexOf(word)
    while (index >= 0) {
      marks.fill(true, index, index + word.length)
      index = value.indexOf(word, index + 1)
    }
  }
  const parts: { text: string; match: boolean }[] = []
  let start = 0
  for (let end = 1; end <= text.length; end++) {
    if (marks[end] === marks[start]) continue
    parts.push({ text: text.slice(start, end), match: marks[start] })
    start = end
  }
  return parts
}
