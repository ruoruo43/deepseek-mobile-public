import clsx from 'clsx'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  IconCloseOutline16,
  IconGlobeLanguageOutline14,
  IconSendOutline16,
  IconStopFill16,
  IconThinkOutline14,
} from '../base/icons.js'
import { canAttachImages, setSearch, setThinking, useSettings } from '../../services/settings.js'
import { useIsMobile } from '../../app/viewport.js'
import { androidApp } from '../../services/android.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { sendMessage, stopReply, useChatStore } from '../../services/chat/store.js'
import {
  addDraftFiles,
  EMPTY_DRAFT,
  getDraft,
  prepareDraftMessage,
  removeDraftAttachment,
  retryDraftAttachment,
  setDraftQuote,
  setDraftText,
  useDrafts,
} from '../../services/chat/drafts.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { IconButton } from '../base/IconButton.js'
import { Tooltip } from '../base/Tooltip.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import { isImage, resolveMimeType, useUploads } from '../../services/attachments.js'
import { ExpandIcon } from '../base/SurfaceIcons.js'
import { DraftEditor, type Cursor } from './DraftEditor.js'
import { DraftAttachments } from './DraftAttachments.js'
import { AttachmentPicker } from './AttachmentPicker.js'
import { useVoiceInput } from './useVoiceInput.js'
import { VoiceButton } from './VoiceButton.js'
import { Spectrum } from './Spectrum.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './ChatInput.module.css'

/** 输入框：自适应高度的文本框 + 文件 + 深度思考与智能搜索开关 + 语音输入 + 发送 / 停止 */
export const ChatInput = memo(function ChatInput({ sessionId }: { sessionId: string | null }) {
  // 切换目标时释放录音、转写和 DOM 状态；文字与附件由草稿服务保留。
  return <Input key={sessionId === null ? 'new' : `session:${sessionId}`} sessionId={sessionId} />
})

