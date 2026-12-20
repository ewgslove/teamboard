import type { Card, Member } from '../shared/model.ts'
import { dateLabel, Faces, Icon, Label, isImageName } from './visual.tsx'

export function taskHint(card: Card, members: Member[]) {
  const names = members
    .filter((m) => card.assigneeIds.includes(m.id))
    .map((m) => m.name)
    .join(', ')
  const due = card.dueDate ? 'Срок ' + card.dueDate.split('-').reverse().join('.') : 'Без срока'
  return [names || 'Без исполнителя', due, ...card.labels].join('. ') + '.'
}

interface CardProps {
  card: Card
  members: Member[]
  done: boolean
  list?: boolean
}

export function taskFiles(card: Card) {
  const cover = card.attachments.find((f) => isImageName(f.name))
  return { cover, extraFiles: card.attachments.length - (cover ? 1 : 0) }
}

export function CardFace({ card, members, done, list = false }: CardProps) {
  const people = members.filter((m) => card.assigneeIds.includes(m.id))
  const showName = people.length === 1
  const due = card.dueDate && dateLabel(card.dueDate)
  const { cover, extraFiles } = taskFiles(card)
  const tags = !list && !!(card.labels.length || extraFiles) && (
    <span className="label-row">
      {card.labels.map((t) => (
        <Label text={t} key={t} />
      ))}
      {!!extraFiles && (
        <span className="file-count">
          <Icon name="link" size={15} />
          {extraFiles}
        </span>
      )}
    </span>
  )

  return (
    <>
      {tags}
      <span className="task-copy">
        <span className="task-text">
          <span className="task-title">{card.title}</span>
          {list && card.description && <span className="task-desc">{card.description}</span>}
        </span>
        {cover && <img className="cover" src={'/api/files/' + cover.id} alt={cover.name} draggable={false} />}
      </span>
      {(list || due || people.length > 0) && (
        <span className="task-foot">
          <span className="timing">
            {due && (
              <time
                dateTime={card.dueDate!}
                title={card.dueDate!.split('-').reverse().join('.')}
                className={!done && due.diff < 0 ? 'late' : !done && due.diff === 0 ? 'today' : ''}
              >
                <Icon name="calendar" size={16} />
                {due.diff === 2 && !list ? 'через 2 дня' : due.label}
              </time>
            )}
            <span className="assigned">
              <span className={'assignee-short' + (showName ? ' single' : '')}>
                {people.length > 1
                  ? people[0].name.split(' ')[0] + ' и ещё ' + (people.length - 1)
                  : people[0]?.name.split(' ')[0]}
              </span>
              <span className="assignee-names">
                {people.map((p) => p.name).join(', ') || 'Без исполнителя'}
              </span>
              {people.length ? (
                <Faces people={people} limit={2} size={list ? 26 : 24} />
              ) : (
                <span className="no-avatar" aria-label="Без исполнителя">
                  <Icon name="user" size={15} />
                </span>
              )}
            </span>
          </span>
        </span>
      )}
    </>
  )
}
