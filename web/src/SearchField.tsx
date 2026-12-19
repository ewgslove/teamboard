import { useRef, type ComponentPropsWithoutRef } from 'react'
import { Icon, Tool } from './visual.tsx'

interface Props extends Omit<ComponentPropsWithoutRef<'input'>, 'onChange' | 'value'> {
  value: string
  change: (value: string) => void
}

export function SearchField({ value, change, ...props }: Props) {
  const field = useRef<HTMLInputElement>(null)
  return (
    <div className="search-field">
      <Icon name="search" size={24} />
      <input
        ref={field}
        inputMode="search"
        autoComplete="off"
        spellCheck={false}
        maxLength={200}
        value={value}
        onChange={(event) => change(event.target.value)}
        {...props}
      />
      {value && (
        <Tool
          icon="close"
          label="Очистить поиск"
          size={26}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            change('')
            field.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </div>
  )
}
