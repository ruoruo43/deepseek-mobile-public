import clsx from 'clsx'
import { useCallback, useEffect, useRef, useState, type MouseEventHandler } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import type { Session } from '../../services/chat/types.js'
import { IconChevronDownOutline14 } from '../base/icons.js'
import { ConversationIndex } from './ConversationIndex.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MessageList } from '../messages/MessageList.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './SessionView.module.css'

/** 会话页：标题栏（移动端为顶栏）+ 消息列表，输入框吸底 */
export const SessionView = ({
  session,
  streaming,
  siderCollapsed,
}: {
  session: Session
  streaming: boolean
  siderCollapsed: boolean
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const title = session.title || t('untitledChat')
  const messages = getVisibleMessages(session)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [jump, setJump] = useState<{ messageId: string } | null>(null)
  useEffect(() => {
    if (jump) {
      setJump(null)
    }
  }, [jump])
  const outlineTrigger = useRef<HTMLButtonElement | null>(null)

  const openOutline: MouseEventHandler<HTMLButtonElement> = (event) => {
    outlineTrigger.current = event.currentTarget
    setOutlineOpen(true)
  }

  const closeOutline = useCallback(() => {
    setOutlineOpen(false)
    outlineTrigger.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div className={styles.view}>
      {isMobile ? (
        <MobileHeader title={title} onOpenOutline={openOutline} />
      ) : (
        <div className={styles.header}>
          {messages.length ? (
            <button
              type="button"
              className={clsx(
                styles.title,
                styles.outlineTitle,
                siderCollapsed && styles.withCollapsedSider
              )}
              aria-label={t('chatOutline')}
              aria-haspopup="dialog"
              onClick={openOutline}
            >
              <span>{title}</span>
              <IconChevronDownOutline14 />
            </button>
          ) : (
            <div className={clsx(styles.title, siderCollapsed && styles.withCollapsedSider)}>
              {title}
            </div>
          )}
        </div>
      )}
      <MessageList
        session={session}
        messages={messages}
        streaming={streaming}
        jump={jump}
        footer={
          <div className={styles.inputContainer}>
            <ChatInput sessionId={session.id} />
            <div className={styles.caveat}>{t('contentCaveat')}</div>
          </div>
        }
      />
      {outlineOpen && (
        <ConversationIndex
          messages={messages}
          onClose={closeOutline}
          onJump={(messageId) => {
            closeOutline()
            setJump({ messageId })
          }}
        />
      )}
    </div>
  )
}
