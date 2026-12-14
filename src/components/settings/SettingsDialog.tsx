import clsx from 'clsx'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  IconChevronRightOutline14,
  IconDarkOutline16,
  IconDataOutline16,
  IconDownloadOutline16,
  IconFollowsystemOutline16,
  IconLightOutline16,
  IconLinkOutline16,
  IconLoadingOutline16,
  IconRefreshOutline16,
  IconSettingsOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import {
  BackupError,
  clearHistory,
  exportHistory,
  importHistory,
} from '../../services/chat/backup.js'
import { useIsMobile } from '../../app/viewport.js'
import { parseAccountBalance, type AccountBalance } from '../../services/api/balance.js'
import { queryBalance } from '../../services/api/client.js'
import { requestDeadline } from '../../services/api/deadline.js'
import { useChatStore } from '../../services/chat/store.js'
import { androidApp, saveAndroidFile } from '../../services/android.js'
import { regionCodes, getRegionName, provinces } from '../../services/location.js'
import {
  isChineseBrowser,
  setLocale,
  setLocation,
  setThemePreference,
  setTtsVoice,
  useSettings,
  type ThemePreference,
} from '../../services/settings.js'
import { useTranslate, type TranslationKey, type TranslationMessage } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { ApiKeyConfirm, ApiKeyField, useApiKeyEditor } from './ApiKeyField.js'
import { InstructionsSetting, ModelConnectionButton, ModelSelect } from './ConversationSettings.js'
import { GitHubUpdates } from './GitHubUpdates.js'
import { TypographySetting } from './TypographySetting.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import styles from './Settings.module.css'

/** 桌面端使用标签切换，Android 手机端从设置目录进入各分组。 */
export const SettingsDialog = () => {
  const open = useSettingsDialog((state) => state.open)
  const historyImport = useHistoryImport()
  return open ? <SettingsContent historyImport={historyImport} /> : null
}

const sections: { value: SettingsSection; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'general',
    label: 'settingDialogAsideGeneralOptionLabel',
    icon: <IconSettingsOutline16 />,
  },
  { value: 'data', label: 'settingDialogAsideDataOptionLabel', icon: <IconDataOutline16 /> },
  { value: 'updates', label: 'githubUpdates', icon: <IconRefreshOutline16 /> },
]

const mobileSections = {
  connection: { label: 'settingsConnectionPage', icon: <IconLinkOutline16 /> },
  appearance: { label: 'settingsAppearancePage', icon: <IconLightOutline16 /> },
  assistant: { label: 'settingsConversationPage', icon: <IconSettingsOutline16 /> },
  storage: { label: 'settingDialogAsideDataOptionLabel', icon: <IconDataOutline16 /> },
  updates: { label: 'githubUpdates', icon: <IconRefreshOutline16 /> },
} satisfies Record<string, { label: TranslationKey; icon: ReactNode }>

type MobileSection = keyof typeof mobileSections
type MobilePage = 'menu' | MobileSection

const mobileEntry: Record<SettingsSection, MobilePage> = {
  general: 'menu',
  data: 'connection',
  updates: 'updates',
}

const mobileGroups: { label: TranslationKey; items: MobileSection[] }[] = [
  { label: 'settingsPreferencesGroup', items: ['connection', 'appearance', 'assistant'] },
  { label: 'settingsMaintenanceGroup', items: ['storage', 'updates'] },
]

