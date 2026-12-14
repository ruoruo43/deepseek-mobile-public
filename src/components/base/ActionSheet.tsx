import type { ReactNode } from 'react'
import { Modal } from './Modal.js'
import styles from './ActionSheet.module.css'

type ActionSheetProps = {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}

export function ActionSheet({ title, onClose, children, footer }: ActionSheetProps) {
  return (
    <Modal
      title={title}
      closable
      className={styles.sheet}
      headerClassName={styles.header}
      mainClassName={styles.body}
      footer={footer}
      onClose={onClose}
    >
      {children}
    </Modal>
  )
}
