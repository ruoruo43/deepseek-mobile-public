import { useLayoutEffect, useRef } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './DraftEditor.module.css'

export type Cursor = { start: number; end: number }

/** 两个编辑器共用同一份会话草稿。返回和完成都只收起编辑区。 */
export function DraftEditor({
  text,
  cursor,
  setText,
  onClose,
}: {
  text: string
  cursor: Cursor
  setText: (text: string) => void
  onClose: (cursor: Cursor) => void
}) {
  const t = useTranslate()
  const editor = useRef<HTMLTextAreaElement>(null)
  const count = Array.from(text).length
  useLayoutEffect(() => {
    const el = editor.current
    if (el) {
      el.focus({ preventScroll: true })
      el.setSelectionRange(cursor.start, cursor.end)
    }
  }, [cursor])
  const close = () => {
    const el = editor.current
    onClose(el ? { start: el.selectionStart, end: el.selectionEnd } : cursor)
  }
  return (
    <Modal
      title={t('draftTitle')}
      className={styles.editor}
      onClose={close}
      mainClassName={styles.main}
      footer={
        <div className={styles.footer}>
          <span>{t('draftLength', { count })}</span>
          <Button size="l" onClick={close}>
            {t('finishDraft')}
          </Button>
        </div>
      }
    >
      <textarea
        ref={editor}
        aria-label={t('draftTitle')}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={t('chatInputPlaceholderChat')}
        enterKeyHint="enter"
      />
    </Modal>
  )
}