const MobileSettingsMenu = ({
  apiConfigured,
  onSelect,
}: {
  apiConfigured: boolean
  onSelect: (page: MobileSection) => void
}) => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const fontSize = useSettings((state) => state.fontSize)
  const theme = useSettings((state) => state.themePreference)
  const chatCount = useChatStore((state) => state.sessions.length)
  const model = useSettings((state) => state.model)
  const version = document.querySelector<HTMLMetaElement>(
    'meta[name="application-version"]'
  )?.content
  const summaries: Partial<Record<MobileSection, string>> = {
    connection: t(apiConfigured ? 'apiKeySaved' : 'settingsApiUnconfigured'),
    appearance: `${t(locale === 'zh-CN' ? 'settingsLocaleZhCN' : 'settingsLocaleEnUS')} · ${fontSize}%`,
    assistant: t(model === 'deepseek-flash' ? 'modelFlashLabel' : 'modelProLabel'),
    storage: t('localChatCount', { count: chatCount }),
    updates: version ? `v${version}` : undefined,
  }
  return (
    <>
      <div className={styles.themeSwitch} role="radiogroup" aria-label={t('appearanceShortcut')}>
        {themeOptions.map((item) => (
          <button
            type="button"
            key={item.value}
            role="radio"
            aria-checked={item.value === theme}
            onClick={() => setThemePreference(item.value)}
          >
            {item.icon}
            {t(item.label)}
          </button>
        ))}
      </div>
      {mobileGroups.map((group) => (
        <section key={group.label} className={styles.settingsGroup}>
          <h2>{t(group.label)}</h2>
          <div className={styles.settingsRows}>
            {group.items.map((item) => (
              <button
                key={item}
                type="button"
                className={styles.settingsRow}
                data-section={item}
                onClick={() => onSelect(item)}
              >
                <span className={styles.settingsRowIcon}>{mobileSections[item].icon}</span>
                <span className={styles.settingsRowText}>
                  <span>{t(mobileSections[item].label)}</span>
                  {summaries[item] ? <small>{summaries[item]}</small> : null}
                </span>
                <IconChevronRightOutline14 />
              </button>
            ))}
          </div>
        </section>
      ))}
    </>
  )
}

const SettingsContent = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const useMobileMenu = isMobile && androidApp
  const tabId = useId()
  const [section, setSection] = useState(() => useSettingsDialog.getState().section)
  const [mobilePage, setMobilePage] = useState<MobilePage>(() => mobileEntry[section])
  const mobileHeading = useRef<HTMLSpanElement>(null)
  const onMobileDetail = useMobileMenu && mobilePage !== 'menu'
  const apiKeyEditor = useApiKeyEditor()
  const historyDelete = useHistoryDelete()
  const replacingHistory = useChatStore((state) => state.importingHistory)
  const historyBusy = historyImport.busy || historyDelete.busy || replacingHistory

  useEffect(() => {
    mobileHeading.current?.focus({ preventScroll: true })
  }, [useMobileMenu, mobilePage])

  const close = () => {
    if (historyDelete.busy) {
      return
    }
    if (onMobileDetail) {
      setMobilePage('menu')
      return
    }
    historyImport.dismiss()
    closeSettings()
  }

  const appearance = (
    <>
      <ThemeSetting />
      {androidApp ? <TypographySetting /> : null}
      <LocaleSetting />
    </>
  )
  const model = <SettingCell label={t('chatModel')} status={null} action={<ModelSelect />} />
  const connection = (
    <>
      <ApiKeyField editor={apiKeyEditor} />
      {apiKeyEditor.apiKey && !apiKeyEditor.showInput ? (
        <>
          <SettingCell
            label={t('settingsConnectionPage')}
            status={null}
            action={<ModelConnectionButton />}
          />
          {androidApp ? <BalanceSetting apiKey={apiKeyEditor.apiKey} /> : null}
        </>
      ) : null}
    </>
  )
  const apiKeyConfirm = isMobile ? <ApiKeyConfirm editor={apiKeyEditor} /> : null
  const storage = (
    <>
      <ImportHistory historyImport={historyImport} disabled={historyBusy} />
      <ExportHistory disabled={historyBusy} />
      <SettingCell
        label={t('deleteAllSessions')}
        status={null}
        action={
          <Button
            variant="dangerOutlined"
            size="m"
            className={styles.cellButton}
            disabled={historyBusy}
            onClick={historyDelete.open}
          >
            {t('delete')}
          </Button>
        }
      />
    </>
  )
  const mobileContents: Record<MobilePage, ReactNode> = {
    menu: (
      <MobileSettingsMenu apiConfigured={Boolean(apiKeyEditor.apiKey)} onSelect={setMobilePage} />
    ),
    appearance,
    connection: (
      <>
        {connection}
        {apiKeyConfirm}
      </>
    ),
    assistant: (
      <>
        {model}
        <TtsVoiceSetting />
        <LocationSetting />
        <InstructionsSetting />
      </>
    ),
    storage,
    updates: <GitHubUpdates />,
  }
  const title = t(onMobileDetail ? mobileSections[mobilePage].label : 'settings')
  return (
    <>
      <Modal
        title={
          useMobileMenu ? (
            <div className={styles.mobileTitle}>
              {onMobileDetail ? (
                <IconButton
                  size="xl"
                  className={styles.settingsBack}
                  icon={<IconChevronRightOutline14 />}
                  aria-label={t('settingsBack')}
                  onClick={close}
                />
              ) : null}
              <span ref={mobileHeading} tabIndex={-1}>
                {title}
              </span>
            </div>
          ) : (
            title
          )
        }
        closable={!onMobileDetail}
        className={clsx(styles.dialog, useMobileMenu && styles.mobileDialog)}
        headerClassName={useMobileMenu ? styles.mobileHeader : undefined}
        mainClassName={styles.dialogMain}
        onClose={close}
      >
        {useMobileMenu ? (
          <div
            key={mobilePage}
            role="region"
            aria-label={title}
            data-settings-content
            className={styles.content}
          >
            {mobileContents[mobilePage]}
          </div>
        ) : (
          <>
            <div role="tablist" className={styles.navigation}>
              {sections
                .filter((item) => androidApp || item.value !== 'updates')
                .map((item) => (
                  <button
                    key={item.value}
                    id={tabId + '-' + item.value}
                    type="button"
                    role="tab"
                    aria-selected={section === item.value}
                    aria-controls={tabId + '-content'}
                    className={clsx(styles.navItem, section === item.value && styles.navItemActive)}
                    onClick={() => setSection(item.value)}
                  >
                    {item.icon}
                    <span>{t(item.label)}</span>
                  </button>
                ))}
            </div>
            <div
              id={tabId + '-content'}
              role="tabpanel"
              aria-labelledby={tabId + '-' + section}
              data-settings-content
              className={styles.content}
            >
              {section === 'general' ? (
                <>
                  {appearance}
                  <TtsVoiceSetting />
                  <LocationSetting />
                  {model}
                  <InstructionsSetting />
                </>
              ) : section === 'data' ? (
                <>
                  {connection}
                  {storage}
                  {apiKeyConfirm}
                </>
              ) : (
                <GitHubUpdates />
              )}
            </div>
          </>
        )}
      </Modal>
      {historyImport.file ? <ImportConfirm historyImport={historyImport} /> : null}
      {historyDelete.opened ? <DeleteAllConfirm historyDelete={historyDelete} /> : null}
    </>
  )
}

