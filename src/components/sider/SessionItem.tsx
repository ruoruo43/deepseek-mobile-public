import clsx from 'clsx'
import { memo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconDownloadOutline16,
  IconEditOutline16,
  IconEllipsisOutline16,
  IconLinkOutline14,
  IconPin,
  IconTrashOutline16,
} from '../base/icons.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { showToast } from '../base/toastState.js'
import { renameSession, selectSession, useChatStore } from '../../services/chat/store.js'
import { exportSessionMarkdown, shareSession } from '../../services/chat/share.js'
import { androidApp } from '../../services/android.js'
import { togglePinnedSession } from '../../services/mobileTools.js'
import { setPinnedSessionIds, useSettings } from '../../services/settings.js'
import type { HistoryHit } from '../../services/chat/historySearch.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { MatchPreview } from '../base/SearchField.js'
import { useDrafts } from '../../services/chat/drafts.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { closeMobileSider } from './mobileSiderState.js'
import styles from './SessionItem.module.css'

export const SessionItem = memo(function SessionItem({
  session,
  active,
  pinned,
  match,
  savedOnly,
  onDelete,
}: {
  session: SessionSummary
  active: boolean
  pinned: boolean
  match?: HistoryHit
  savedOnly: boolean
  onDelete: () => void
}) {
  const t = useTranslate()
  const hasDraft = useDrafts((state) => {
    const draft = state.drafts.get(session.id)
    return !!(draft?.text.trim() || draft?.attachments.length || draft?.quote)
  })
  const [editing, setEditing] = useState(false)
  const displayTitle = session.title || t('untitledChat')

  if (editing) {
    const finish = (title: string) => {
      setEditing(false)
      if (title.trim() && title.trim() !== displayTitle) {
        renameSession(session.id, title.trim())
      }
    }
    return (
      <input
        className={styles.renameInput}
        defaultValue={displayTitle}
        autoFocus
        onFocus={(event) => event.target.select()}
        onBlur={(event) => finish(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            finish(event.currentTarget.value)
          } else if (event.key === 'Escape') {
            setEditing(false)
          }
        }}
      />
    )
  }

  return (
    <div
      className={clsx(styles.item, active && styles.active, match && styles.matched)}
      aria-current={active ? 'page' : undefined}
    >
      <button
        type="button"
        className={styles.title}
        onClick={() => {
          const { streaming, sessionCache } = useChatStore.getState()
          if (match && Object.hasOwn(streaming, session.id)) {
            const visible = getVisibleMessages(sessionCache[session.id])
            if (!visible.some((message) => message.id === match.messageId)) {
              showToast({ key: 'waitForBranch' })
              return
            }
          }
          selectSession(session.id, match?.messageId)
          closeMobileSider()
        }}
      >
        <span>
          {hasDraft && !match ? <em className={styles.pending}>{t('unfinishedDraft')}</em> : null}
          {displayTitle}
        </span>
        {match ? <MatchPreview match={match} /> : null}
      </button>
      {savedOnly ? null : (
        <div className={styles.action}>
          <Menu
            options={[
              {
                key: 'pin',
                label: t(pinned ? 'unpinChat' : 'pinChat'),
                icon: <IconPin />,
                onSelect: () => {
                  setPinnedSessionIds(
                    togglePinnedSession(useSettings.getState().pinnedSessionIds, session.id)
                  )
                },
              },
              ...(androidApp
                ? [
                    {
                      key: 'share',
                      label: t('shareChat'),
                      icon: <IconLinkOutline14 />,
                      onSelect: () => void shareSession(session.id),
                    },
                    {
                      key: 'export-markdown',
                      label: t('chatExportMarkdown'),
                      icon: <IconDownloadOutline16 />,
                      onSelect: () => void exportSessionMarkdown(session.id),
                    },
                  ]
                : []),
              {
                key: 'rename',
                label: t('sessionItemMenuRenameOption'),
                icon: <IconEditOutline16 />,
                onSelect: () => setEditing(true),
              },
              {
                key: 'delete',
                label: t('delete'),
                icon: <IconTrashOutline16 />,
                danger: true,
                onSelect: onDelete,
              },
            ]}
          >
            {({ toggle }) => (
              <IconButton
                size={androidApp ? 'xl' : 'm'}
                icon={<IconEllipsisOutline16 />}
                aria-label={t('more')}
                onClick={toggle}
              />
            )}
          </Menu>
        </div>
      )}
    </div>
  )
})
