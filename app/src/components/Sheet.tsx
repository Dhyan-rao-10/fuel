import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../lib/cx'
import { IconClose } from './icons'

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Slides a copy of a closed sheet away, however it was closed: React has already let go of the real one. */
function slideAway(node: HTMLElement) {
  if (reduced() || document.hidden) return
  const ghost = node.cloneNode(true) as HTMLElement
  ghost.removeAttribute('role')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  ghost.style.pointerEvents = 'none'
  const [shade, panel] = ghost.children as unknown as HTMLElement[]
  shade.classList.remove('anim-fade')
  panel.classList.remove('anim-sheet')
  const scrolled = node.querySelector('[data-scroll]')?.scrollTop ?? 0
  queueMicrotask(() => {
    if (node.isConnected) return // React's development mode only pretends to close it
    document.body.append(ghost)
    ghost.querySelector('[data-scroll]')!.scrollTop = scrolled
    animateAway(shade, panel, () => ghost.remove())
  })
}

function animateAway(shade: HTMLElement, panel: HTMLElement, done: () => void) {
  const opts = { duration: 260, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' } as const
  shade.animate([{ opacity: shade.style.opacity || 1 }, { opacity: 0 }], opts)
  panel.animate([{ transform: panel.style.transform || 'none' }, { transform: 'translateY(100%)' }], opts).finished
    .catch(() => {}).finally(done)
}

/**
 * A screen that slides up over the app. Close it with the button, by pulling it down, or by tapping
 * outside. `auto` is as tall as its content; `full` fills the screen. It always stays above the keyboard.
 */
export function Sheet({ title, onClose, children, right, footer, size = 'full', closeLabel = 'Close' }: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  right?: ReactNode
  footer?: ReactNode
  size?: 'full' | 'auto'
  closeLabel?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; at: number } | null>(null)

  useLayoutEffect(() => {
    const node = root.current!
    return () => slideAway(node)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const open = document.querySelectorAll('[role="dialog"]')
      if (open[open.length - 1] === root.current) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const parts = () => [...root.current!.children] as HTMLElement[]
  const pull = (y: number) => {
    const [shade, panel] = parts()
    const d = Math.max(0, y - drag.current!.y)
    panel.classList.remove('anim-sheet')
    panel.style.transition = 'none'
    panel.style.transform = d ? `translateY(${d}px)` : ''
    shade.style.opacity = String(Math.max(0, 1 - d / panel.offsetHeight))
    return d
  }

  return createPortal(
    <div ref={root} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} className="sheet fixed inset-0 z-40">
      <div className="anim-fade absolute inset-0 bg-[var(--shade)]" onClick={onClose} />
      <div className={cx('above-keyboard pointer-events-none absolute inset-x-0 flex flex-col justify-end pt-[calc(env(safe-area-inset-top)+0.5rem)]', 'anim-sheet')}>
        <div className={cx('pointer-events-auto mx-auto flex w-full max-w-lg flex-col overflow-hidden rounded-t-[1.75rem] bg-bg', size === 'full' ? 'h-full' : 'max-h-full')}>
          <header
            className="shrink-0 touch-none px-4 pt-2 pb-1"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button, a, input, select, label')) return
              drag.current = { y: e.clientY, at: e.timeStamp }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => drag.current && pull(e.clientY)}
            onPointerUp={(e) => {
              if (!drag.current) return
              const d = pull(e.clientY)
              const speed = d / Math.max(1, e.timeStamp - drag.current.at)
              drag.current = null
              if (d > 120 || (d > 30 && speed > 0.5)) return onClose()
              const [shade, panel] = parts()
              panel.style.transition = 'transform 0.25s var(--ease-ios)'
              panel.style.transform = ''
              shade.style.opacity = ''
            }}
            onPointerCancel={(e) => { if (drag.current) { pull(drag.current.y); drag.current = null; e.currentTarget.releasePointerCapture?.(e.pointerId) } }}
          >
            <div className="mx-auto h-1 w-9 rounded-full bg-surface-2" />
            <div className="flex min-h-12 items-center gap-1">
              <h2 className="min-w-0 flex-1 line-clamp-2 text-xl leading-7 font-bold tracking-tight">{title}</h2>
              {right}
              <button onClick={onClose} aria-label={closeLabel} className="-mr-2 flex size-11 shrink-0 items-center justify-center text-muted">
                <span className="flex size-8 items-center justify-center rounded-full bg-surface"><IconClose /></span>
              </button>
            </div>
          </header>
          <div data-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
          {footer && <div className="shrink-0 bg-bg px-4 pt-3"><div className="safe-bottom"><div className="pb-3">{footer}</div></div></div>}
          {!footer && <div className="safe-bottom shrink-0" />}
        </div>
      </div>
    </div>,
    document.body,
  )
}