/** 删除确认保留在设置之上；失败可重试，成功只关闭确认弹窗。 */
const DeleteAllConfirm = ({
  historyDelete,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('deleteAllSessionsModalTitle')}
      className={styles.deleteConfirm}
      onClose={historyDelete.cancel}
      footer={
        <div className={styles.deleteActions} aria-busy={historyDelete.busy}>
          <Button
            variant="outlined"
            autoFocus
            disabled={historyDelete.busy}
            onClick={historyDelete.cancel}
          >
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={historyDelete.busy}
            onClick={() => void historyDelete.confirm()}
          >
            {t(historyDelete.busy ? 'historyDeleting' : 'deleteAllSessions')}
          </Button>
        </div>
      }
    >
      {t('deleteAllSessionsModalDescription')}
    </Modal>
  )
}

const useHistoryDelete = () => {
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const deleting = useRef(false)

  const confirm = async () => {
    if (deleting.current) {
      return
    }
    deleting.current = true
    setBusy(true)
    try {
      await clearHistory()
      setOpened(false)
      showToast({ key: 'historyDeleted' })
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  return {
    opened,
    busy,
    open: () => setOpened(true),
    cancel: () => {
      if (!deleting.current) {
        setOpened(false)
      }
    },
    confirm,
  }
}

const LocationSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const province =
    location?.region === 'CN'
      ? provinces.find((item) => item.code === location.province)
      : undefined

  return (
    <SettingCell
      label={t('settingsLocation')}
      status={null}
      className={styles.locationCell}
      action={
        <div className={styles.locationSelectors}>
          {isChineseBrowser() ? (
            <>
              <Select
                ariaLabel={t('settingsLocationProvince')}
                className={styles.provinceSelect}
                value={province?.code ?? ''}
                placeholder={t('settingsLocationProvince')}
                options={provinces.map((item) => ({ value: item.code, label: item.name }))}
                onChange={(value) => {
                  if (value !== province?.code) {
                    setLocation({ region: 'CN', province: value })
                  }
                }}
              />
              <Select
                ariaLabel={t('settingsLocationCity')}
                className={styles.citySelect}
                value={province ? (location?.city ?? '') : ''}
                disabled={!province?.cities.length}
                placeholder={t('settingsLocationCity')}
                options={
                  province?.cities.map((item) => ({ value: item.code, label: item.name })) ?? []
                }
                onChange={(value) => {
                  if (province) {
                    setLocation({ region: 'CN', province: province.code, city: value })
                  }
                }}
              />
            </>
          ) : (
            <Select
              ariaLabel={t('settingsLocationRegion')}
              className={styles.regionSelect}
              value={location?.region ?? ''}
              placeholder={t('settingsLocationRegion')}
              options={regionCodes
                .map((code) => ({ value: code, label: getRegionName(code, locale) }))
                .sort((a, b) => a.label.localeCompare(b.label, locale))}
              onChange={(value) => setLocation({ region: value })}
            />
          )}
        </div>
      }
    />
  )
}

const LocaleSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  return (
    <SettingCell
      label={t('settingsLocalePreference')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsLocalePreference')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settingsLocaleZhCN'), lang: 'zh-CN' },
            { value: 'en-US', label: t('settingsLocaleEnUS'), lang: 'en' },
          ]}
          onChange={setLocale}
        />
      }
    />
  )
}

