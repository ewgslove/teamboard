import { useEffect, useRef, useState } from 'react'
import { Icon } from './visual.tsx'

// При отказе браузера оставляем текст выделенным для ручного копирования.
export function CopyButton({
  label,
  value,
  compact = false,
}: {
  label: string
  value: string
  compact?: boolean
}) {
  const [result, setResult] = useState<'copied' | 'manual'>()
  const timer = useRef<number>(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  async function copy() {
    clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(value)
      setResult('copied')
      timer.current = window.setTimeout(() => setResult(undefined), 2200)
    } catch {
      setResult('manual')
    }
  }

  return (
    <div className={compact ? 'copy-id' : 'copy-link'}>
      <button
        type="button"
        aria-label={label}
        aria-description={compact ? value : undefined}
        className={compact ? 'text-button' : 'primary'}
        onClick={copy}
      >
        <Icon name={result === 'copied' ? 'check' : 'copy'} size={compact ? 16 : 20} />
        <span aria-live="polite">{result === 'copied' ? 'Скопировано' : label}</span>
      </button>
      {result === 'manual' && (
        <label className="copy-manually">
          Браузер не разрешил копирование. Скопируйте текст вручную.
          <input readOnly value={value} autoFocus onFocus={(event) => event.target.select()} />
        </label>
      )}
    </div>
  )
}
