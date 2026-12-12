import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconBookmark,
  IconCloseOutline16,
  IconPanelLeftOutline16,
  IconSearchOutline16,
  IconSettingsOutline16,
  NewChatIcon,
} from '../base/icons.js'
import { setSiderCollapsed, useSettings } from '../../services/settings.js'
import { searchHistory } from '../../services/chat/db.js'
import type { HistoryHit } from '../../services/chat/historySearch.js'
import { matchesHistory } from '../../services/mobileTools.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { BrandMark } from '../base/BrandMark.js'
import { androidApp } from '../../services/android.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import styles from './Sider.module.css'

/** 展开的侧边栏：名称与收起按钮、开启新对话、按时间分组的会话列表、底部设置；移动端放在抽屉里，收起按钮关闭抽屉 */
export const Sider = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const androidDrawer = mobile && androidApp
  const searchInput = useRef<HTMLInputElement>(null)
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const pinnedIds = useSettings((state) => state.pinnedSessionIds)
  const [search, setSearch] = useState('')
  const query = search.trim()
  const [savedOnly, setSavedOnly] = useState(false)
  const filtering = Boolean(query) || savedOnly
  const [searchResult, setSearchResult] = useState<{
    query: string
    savedOnly: boolean
    hits: Map<string, HistoryHit[]>
    failed?: boolean
  }>()
  const result =
    searchResult?.query === query && searchResult.savedOnly === savedOnly ? searchResult : undefined
  const [now, setNow] = useState(Date.now)
  const groups = useMemo(() => {
    const found = filtering
      ? sessions.filter(
          (session) =>
            result?.hits.has(session.id) || (!savedOnly && matchesHistory(session.title, [], query))
        )
      : sessions
    const pinnedSet = new Set(pinnedIds)
    const pinned = found.filter((session) => pinnedSet.has(session.id))
    const recent = found.filter((session) => !pinnedSet.has(session.id))
    const groups = groupSessions(recent, now, t)
    if (pinned.length) {
      groups.unshift({ key: 'pinned', label: t('pinnedChats'), sessions: pinned })
    }
    return groups
  }, [sessions, now, t, pinnedIds, query, result, filtering, savedOnly])
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    if (!filtering) {
      setSearchResult(undefined)
      return
    }
    const timer = setTimeout(
      () => {
        const { sessionCache } = useChatStore.getState()
        void searchHistory(query, savedOnly, controller.signal, sessions, sessionCache).then(
          (hits) => {
            if (!controller.signal.aborted) {
              setSearchResult({ query, savedOnly, hits })
            }
          },
          () => {
            if (!controller.signal.aborted) {
              setSearchResult({ query, savedOnly, hits: new Map(), failed: true })
            }
          }
        )
      },
      query ? 150 : 0
    )
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [query, sessions, savedOnly, filtering])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  const newChatButton = (
    <button
      type="button"
      className={styles.newChat}
      onClick={() => {
        newChat()
        closeMobileSider()
      }}
    >
      <span className={styles.newChatIcon}>
        <NewChatIcon />
      </span>
      {t('newChat')}
    </button>
  )

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.appName}>
          {androidApp ? <BrandMark compact /> : null}
          <span>{t(androidApp ? 'conversationHistory' : 'appName')}</span>
        </div>
        <IconButton
          size={androidDrawer ? 'xl' : 'm'}
          icon={<IconPanelLeftOutline16 />}
          tooltip={t('collapseSiderbarButton')}
          tooltipPlacement="bottom"
          onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
        />
      </div>
      {androidDrawer ? null : newChatButton}
      <div className={styles.chatSearch}>
        <IconSearchOutline16 />
        <input
          ref={searchInput}
          type="search"
          aria-label={t('searchChats')}
          placeholder={t('searchChats')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {androidDrawer && search ? (
          <IconButton
            className={styles.clearSearch}
            size="xl"
            icon={<IconCloseOutline16 />}
            aria-label={t('clearChatSearch')}
            onClick={() => {
              setSearch('')
              searchInput.current?.focus({ preventScroll: true })
            }}
          />
        ) : null}
      </div>
      {androidApp ? (
        <div className={styles.filters} role="group" aria-label={t('conversationHistory')}>
          <button type="button" aria-pressed={!savedOnly} onClick={() => setSavedOnly(false)}>
            {t('allChats')}
          </button>
          <button type="button" aria-pressed={savedOnly} onClick={() => setSavedOnly(true)}>
            <IconBookmark filled={savedOnly} />
            {t('savedAnswers')}
          </button>
        </div>
      ) : null}
      <div className={styles.listWrap}>
        <div className={styles.list}>
          {androidApp && !filtering && groups.length === 0 ? (
            <p className={styles.searchStatus}>{t('historyEmpty')}</p>
          ) : null}
          {filtering && (result?.failed || groups.length === 0) ? (
            <p className={styles.searchStatus} role="status">
              {t(
                result?.failed
                  ? 'searchChatsFailed'
                  : !result
                    ? 'searchingChats'
                    : savedOnly && !query
                      ? 'noSavedAnswers'
                      : 'noMatchingChats'
              )}
            </p>
          ) : null}
          {groups.map((group) => (
            <div key={group.key} className={styles.section}>
              <div className={styles.sectionHeader}>{group.label}</div>
              {group.sessions.map((session) => {
                const hits = result?.hits.get(session.id)
                const entries = savedOnly && hits ? hits : [hits?.[0]]
                return entries.map((hit) => (
                  <SessionItem
                    key={JSON.stringify([session.id, hit?.messageId])}
                    session={session}
                    match={hit}
                    savedOnly={savedOnly}
                    active={session.id === activeId}
                    pinned={group.key === 'pinned'}
                    onDelete={() => setDeleting(session)}
                  />
                ))
              })}
            </div>
          ))}
        </div>
      </div>
      <div className={styles.bottom}>
        {androidDrawer ? newChatButton : null}
        <button type="button" className={styles.settings} onClick={() => openSettings('general')}>
          <span className={styles.settingsIcon}>
            <IconSettingsOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('settings')}</span>
        </button>
      </div>
      {deleting ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeSession(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
    </div>
  )
}

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = () => {
  const open = useMobileSider((state) => state.open)
  if (!open) {
    return null
  }
  return (
    <>
      <div className={styles.drawerMask} onClick={closeMobileSider} />
      <div className={styles.drawer}>
        <Sider mobile />
      </div>
    </>
  )
}