/** 朗读音色：stella（海星，女声）/ tide（暗潮，男声） */
const TtsVoiceSetting = () => {
  const t = useTranslate()
  const ttsVoice = useSettings((state) => state.ttsVoice)
  return (
    <SettingCell
      label={t('settingsTtsVoice')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsTtsVoice')}
          value={ttsVoice}
          options={[
            { value: 'stella', label: t('settingsTtsVoiceStella') },
            { value: 'tide', label: t('settingsTtsVoiceTide') },
          ]}
          onChange={setTtsVoice}
        />
      }
    />
  )
}

/** 覆盖导入的二次确认，叠在设置弹窗上 */
const ImportConfirm = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('historyImportConfirmTitle')}
      className={styles.importConfirm}
      onClose={historyImport.cancel}
      footer={
        <>
          <Button variant="outlined" size="m" autoFocus onClick={historyImport.cancel}>
            {t('cancel')}
          </Button>
          <Button variant="dangerOutlined" size="m" onClick={() => void historyImport.confirm()}>
            {t('historyImportConfirm')}
          </Button>
        </>
      }
    >
      <div className={styles.importConfirmText}>{t('historyImportConfirmDescription')}</div>
    </Modal>
  )
}

const themeOptions: { value: ThemePreference; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'avatarMenuSettingsDialogThemeSelectLightOption',
    icon: <IconLightOutline16 />,
  },
  {
    value: 'dark',
    label: 'avatarMenuSettingsDialogThemeSelectDarkOption',
    icon: <IconDarkOutline16 />,
  },
  {
    value: 'system',
    label: 'avatarMenuSettingsDialogThemeSelectSystemOption',
    icon: <IconFollowsystemOutline16 />,
  },
]

/**
 * 主题项：标题下方浅色 / 深色 / 跟随系统三个选块。
 * 与下方语言选项连续排列。
 */
