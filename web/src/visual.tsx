import type { CSSProperties, ButtonHTMLAttributes } from 'react'
import type { Person } from '../shared/model.ts'
import { demoProfiles } from '../shared/demoProfiles.ts'

export type IconName =
  | 'tasks'
  | 'boards'
  | 'search'
  | 'members'
  | 'filter'
  | 'plus'
  | 'addUser'
  | 'close'
  | 'more'
  | 'check'
  | 'down'
  | 'right'
  | 'left'
  | 'calendar'
  | 'user'
  | 'moon'
  | 'sun'
  | 'edit'
  | 'logout'
  | 'devices'
  | 'panel'
  | 'copy'
  | 'link'
  | 'add'
  | 'file'
  | 'remove'
  | 'teamboard'
  | 'empty'
  | 'done'
  | 'clock'
  | 'wait'
  | 'colors'
  | 'stack'
  | 'tag'
  | 'star'
  | 'pin'
  | 'bolt'
  | 'heart'
  | 'bookmark'
  | 'rocket'

// Оригиналы 24×24 из My Icons. Цвет задаёт родитель, контур берётся из файла целиком.
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="glyph"
      data-icon={name}
      style={
        {
          width: size,
          height: size,
          '--glyph': 'url("/icons/' + name + '.svg")',
        } as CSSProperties
      }
    />
  )
}

export function Tool({
  icon,
  label,
  size,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; size?: number }) {
  return (
    <button
      type="button"
      className="tool"
      aria-label={label}
      title={icon === 'close' ? undefined : label}
      data-dismiss={icon === 'close' || undefined}
      {...rest}
    >
      <Icon name={icon} size={size} />
    </button>
  )
}

export function Brand({ size = 26 }: { size?: number }) {
  return (
    <span className="brand">
      <span className="brand-mark">
        <Icon name="teamboard" size={size} />
      </span>
      <span>Teamboard</span>
    </span>
  )
}

export function ProjectAvatar({ id, name }: { id?: string; name?: string }) {
  const demo = id === 'project-1' && document.documentElement.dataset.mode === 'demo'
  return (
    <span aria-hidden="true" className="project-id">
      {demo ? <img src="/scenes/team.jpg" alt="" /> : Array.from(name || '')[0]?.toUpperCase() || 'Т'}
    </span>
  )
}

// Новые участники без фотографии узнаются по инициалам и постоянному цвету.
const avatarColors = [
  '#007aff',
  '#ff8d28',
  '#af52de',
  '#ff375f',
  '#00c0df',
  '#34c759',
  '#077f88',
  '#ba5d14',
  '#6155f5',
]
function avatarColor(name: string) {
  let index = 0
  for (const letter of name) index = (index * 31 + letter.charCodeAt(0)) % avatarColors.length
  return avatarColors[index]
}

export function demoProfile(person: Person) {
  if (document.documentElement.dataset.mode !== 'demo') return
  return demoProfiles.find((p) => p.id === person.id && p.name === person.name)
}

export function Avatar({ person, size = 28 }: { person: Person; size?: number }) {
  const local = demoProfile(person)
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.43,
        background: local ? undefined : avatarColor(person.name),
      }}
    >
      {local ? (
        <img alt={person.name} src={'/members/' + local.id + '.webp'} />
      ) : (
        <span aria-label={person.name}>
          {person.name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((word) => Array.from(word)[0])
            .join('')
            .toLocaleUpperCase('ru') || '?'}
        </span>
      )}
    </span>
  )
}

export function Faces({ people, limit = 4, size = 28 }: { people: Person[]; limit?: number; size?: number }) {
  // Счётчик в шапке заменяет последний портрет, чтобы кнопки не сдвигались.
  const visible = people.length > limit && limit === 4 ? limit - 1 : limit
  return (
    <span className="faces">
      {people.slice(0, visible).map((person) => (
        <Avatar key={person.id} person={person} size={size} />
      ))}
      {people.length > visible && (
        <span
          className="avatar more-people"
          style={{ width: size, height: size, fontSize: Math.floor(size * 0.39) }}
        >
          {people.length - visible > 99 ? '99+' : '+' + (people.length - visible)}
        </span>
      )}
    </span>
  )
}

export function dateLabel(iso: string, now = new Date()) {
  const date = new Date(iso + 'T00:00:00')
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diff = Math.round((date.getTime() - today.getTime()) / 86400000)
  const label =
    diff === 0
      ? 'Сегодня'
      : diff === 1
        ? 'Завтра'
        : diff === -1
          ? 'Вчера'
          : date
              .toLocaleDateString('ru-RU', {
                day: 'numeric',
                month: 'short',
                year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
              })
              .replace(/\.$/, '')
  return { diff, label }
}

const colors: Record<string, string> = {
  Telegram: 'blue',
  Веб: 'blue',
  Web: 'sky',
  Срочно: 'urgent',
  Бот: 'green',
  Дизайн: 'iris',
  Тесты: 'rose',
  Ядро: 'mint',
  MCP: 'indigo',
  Команда: 'pink',
}
export function labelStyle(text: string) {
  if (Object.hasOwn(colors, text)) return 'label ' + colors[text]
  // Название даёт один и тот же оттенок на доске и в меню у всех участников.
  const palette = ['iris', 'sky', 'rose', 'pink', 'mint', 'indigo', 'green']
  let index = 0
  for (const char of text.toLocaleLowerCase('ru')) index = (index * 31 + char.charCodeAt(0)) % palette.length
  return 'label ' + palette[index]
}

export function Label({ text }: { text: string }) {
  return <span className={labelStyle(text)}>{text}</span>
}

export const isImageName = (name: string) => /\.(jpe?g|png|gif|webp)$/i.test(name)
