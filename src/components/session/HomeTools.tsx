import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setHomeTools, useSettings } from '../../services/settings.js'
import { defaultTools, toolIds, type QuickTool } from '../../services/quickTools.js'
import { useChatStore } from '../../services/chat/store.js'
import { ActionSheet } from '../base/ActionSheet.js'
import { Button } from '../base/Button.js'
import {
  DocumentIcon,
  GridIcon,
  IdeaIcon,
  LanguagesIcon,
  ListIcon,
  PenIcon,
  ScanIcon,
} from '../base/SurfaceIcons.js'
import { IconChevronRightOutline14 } from '../base/icons.js'
import { ImageTextDialog } from '../chatInput/ImageTextDialog.js'
import styles from './HomeTools.module.css'

const tools = {
  summary: { label: 'quickSummarize', prompt: 'quickSummarizeText', icon: DocumentIcon },
  polish: { label: 'quickPolish', prompt: 'quickPolishText', icon: PenIcon },
  explain: { label: 'quickExplain', prompt: 'quickExplainText', icon: IdeaIcon },
  translate: { label: 'quickTranslate', prompt: 'quickTranslateText', icon: LanguagesIcon },
  minutes: { label: 'quickMinutes', prompt: 'quickMinutesText', icon: ListIcon },
  ocr: { label: 'quickOcr', icon: ScanIcon },
} as const

export function HomeTools({ onInsert }: { onInsert: (text: string) => void }) {
  const t = useTranslate()
  const home = useSettings((state) => state.homeTools)
  const blocked = useChatStore((state) => state.importingHistory)
  const [panel, setPanel] = useState<'tools' | 'ocr' | null>(null)
  const [selection, setSelection] = useState<QuickTool[] | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const close = () => {
    setPanel(null)
    setSelection(null)
    trigger.current?.focus({ preventScroll: true })
  }
  const apply = (id: QuickTool) => {
    if (blocked) {
      return
    }
    if (id === 'ocr') {
      setPanel('ocr')
      return
    }
    setPanel(null)
    onInsert(t(tools[id].prompt))
  }

  return (
    <>
      <div className={styles.tray} role="group" aria-label={t('quickPrompts')}>
        {home.map((id) => {
          const { label, icon: Icon } = tools[id]
          return (
            <button
              key={id}
              type="button"
              disabled={blocked}
              onClick={(event) => {
                trigger.current = event.currentTarget
                apply(id)
              }}
            >
              <span className={styles.icon} data-tool={id}>
                <Icon />
              </span>
              {t(label)}
            </button>
          )
        })}
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={(event) => {
            trigger.current = event.currentTarget
            setPanel('tools')
          }}
        >
          <span className={styles.icon}>
            <GridIcon />
          </span>
          {t('showTools')}
        </button>
      </div>
      {panel === 'tools' ? (
        <ActionSheet
          title={t(selection ? 'editHomeTools' : 'allTools')}
          onClose={close}
          footer={
            <Button
              size="l"
              className={styles.manage}
              variant={selection ? 'primary' : 'outlined'}
              disabled={!!selection && selection.length !== defaultTools.length}
              onClick={() => {
                if (!selection) {
                  setSelection(home)
                } else {
                  setHomeTools(selection)
                  close()
                }
              }}
            >
              {t(selection ? 'finishDraft' : 'editHomeTools')}
            </Button>
          }
        >
          {selection ? <p className={styles.hint}>{t('chooseHomeTools')}</p> : null}
          <div className={styles.list}>
            {toolIds.map((id) => {
              const { label, icon: Icon } = tools[id]
              const index = selection?.indexOf(id) ?? -1
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={t(label)}
                  aria-pressed={selection ? index >= 0 : undefined}
                  disabled={
                    selection ? index < 0 && selection.length === defaultTools.length : blocked
                  }
                  onClick={() => {
                    if (!selection) {
                      apply(id)
                    } else {
                      setSelection(
                        index < 0 ? [...selection, id] : selection.filter((item) => item !== id)
                      )
                    }
                  }}
                >
                  <span className={styles.icon} data-tool={id}>
                    <Icon />
                  </span>
                  <span>{t(label)}</span>
                  {selection ? (
                    <span className={styles.order}>{index >= 0 ? index + 1 : null}</span>
                  ) : (
                    <IconChevronRightOutline14 />
                  )}
                </button>
              )
            })}
          </div>
        </ActionSheet>
      ) : null}
      {panel === 'ocr' ? (
        <ImageTextDialog
          onClose={close}
          onInsert={(text) => {
            trigger.current = null
            onInsert(text)
          }}
        />
      ) : null}
    </>
  )
}