const ThemeSetting = () => {
  const t = useTranslate()
  const themePreference = useSettings((state) => state.themePreference)
  const label = t('avatarMenuSettingsDialogThemeItemLabel')
  return (
    <div className={styles.theme}>
      {label}
      <div role="radiogroup" aria-label={label} className={styles.themeOptions}>
        {themeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            data-theme-choice={option.value}
            aria-checked={themePreference === option.value}
            className={clsx(
              styles.themeOption,
              themePreference === option.value && styles.themeOptionSelected
            )}
            onClick={() => setThemePreference(option.value)}
          >
            {option.icon}
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** `reason` 为失败原因的文案 key，展示时按当前语言翻译后填入 `message` 参数。 */
type Status = (TranslationMessage & { error?: boolean; reason?: TranslationKey }) | null

/** 导出失败附带原因：预期的错误用对应文案作原因，其他错误用错误信息。 */
const errorStatus = (key: TranslationKey, error: unknown): Status => ({
  key,
  ...(error instanceof BackupError
    ? { reason: error.key }
    : { params: { message: error instanceof Error ? error.message : String(error) } }),
  error: true,
})

const BalanceSetting = ({ apiKey }: { apiKey: string }) => {
  const t = useTranslate()
  const [balance, setBalance] = useState<AccountBalance | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const task = useRef<AbortController | null>(null)
  useEffect(() => {
    setBalance(null)
    setFailed(false)
    return () => task.current?.abort()
  }, [apiKey])

  const check = async () => {
    if (task.current) {
      return
    }
    const controller = new AbortController()
    task.current = controller
    const deadline = requestDeadline(controller.signal, 15_000)
    setBusy(true)
    setFailed(false)
    try {
      const result = parseAccountBalance(await queryBalance(apiKey, deadline.signal))
      if (!controller.signal.aborted && useSettings.getState().apiKey === apiKey) {
        setBalance(result)
        setFailed(!result)
      }
    } catch {
      if (!controller.signal.aborted) {
        setFailed(true)
      }
    } finally {
      deadline.dispose()
      if (task.current === controller) {
        task.current = null
        setBusy(false)
      }
    }
  }
  const amounts = balance?.balances.map(({ currency, total }) => `${currency} ${total}`).join(' · ')
  return (
    <SettingCell
      label={t('apiBalance')}
      description={
        balance?.available === false ? `${amounts} · ${t('balanceUnavailable')}` : amounts
      }
      status={failed ? { key: 'balanceFailed', error: true } : null}
      action={
        <Button
          className={styles.cellButton}
          variant="outlined"
          size="m"
          disabled={busy}
          onClick={() => void check()}
        >
          {t(busy ? 'balanceChecking' : 'balanceCheck')}
        </Button>
      }
    />
  )
}

const SettingCell = ({
  label,
  description,
  status,
  action,
  className,
}: {
  label: string
  description?: string
  status: Status
  action: ReactNode
  className?: string
}) => {
  const t = useTranslate()
  return (
    <div className={clsx(styles.cell, styles.row, className)}>
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {status || description ? (
          <div className={clsx(styles.description, status?.error && styles.error)}>
            {status
              ? t(status.key, status.reason ? { message: t(status.reason) } : status.params)
              : description}
          </div>
        ) : null}
      </div>
      {action}
    </div>
  )
}

/** 选文件后先提示覆盖；确认后才检查文件并执行导入，任何错误都提示导入失败。 */
const useHistoryImport = () => {
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<{ processed: number; total?: number } | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const importing = useRef(false)

  const confirm = async () => {
    if (!file || importing.current) {
      return
    }
    importing.current = true
    setFile(null)
    setProgress({ processed: 0 })
    setStatus(null)
    try {
      const count = await importHistory(file, (processed, total) =>
        setProgress({ processed, total })
      )
      setStatus({ key: count === 1 ? 'historyImportedOne' : 'historyImported', params: { count } })
    } catch {
      setStatus({ key: 'historyImportFailed', error: true })
    } finally {
      importing.current = false
      setProgress(null)
    }
  }

  return {
    file,
    busy: progress !== null,
    progress,
    status,
    select: setFile,
    cancel: () => setFile(null),
    dismiss: () => {
      setFile(null)
      setStatus(null)
    },
    confirm,
  }
}

/** 导入 = 覆盖：用选中文件替换本地全部会话与附件。 */
const ImportHistory = ({
  historyImport,
  disabled,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
  disabled: boolean
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)
  const { progress } = historyImport

  return (
    <SettingCell
      className={progress ? styles.importing : undefined}
      label={t('historyImport')}
      description={t('historyImportDescription')}
      status={historyImport.status}
      action={
        <>
          <Button
            variant="outlined"
            size="m"
            className={clsx(styles.cellButton, styles.uploadButton)}
            aria-busy={historyImport.busy}
            aria-label={historyImport.busy ? t('historyImport') : undefined}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {progress ? (
              <IconLoadingOutline16 />
            ) : (
              <>
                <IconUploadOutline14 />
                {t('upload')}
              </>
            )}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                historyImport.select(file)
              }
            }}
          />
          {progress?.total !== undefined && (
            <div className={styles.importProgress}>
              <div
                className={styles.importTrack}
                role="progressbar"
                aria-label={t('historyImport')}
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.processed}
              >
                <span
                  style={{
                    width: `${progress.total ? (progress.processed / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <span>
                {progress.processed} / {progress.total}
              </span>
            </div>
          )}
        </>
      }
    />
  )
}

/** 将全部会话及图片导出为 ZIP 文件并下载 */
const ExportHistory = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const empty = useChatStore((state) => state.sessions.length === 0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  const onExport = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportHistory()
      if (androidApp) {
        await saveAndroidFile(name, blob, 'application/zip')
        return
      }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCell
      label={t('exportAllLabel')}
      description={t('historyExportDescription')}
      status={status}
      action={
        <Button
          variant="outlined"
          size="m"
          className={styles.cellButton}
          disabled={disabled || busy || empty}
          onClick={() => void onExport()}
        >
          <IconDownloadOutline16 />
          {t('exportAllDownload')}
        </Button>
      }
    />
  )
}
