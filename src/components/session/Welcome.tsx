import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { androidApp } from '../../services/android.js'
import { getDraft, setDraftText, useDrafts } from '../../services/chat/drafts.js'
import { selectSession, useChatStore } from '../../services/chat/store.js'
import { IconChevronRightOutline14 } from '../base/icons.js'
import { SeaMark } from '../base/SeaMark.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { HomeTools } from './HomeTools.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './Welcome.module.css'

export const Welcome = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const empty = useDrafts((state) => {
    const draft = state.drafts.get(null)
    return !draft?.text.trim() && !draft?.attachments.length
  })
  const last = useChatStore((state) =>
    state.previousId
      ? (state.sessions.find((item) => item.id === state.previousId) ?? state.sessions[0])
      : state.sessions[0]
  )
  const composer = useRef<HTMLDivElement>(null)
  const [hour, setHour] = useState(() => new Date().getHours())
  useEffect(() => {
    const update = () => setHour(new Date().getHours())
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  const greeting =
    hour < 11 && hour >= 5
      ? 'greetingMorning'
      : hour >= 18 || hour < 5
        ? 'greetingNight'
        : 'greetingDay'

  const insert = (text: string) => {
    const draft = getDraft(null).text
    setDraftText(null, draft.trim() ? draft + '\n\n' + text : text)
    const input = composer.current?.querySelector('textarea')
    if (input) {
      input.focus({ preventScroll: true })
      requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length))
    }
  }

  return (
    <div className={styles.container} data-home={androidApp ? '' : undefined}>
      {isMobile ? <MobileHeader /> : null}
      <div ref={composer} className={clsx(styles.welcome, androidApp && styles.androidWelcome)}>
        {androidApp ? (
          <div className={styles.promptArea}>
            <div className={styles.intro}>
              <div className={styles.illustration}>
                <SeaMark />
              </div>
              <h1 className={styles.greeting}>{t(greeting)}</h1>
              {empty ? <HomeTools onInsert={insert} /> : null}
            </div>
            {last && empty ? (
              <button
                className={styles.resume}
                type="button"
                onClick={() => selectSession(last.id)}
              >
                {t('resumeChat')}
                <IconChevronRightOutline14 />
              </button>
            ) : null}
          </div>
        ) : (
          <div className={styles.greeting}>{t('welcomeMessageChat250808')}</div>
        )}
        <ChatInput sessionId={null} />
        {isMobile ? <div className={styles.caveat}>{t('contentCaveat')}</div> : null}
      </div>
    </div>
  )
}
