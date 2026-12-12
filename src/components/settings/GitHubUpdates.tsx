import clsx from 'clsx'
import { create } from 'zustand'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import {
  checkGitHubRelease,
  downloadGitHubUpdate,
  installGitHubUpdate,
} from '../../services/android.js'
import {
  parseGitHubUpdateResult,
  type GitHubUpdateError,
  type GitHubUpdateResult,
} from '../../services/githubUpdates.js'
import { Button } from '../base/Button.js'
import { IconLinkOutline14, IconRefreshOutline16 } from '../base/icons.js'
import styles from './GitHubUpdates.module.css'

const errorMessages = {
  rateLimited: 'githubUpdateRateLimited',
  notFound: 'githubUpdateNotFound',
  timeout: 'githubUpdateTimeout',
  networkError: 'githubUpdateNetworkError',
  unavailable: 'githubUpdateUnavailable',
  invalidRelease: 'githubUpdateInvalidRelease',
  invalidInstalledVersion: 'githubUpdateInvalidInstalledVersion',
  busy: 'githubUpdateBusy',
  hostError: 'githubUpdateUnavailable',
} satisfies Record<GitHubUpdateError, TranslationKey>

const packageMessages = {
  ready: 'githubUpdateReady',
  permissionSettings: 'githubUpdateInstallPermission',
  installerOpened: 'githubUpdateInstallerOpened',
  downloadRequired: 'githubUpdateDownloadRequired',
  downloadFailed: 'githubUpdateDownloadFailed',
  invalidApk: 'githubUpdateInvalidApk',
  installFailed: 'githubUpdateInstallFailed',
  busy: 'githubUpdateBusy',
} satisfies Record<string, TranslationKey>

// Android 下载由 Activity 持有。退出面板再回来继续显示同一次下载和安装入口。
type UpdateState = {
  operation: 'check' | 'download' | 'install' | null
  result: GitHubUpdateResult | null
  apkReady: boolean
  packageMessage: TranslationKey | null
}
const useUpdateState = create<UpdateState>(() => ({
  operation: null,
  result: null,
  apkReady: false,
  packageMessage: null,
}))
const setUpdate = useUpdateState.setState

export const GitHubUpdates = ({ embedded = false }: { embedded?: boolean }) => {
  const t = useTranslate()
  const installed = document.querySelector<HTMLMetaElement>(
    'meta[name="application-version"]'
  )?.content
  const { operation, result, apkReady, packageMessage } = useUpdateState()
  const release = result?.status === 'available' ? result : null

  const check = async () => {
    if (useUpdateState.getState().operation) {
      return
    }
    setUpdate({ operation: 'check', result: null, apkReady: false, packageMessage: null })
    try {
      setUpdate({ result: parseGitHubUpdateResult(installed || null, await checkGitHubRelease()) })
    } catch {
      setUpdate({ result: { status: 'hostError' } })
    } finally {
      setUpdate({ operation: null })
    }
  }

  const handlePackage = async () => {
    if (!release?.downloadAvailable || useUpdateState.getState().operation) {
      return
    }
    setUpdate({ operation: apkReady ? 'install' : 'download', packageMessage: null })
    try {
      const response = await (apkReady
        ? installGitHubUpdate(release.tag)
        : downloadGitHubUpdate(release.tag))
      const status =
        typeof response === 'object' && response !== null && 'status' in response
          ? (Object.keys(packageMessages).find((value) => value === response.status) as
              | keyof typeof packageMessages
              | undefined)
          : undefined
      if (status === 'ready' || status === 'downloadRequired') {
        setUpdate({ apkReady: status === 'ready' })
      }
      setUpdate({ packageMessage: status ? packageMessages[status] : 'githubUpdateDownloadFailed' })
    } catch {
      setUpdate({
        packageMessage: apkReady ? 'githubUpdateInstallFailed' : 'githubUpdateDownloadFailed',
      })
    } finally {
      setUpdate({ operation: null })
    }
  }

  return (
    <div className={clsx(styles.panel, embedded && styles.embedded)}>
      <div className={styles.header}>
        <dl className={styles.version}>
          <dt>{t('githubUpdateInstalledVersion')}</dt>
          <dd>{installed || t('githubUpdateUnknownVersion')}</dd>
        </dl>
        <Button
          size="m"
          variant={release ? 'outlined' : 'primary'}
          disabled={operation !== null}
          aria-busy={operation === 'check'}
          onClick={() => void check()}
        >
          <IconRefreshOutline16 />
          {t('githubUpdateCheck')}
        </Button>
      </div>
      <div className={styles.feedback} role="status">
        {operation === 'check' && <p>{t('githubUpdateChecking')}</p>}
        {result &&
          ('tag' in result ? (
            <p>
              {t(result.status === 'available' ? 'githubUpdateAvailable' : 'githubUpdateCurrent', {
                version: result.tag,
              })}
            </p>
          ) : (
            <p className={styles.error}>{t(errorMessages[result.status])}</p>
          ))}
        {operation === 'download' && <p>{t('githubUpdateDownloading')}</p>}
        {operation === 'install' && <p>{t('githubUpdateOpeningInstaller')}</p>}
        {packageMessage && <p>{t(packageMessage)}</p>}
      </div>
      {release && (
        <div className={styles.actions}>
          {release.downloadAvailable && (
            <Button size="m" disabled={operation !== null} onClick={() => void handlePackage()}>
              {t(apkReady ? 'githubUpdateInstall' : 'githubUpdateDownload')}
            </Button>
          )}
          <a className={styles.link} href={release.url}>
            <IconLinkOutline14 />
            {t(release.downloadAvailable ? 'githubUpdateReleaseNotes' : 'githubUpdateOpenRelease')}
          </a>
        </div>
      )}
    </div>
  )
}