const Input = ({ sessionId }: { sessionId: string | null }) => {
  const t = useTranslate()
  const draft = useDrafts((state) => state.drafts.get(sessionId) ?? EMPTY_DRAFT)
  const { text, attachments, quote } = draft
  const setText = (value: string) => setDraftText(sessionId, value)
  const draftReady = useUploads((state) => prepareDraftMessage(draft, state.tasks) !== null)
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const thinking = useSettings((state) => state.thinking)
  const importingHistory = useChatStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const search = useSettings((state) => state.search)
  const flash = useSettings((state) => state.model === 'deepseek-flash')
  const fontSize = useSettings((state) => state.fontSize)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [editor, setEditor] = useState<Cursor | null>(null)
  const togglesRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const toggles = togglesRef.current
    if (!toggles) {
      return
    }

    const updateLabels = () => {
      toggles.classList.remove(
        styles.compactToggles,
        styles.stackedToggles,
        styles.collapsedToggles
      )
      if (toggles.scrollWidth > toggles.clientWidth) {
        toggles.classList.add(styles.compactToggles)
      }
      if (!androidApp && toggles.scrollWidth > toggles.clientWidth) {
        toggles.classList.add(styles.stackedToggles)
      }
      toggles.classList.toggle(styles.collapsedToggles, toggles.scrollWidth > toggles.clientWidth)
    }

    updateLabels()
    const observer = new ResizeObserver(updateLabels)
    observer.observe(toggles)
    document.fonts.addEventListener('loadingdone', updateLabels)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', updateLabels)
    }
  }, [t, fontSize])

  const acceptFiles = (files: File[]) => {
    if (files.length === 0 || useChatStore.getState().importingHistory || !ensureApiKey()) {
      return
    }
    if (!canAttachImages() && files.some((file) => isImage(resolveMimeType(file)))) {
      showToast({ key: 'imageRequiresFlash', type: 'error' })
      return
    }
    const error = addDraftFiles(sessionId, files, useSettings.getState().apiKey ?? '')
    if (error) {
      showToast(error)
    }
  }
  const retryFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory && ensureApiKey()) {
        const attachment = getDraft(sessionId).attachments.find((item) => item.id === id)
        if (attachment?.isImage && !canAttachImages()) {
          showToast({ key: 'imageRequiresFlash', type: 'error' })
          return
        }
        retryDraftAttachment(sessionId, id, useSettings.getState().apiKey ?? '')
      }
    },
    [sessionId]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory) {
        removeDraftAttachment(sessionId, id)
      }
    },
    [sessionId]
  )
  const dragging = useFileDrop(acceptFiles)

  /** 转写结果插入到光标处，并把光标移到插入内容之后 */
  const voice = useVoiceInput((transcript) => {
    const textarea = textareaRef.current
    const current = getDraft(sessionId).text
    const start = textarea?.selectionStart ?? current.length
    const end = textarea?.selectionEnd ?? current.length
    setText(current.slice(0, start) + transcript + current.slice(end))
    requestAnimationFrame(() => {
      textarea?.focus({ preventScroll: true })
      textarea?.setSelectionRange(start + transcript.length, start + transcript.length)
    })
  })

  // 欢迎页导入后会话 ID 不变，不能依赖卸载取消语音；订阅开始事件也覆盖快速完成的导入。
  const cancelVoice = voice.cancel
  useEffect(
    () =>
      useChatStore.subscribe((state, previous) => {
        if (state.importingHistory && !previous.importingHistory) {
          cancelVoice()
          setEditor(null)
        }
      }),
    [cancelVoice]
  )

  // 移动端录音时用频谱替代输入框内容
  const recording = voice.status === 'recording'

  // 排队、上传中或上传失败的附件都留在输入框，全部上传成功后才能发送
  const canSend = !importingHistory && !streaming && voice.status === 'idle' && draftReady
  const expandable = androidApp && voice.status === 'idle' && text.length > 0
  const showSend = !androidApp || streaming || text.trim().length > 0 || attachments.length > 0
  const attachmentPicker = (
    <AttachmentPicker
      disabled={importingHistory}
      onFiles={acceptFiles}
      onInsertText={(recognized) => {
        const previous = getDraft(sessionId).text
        setText(previous ? previous + '\n\n' + recognized : recognized)
      }}
    />
  )

  const send = () => {
    if (
      useChatStore.getState().importingHistory ||
      voice.status !== 'idle' ||
      !prepareDraftMessage(getDraft(sessionId), useUploads.getState().tasks)
    ) {
      return
    }
    // 切换模型后先检查已有图片，保留草稿和原来的分支。
    if (!canAttachImages()) {
      const current = sessionId ? useChatStore.getState().sessionCache[sessionId] : null
      const hasImage =
        getDraft(sessionId).attachments.some((attachment) => attachment.isImage) ||
        (current &&
          getVisibleMessages(current).some(
            (message) => message.role === 'user' && message.files.some((file) => file.isImage)
          ))
      if (hasImage) {
        showToast({ key: 'imageRequiresFlash', type: 'error' })
        return
      }
    }
    // 文本与上传完成态由提交动作读取最新快照，不使用上一次渲染的草稿。
    if (!ensureApiKey() || !sendMessage(sessionId)) {
      return
    }
    stopReadAloud()
    if (isMobile) {
      textareaRef.current?.blur()
    } else {
      textareaRef.current?.focus()
    }
  }

  return (
    <div
      className={clsx(styles.wrapper, sessionId === null ? styles.home : styles.session)}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          textareaRef.current?.focus({ preventScroll: true })
        }
      }}
    >
      {quote ? (
        <div className={styles.quotePreview} role="group" aria-label={t('quotedReply')}>
          <span className={styles.quoteLabel}>{t('quotedReply')}</span>
          <span className={styles.quoteText}>{quote}</span>
          <IconButton
            size="xl"
            tooltip={t('removeQuotedReply')}
            icon={<IconCloseOutline16 />}
            onClick={() => setDraftQuote(sessionId, null)}
          />
        </div>
      ) : null}
      <DraftAttachments items={attachments} onRetry={retryFile} onRemove={removeFile} />
      {editor && !importingHistory ? (
        <DraftEditor
          text={text}
          cursor={editor}
          setText={setText}
          onClose={(selection) => {
            setEditor(null)
            requestAnimationFrame(() => {
              textareaRef.current?.setSelectionRange(selection.start, selection.end)
            })
          }}
        />
      ) : null}
      <div className={clsx(styles.textareaWrapper, expandable && styles.canExpand)}>
        <textarea
          ref={textareaRef}
          className={clsx(styles.textarea, recording && isMobile && styles.textareaHidden)}
          placeholder={t(quote ? 'quoteFollowUpPlaceholder' : 'chatInputPlaceholderChat')}
          rows={2}
          aria-label={t('chatInputPlaceholderChat')}
          enterKeyHint={androidApp ? 'enter' : 'send'}
          // 移动端不自动聚焦，避免一打开就弹出键盘
          autoFocus={!isMobile}
          disabled={importingHistory}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onMouseDown={(event) => {
            // 首次点击时手动聚焦，避免 Safari 把整个页面滚到输入框位置。
            if (isMobile && event.button === 0 && document.activeElement !== event.currentTarget) {
              event.preventDefault()
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
          onKeyDown={(event) => {
            const sendOnEnter = !androidApp || event.ctrlKey || event.metaKey
            if (
              sendOnEnter &&
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault()
              send()
            }
          }}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData.files)
            if (files.length > 0) {
              event.preventDefault()
              acceptFiles(files)
            }
          }}
        />
        {expandable ? (
          <IconButton
            size="xl"
            className={styles.expand}
            aria-label={t('editDraft')}
            aria-haspopup="dialog"
            icon={<ExpandIcon />}
            disabled={importingHistory}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const field = textareaRef.current
              if (field) {
                setEditor({ start: field.selectionStart, end: field.selectionEnd })
              }
            }}
          />
        ) : null}
        {recording && isMobile ? <Spectrum getAnalyser={voice.getAnalyser} /> : null}
        <div className={styles.mirror} aria-hidden>
          {`${text}\n`}
        </div>
      </div>
      <div className={clsx(styles.functionRow, showSend && styles.withSend)}>
        {/* 深度思考 / 智能搜索开关，tooltip 在按钮上方 */}
        <div ref={togglesRef} className={styles.toggles}>
          <Tooltip content={t('deactivatedThinkTooltip')}>
            <button
              type="button"
              className={clsx(styles.toggle, thinking && styles.selected)}
              aria-label={t('thinkingSwitch')}
              aria-pressed={thinking}
              onClick={() => setThinking(!thinking)}
            >
              <span className={styles.toggleFace}>
                <IconThinkOutline14 />
                <span className={styles.toggleLabel}>{t('thinkingSwitch')}</span>
                <span className={styles.shortLabel}>{t('thinkingShort')}</span>
              </span>
            </button>
          </Tooltip>
          <Tooltip content={t(flash ? 'deactivatedSearchTooltip' : 'flashSearchOnly')}>
            <button
              type="button"
              className={clsx(styles.toggle, flash && search && styles.selected)}
              aria-label={t('search')}
              aria-pressed={flash && search}
              disabled={!flash}
              onClick={() => setSearch(!search)}
            >
              <span className={styles.toggleFace}>
                <IconGlobeLanguageOutline14 />
                <span className={styles.toggleLabel}>{t('search')}</span>
                <span className={styles.shortLabel}>{t('searchShort')}</span>
              </span>
            </button>
          </Tooltip>
        </div>
        <div className={styles.right}>
          {androidApp ? attachmentPicker : null}
          <VoiceButton
            status={voice.status}
            disabled={!voice.available}
            seconds={voice.seconds}
            onClick={() => {
              if (
                voice.status !== 'idle' ||
                (!useChatStore.getState().importingHistory && ensureApiKey())
              ) {
                void voice.toggle()
              }
            }}
          />
          {androidApp ? null : attachmentPicker}
          {streaming && sessionId ? (
            <button
              type="button"
              className={styles.sendButton}
              aria-label={t('chatInputStopButtonTooltip')}
              onClick={() => {
                stopReadAloud()
                stopReply(sessionId)
              }}
            >
              <IconStopFill16 />
            </button>
          ) : showSend ? (
            <button
              type="button"
              className={clsx(styles.sendButton, !canSend && styles.disabled)}
              aria-label={t('send')}
              aria-disabled={!canSend}
              onClick={send}
            >
              <IconSendOutline16 />
            </button>
          ) : null}
        </div>
      </div>
      {dragging ? <DragMask /> : null}
    </div>
  )
}
