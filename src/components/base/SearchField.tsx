import { useRef } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { HistoryHit } from '../../services/chat/historySearch.js'
import { IconButton } from './IconButton.js'
import { IconCloseOutline16, IconSearchOutline16 } from './icons.js'
import styles from './SearchField.module.css'

export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const t = useTranslate()
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className={styles.search}>
      <IconSearchOutline16 />
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        enterKeyHint="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.currentTarget.blur()
          }
        }}
      />
      {value ? (
        <IconButton
          size="xl"
          icon={<IconCloseOutline16 />}
          aria-label={t('clearChatSearch')}
          onClick={() => {
            onChange('')
            input.current?.focus({ preventScroll: true })
          }}
        />
      ) : null}
    </div>
  )
}

export const MatchPreview = ({ match: { preview, highlight } }: { match: HistoryHit }) => {
  const offset = highlight ? preview.indexOf(highlight) : -1
  if (!highlight || offset < 0) {
    return <small>{preview}</small>
  }
  return (
    <small>
      {preview.slice(0, offset)}
      <mark>{highlight}</mark>
      {preview.slice(offset + highlight.length)}
    </small>
  )
}
