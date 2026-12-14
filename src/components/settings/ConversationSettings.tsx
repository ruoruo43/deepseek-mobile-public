import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { verifyApiKey } from '../../services/api/client.js'
import {
  instructionLimit,
  setAvailableModels,
  setChatModel,
  setInstructions,
  useSettings,
} from '../../services/settings.js'
import { androidApp } from '../../services/android.js'
import { ActionSheet } from '../base/ActionSheet.js'
import { IconCheckOutline16, IconChevronDownOutline14 } from '../base/icons.js'
import { Button } from '../base/Button.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import styles from './ConversationSettings.module.css'

export function ModelSelect({ fullName = false }: { fullName?: boolean }) {
  const t = useTranslate()
  const model = useSettings((state) => state.model)
  const availableModels = useSettings((state) => state.availableModels)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  if (androidApp) {
    const close = () => {
      setOpen(false)
      trigger.current?.focus({ preventScroll: true })
    }
    const modelLabel = (id: string) =>
      t(id === 'deepseek-flash' ? 'modelFlashLabel' : 'modelProLabel')
    return (
      <>
        <button
          type="button"
          className={styles.modelTrigger}
          aria-label={t('chooseChatModel')}
          aria-expanded={open}
          aria-haspopup="dialog"
          ref={trigger}
          onClick={() => setOpen(true)}
        >
          <span>
            {fullName ? 'DeepSeek ' : ''}
            {modelLabel(model)}
          </span>
          <IconChevronDownOutline14 />
        </button>
        {open ? (
          <ActionSheet title={t('chooseChatModel')} onClose={close}>
            <div className={styles.modelList} role="listbox" aria-label={t('chooseChatModel')}>
              {availableModels.map(({ id, images }) => (
                <button
                  key={id}
                  type="button"
                  role="option"
                  aria-label={modelLabel(id)}
                  aria-selected={id === model}
                  onClick={() => {
                    setChatModel(id)
                    close()
                  }}
                >
                  <span>
                    <strong>DeepSeek {modelLabel(id)}</strong>
                    <small>
                      {t(
                        id === 'deepseek-v4-pro'
                          ? 'modelProHint'
                          : images
                            ? 'modelFlashHint'
                            : 'modelTextHint'
                      )}
                    </small>
                  </span>
                  {id === model ? <IconCheckOutline16 /> : null}
                </button>
              ))}
            </div>
          </ActionSheet>
        ) : null}
      </>
    )
  }
  return (
    <Select
      value={model}
      options={availableModels.map(({ id }) => ({
        value: id,
        label: t(id === 'deepseek-flash' ? 'modelFlashLabel' : 'modelProLabel'),
      }))}
      ariaLabel={t('chooseChatModel')}
      onChange={setChatModel}
    />
  )
}

export function ModelConnectionButton() {
  const t = useTranslate()
  const apiKey = useSettings((state) => state.apiKey)
  const [checking, setChecking] = useState(false)
  async function check() {
    if (!apiKey || checking) {
      return
    }
    setChecking(true)
    try {
      const models = await verifyApiKey(apiKey)
      if (useSettings.getState().apiKey !== apiKey) {
        return
      }
      setAvailableModels(models)
      showToast({ key: 'modelCheckSuccess' })
    } catch {
      showToast({ key: 'modelCheckFailed', type: 'error' })
    } finally {
      setChecking(false)
    }
  }

  return apiKey ? (
    <Button size="m" variant="outlined" disabled={checking} onClick={() => void check()}>
      {t(checking ? 'apiKeyVerifying' : 'modelCheck')}
    </Button>
  ) : null
}

export function InstructionsSetting() {
  const t = useTranslate()
  const saved = useSettings((state) => state.instructions)
  const [draft, setDraft] = useState(saved)
  return (
    <div className={styles.instructions}>
      <label htmlFor="instructions">{t('personalInstructions')}</label>
      <p id="instructions-help">{t('personalInstructionsHelp')}</p>
      <textarea
        id="instructions"
        aria-describedby="instructions-help"
        maxLength={instructionLimit}
        rows={3}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <Button
        size="m"
        variant="outlined"
        disabled={draft === saved}
        onClick={() => {
          setInstructions(draft)
          showToast({ key: 'personalInstructionsSaved' })
        }}
      >
        {t('confirm')}
      </Button>
    </div>
  )
}
