import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import { Sheet } from './Sheet'

export interface Action {
  label: ReactNode
  onClick: () => void
  danger?: boolean
}

/** A short list of things to do, near your thumb. */
export function ActionSheet({ title, actions, onClose }: { title: string; actions: Action[]; onClose: () => void }) {
  return (
    <Sheet title={title} size="auto" onClose={onClose}>
      <div className="px-4 pb-3">
        <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">
          {actions.map((a, i) => (
            <button key={i} onClick={() => { onClose(); a.onClick() }} className={cx('block min-h-14 w-full px-4 text-left active:bg-surface-2', a.danger && 'text-bad')}>
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}
