import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { cx } from '../lib/cx'

/** Full-screen sheet that slides over the app (iOS-style modal). */
export function Sheet({ title, onClose, children, right, footer }: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  right?: ReactNode
  footer?: ReactNode
}) {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-40 flex flex-col bg-bg">
      <header className="safe-top border-b border-line">
        <div className="flex h-12 items-center gap-2 px-2">
          <button onClick={onClose} className="h-10 min-w-16 rounded-lg px-2 text-left text-accent">Close</button>
          <h2 className="flex-1 truncate text-center text-[17px] font-semibold">{title}</h2>
          <div className="flex min-w-16 justify-end">{right}</div>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto">{children}</div>
      {footer && <div className="safe-bottom border-t border-line bg-bg px-4 pt-3 pb-3">{footer}</div>}
    </div>
  )
}

/**
 * Ignores a second tap while the first one's save is still running, or within half a second of it,
 * so a double tap can't log or save something twice.
 */
export function Button({ variant = 'primary', className, onClick, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' }) {
  const lock = useRef(0)
  return (
    <button
      {...p}
      onClick={onClick && ((e) => {
        const now = Date.now()
        if (lock.current > now) return
        lock.current = now + 500
        const r = (onClick as (ev: typeof e) => unknown)(e)
        if (r instanceof Promise) {
          lock.current = Infinity
          void r.finally(() => { lock.current = Date.now() + 300 })
        }
      })}
      className={cx(
        'inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 font-medium transition active:scale-[0.98] disabled:opacity-40',
        variant === 'primary' && 'bg-accent text-white',
        variant === 'secondary' && 'bg-surface-2 text-text',
        variant === 'ghost' && 'text-accent',
        variant === 'danger' && 'bg-surface-2 text-bad',
        className,
      )}
    />
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-2xl bg-surface p-4', className)}>{children}</div>
}

export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode }[]
  className?: string
}) {
  return (
    <div className={cx('flex rounded-xl bg-surface-2 p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx('h-9 min-w-0 flex-1 truncate whitespace-nowrap rounded-lg px-1.5 text-sm font-medium transition', value === o.value ? 'bg-seg shadow-sm' : 'text-muted')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}

export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  // Full width unless the caller gives a width (Tailwind can't tell which of two w-* classes wins).
  const hasWidth = /(^|\s)w-/.test(className ?? '')
  return <input {...p} className={cx('h-11 min-w-0 rounded-xl border border-line bg-bg px-3 outline-none focus:border-accent', !hasWidth && 'w-full', hasWidth && 'shrink-0', className)} />
}

/** Number input that keeps an editable string but reports numbers. */
/**
 * Keeps the text you type ("60.", "0.0") and reports the number underneath; only replaces the text
 * when the value is changed from outside (e.g. a portion switch recalculates the grams).
 */
export function NumberInput({ value, onChange, className, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: number | undefined
  onChange: (v: number | undefined) => void
}) {
  const [text, setText] = useState(value == null ? '' : String(value))
  const parse = (t: string) => {
    const s = t.replace(',', '.').trim()
    if (s === '' || s === '.') return undefined
    const n = Number(s)
    return Number.isFinite(n) ? n : undefined
  }
  // When the value changes from outside, show it (adjusting state during render, not in an effect).
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    // An emptied field the parent stores as 0 stays empty until you type.
    if (!(text.trim() === '' && value === 0) && parse(text) !== value) setText(value == null ? '' : String(value))
  }
  return (
    <Input
      {...p}
      inputMode="decimal"
      className={cx('tabular', className)}
      value={text}
      onChange={(e) => {
        const t = e.target.value
        if (!/^\d*[.,]?\d*$/.test(t)) return
        setText(t)
        onChange(parse(t))
      }}
    />
  )
}

export function MacroBar({ label, value, target, color, unit = 'g' }: { label: string; value: number; target?: number; color: string; unit?: string }) {
  const pct = target ? Math.min(100, (value / target) * 100) : 0
  return (
    <div className="min-w-0 flex-1">
      {/* Label above the numbers: side by side, "Protein 53 / 120g" didn't fit a third of a phone screen. */}
      <div className="text-xs text-muted">{label}</div>
      <div className="tabular truncate text-sm">
        <b className="font-semibold" style={target == null ? { color } : undefined}>{Math.round(value)}</b>
        {target ? <span className="text-muted"> / {Math.round(target)}{unit}</span> : unit}
      </div>
      {target != null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
        </div>
      )}
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cx('inline-block size-5 animate-spin rounded-full border-2 border-current border-t-transparent', className)} />
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-6 py-10 text-center text-sm text-muted">{children}</p>
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-surface p-3 text-sm text-bad">{children}</p>
}

export function SourceTag({ source }: { source: string }) {
  const map: Record<string, string> = {
    indb: 'Indian DB', usda: 'USDA', off: 'Barcode', custom: 'Mine', label: 'Label', recipe: 'Recipe', ai: 'AI estimate', quick: 'Quick add', web: 'Restaurant', home: 'Home recipe',
  }
  return <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] text-muted">{map[source] ?? source}</span>
}

/**
 * One-tap amount fixes (−25 g, +25 g, ½×, 2×), because portion size is where most logging error
 * comes from and typing exact numbers on a phone is slow. `step` is 25 for grams, ½ for servings.
 */
/** `grams`: the amount is a measure (g, or `unit` such as ml), so steps are ±25 instead of ±½ portion. */
export function QuickAdjust({ value, onChange, grams, unit = 'g' }: { value: number | undefined; onChange: (v: number) => void; grams: boolean; unit?: string }) {
  const step = grams ? 25 : 0.5
  const round = (v: number) => Math.max(0, grams ? Math.round(v) : Math.round(v * 4) / 4)
  const v = value ?? 0
  const chips: [string, number][] = [
    [grams ? `−25 ${unit}` : '−½', v - step],
    [grams ? `+25 ${unit}` : '+½', v + step],
    ['½×', v / 2],
    ['2×', v * 2],
  ]
  return (
    <div className="flex gap-1.5">
      {chips.map(([label, next]) => (
        <button
          key={label}
          type="button"
          disabled={round(next) <= 0}
          onClick={() => onChange(round(next))}
          className="tabular h-8 flex-1 rounded-lg bg-surface-2 text-sm font-medium active:opacity-70 disabled:opacity-40"
        >
          {label}
        </button>
      ))}
    </div>
  )
}
