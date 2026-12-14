import { useDeferredValue, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { searchConversation } from '../../services/chat/historySearch.js'
import type { Message } from '../../services/chat/types.js'
import { ActionSheet } from '../base/ActionSheet.js'
import { MatchPreview, SearchField } from '../base/SearchField.js'
import { IconChevronRightOutline14 } from '../base/icons.js'
import styles from './ConversationIndex.module.css'

export function ConversationIndex({
  messages,
  onJump,
  onClose,
}: {
  messages: Message[]
  onJump: (id: string) => void
  onClose: () => void
}) {
  const t = useTranslate()
  const [search, setSearch] = useState('')
  const query = useDeferredValue(search.trim())
  const results = useMemo(() => searchConversation(messages, query), [messages, query])
  const questions = messages.filter((message) => message.role === 'user')
  return (
    <ActionSheet title={t('chatOutline')} onClose={onClose}>
      <div className={styles.panel}>
        <SearchField label={t('searchThisChat')} value={search} onChange={setSearch} />
        <ul className={styles.results} aria-busy={query !== search.trim()}>
          {query
            ? results.map((hit) => (
                <li key={hit.messageId}>
                  <button type="button" onClick={() => onJump(hit.messageId)}>
                    <span>
                      <strong>
                        {t(hit.role === 'user' ? 'questionLabel' : 'answerLabel', {
                          turn: hit.turn,
                        })}
                      </strong>
                      <MatchPreview match={hit} />
                    </span>
                    <IconChevronRightOutline14 />
                  </button>
                </li>
              ))
            : questions.map((question) => (
                <li key={question.id}>
                  <button type="button" onClick={() => onJump(question.id)}>
                    <span>
                      {question.content.trim() || question.files[0]?.name || t('untitledChat')}
                    </span>
                    <IconChevronRightOutline14 />
                  </button>
                </li>
              ))}
        </ul>
        {query && !results.length ? <p role="status">{t('noMatchInChat')}</p> : null}
      </div>
    </ActionSheet>
  )
}
