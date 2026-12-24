import type { ReactNode } from 'react'
import { cx } from '../lib/cx'

export interface Action {
  label: ReactNode
  onClick: () => void
  danger?: boolean
}

/** iOS-style bottom action sheet. */
export function ActionSheet({ title, actions, onClose }: { title?: ReactNode; actions: Action[]; onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
      <div className="safe-bottom w-full space-y-2 p-3" onClick={(e) => e.stopPropagation()}>
        <div className="overflow-hidden rounded-2xl bg-surface">
          {title && <div className="border-b border-line px-4 py-3 text-center text-sm text-muted">{title}</div>}
          {actions.map((a, i) => (
            <button
              key={i}
              onClick={() => { onClose(); a.onClick() }}
              className={cx('block h-14 w-full border-b border-line text-[17px] last:border-0 active:bg-surface-2', a.danger ? 'text-bad' : 'text-accent')}
            >
              {a.label}
            </button>
          ))}
        </div>
        <button onClick={onClose} className="h-14 w-full rounded-2xl bg-surface text-[17px] font-semibold text-accent">Cancel</button>
      </div>
    </div>
  )
}
