import { useRef, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx'

const OPEN = 88

/** Swipe left to show an action, or all the way to do it, like Mail. The action must also be reachable by tapping. */
export function SwipeRow({ children, label, onAction, className }: { children: ReactNode; label: string; onAction: () => void; className?: string }) {
  const [open, setOpen] = useState(false)
  const row = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; y: number; from: number; on: boolean } | null>(null)
  /** Set after a swipe, so letting go doesn't also count as a tap on the row. */
  const swiped = useRef(false)

  const move = (x: number, animate: boolean) => {
    const el = row.current!
    el.style.transition = animate ? 'transform 0.25s var(--ease-ios)' : 'none'
    el.style.transform = x ? `translateX(${x}px)` : ''
  }
  const settle = (to: boolean) => { setOpen(to); move(to ? -OPEN : 0, true) }

  return (
    <div className={cx('relative overflow-hidden', className)}>
      <button
        tabIndex={open ? 0 : -1}
        aria-hidden={!open}
        onClick={() => { settle(false); onAction() }}
        className="absolute inset-y-0 right-0 flex w-full items-center justify-end bg-[#c5221b] px-5 font-semibold text-white"
      >
        {label}
      </button>
      <div
        ref={row}
        className="relative touch-pan-y bg-bg"
        onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY, from: open ? -OPEN : 0, on: false }; swiped.current = false }}
        onPointerMove={(e) => {
          const s = start.current
          if (!s) return
          const dx = e.clientX - s.x
          if (!s.on) {
            if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - s.y)) return
            s.on = true
            swiped.current = true
            e.currentTarget.setPointerCapture(e.pointerId)
          }
          move(Math.min(0, s.from + dx), false)
        }}
        onPointerUp={(e) => {
          const s = start.current
          start.current = null
          if (!s?.on) return
          const x = s.from + e.clientX - s.x
          if (-x > e.currentTarget.offsetWidth * 0.55) { settle(false); onAction() } else settle(-x > OPEN / 2)
        }}
        onPointerCancel={() => { if (start.current?.on) settle(false); start.current = null }}
        onClickCapture={(e) => {
          if (swiped.current || open) { e.preventDefault(); e.stopPropagation() }
          if (open && !swiped.current) settle(false)
          swiped.current = false
        }}
      >
        {children}
      </div>
    </div>
  )
}
