import { useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import { IconChevron, IconMinus, IconPlus } from './icons'

export { Sheet } from './Sheet'

/** One tab: its own scrolling area, with an optional bar that stays put at the bottom. */
export function Screen({ children, dock }: { children: ReactNode; dock?: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <main className="safe-top min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-lg px-4 pb-8">{children}</div>
      </main>
      {dock}
    </div>
  )
}

/** The large title at the top of a tab. */
export function ScreenTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <header className="flex min-h-14 items-center gap-2 pt-1">
      <h1 className="min-w-0 flex-1 text-2xl font-bold tracking-tight">{children}</h1>
      {right}
    </header>
  )
}

/** A titled group of rows. */
export function Group({ title, note, children, className }: { title?: ReactNode; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('pt-5', className)}>
      {title && <h2 className="pb-1.5 text-lg font-semibold">{title}</h2>}
      <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">{children}</div>
      {note && <p className="px-1 pt-2 text-xs text-muted">{note}</p>}
    </section>
  )
}

/** A row inside a Group: a name, an optional line under it, and a value or arrow on the right. */
export function Row({ title, detail, value, onClick, danger, icon }: {
  title: ReactNode
  detail?: ReactNode
  value?: ReactNode
  onClick?: () => void
  danger?: boolean
  icon?: ReactNode
}) {
  const inner = (
    <>
      {icon && <span className="shrink-0 text-accent">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className={cx('block', danger && 'text-bad')}>{title}</span>
        {detail && <span className="block text-xs text-muted">{detail}</span>}
      </span>
      {value != null && <span className="tabular shrink-0 text-muted">{value}</span>}
      {onClick && !danger && <span className="-mr-1 shrink-0 text-muted"><IconChevron small /></span>}
    </>
  )
  const cls = 'flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left'
  return onClick ? <button onClick={onClick} className={cx(cls, 'active:bg-surface-2')}>{inner}</button> : <div className={cls}>{inner}</div>
}

/** An on/off row. */
export function SwitchRow({ title, detail, on, onChange }: { title: ReactNode; detail?: ReactNode; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left">
      <span className="min-w-0 flex-1">
        <span className="block">{title}</span>
        {detail && <span className="block text-xs text-muted">{detail}</span>}
      </span>
      <span className={cx('flex h-8 w-13 shrink-0 items-center rounded-full p-0.5 transition-colors', on ? 'bg-accent' : 'bg-[color-mix(in_srgb,var(--muted)_55%,transparent)]')}>
        <span className={cx('size-7 rounded-full bg-white shadow-sm transition-transform duration-200 ease-ios', on && 'translate-x-5')} />
      </span>
    </button>
  )
}

/** A round button with just an icon. Always at least 44 px. */
export function IconButton({ label, children, tone = 'plain', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tone?: 'plain' | 'soft' | 'solid' }) {
  return (
    <button
      {...p}
      aria-label={label}
      className={cx(
        'flex size-11 shrink-0 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-40',
        tone === 'plain' && 'text-muted', tone === 'soft' && 'bg-accent-soft text-accent', tone === 'solid' && 'bg-accent text-on-accent',
        className,
      )}
    >
      {children}
    </button>
  )
}

/** A pill that opens the iPhone's own picker. */
export function PillSelect<T extends string>({ value, onChange, options, label, className }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
  className?: string
}) {
  return (
    <label className={cx('relative inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-surface pr-3 pl-4 font-medium has-focus-visible:outline-2 has-focus-visible:outline-accent', className)}>
      <span>{options.find((o) => o.value === value)?.label}</span>
      <IconChevron dir="down" small />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className="absolute inset-0 size-full opacity-0">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}

/** Big − and + around a number you can also type. */
export function Stepper({ value, onChange, step, min = 0, label, placeholder }: {
  value: number | undefined
  onChange: (v: number | undefined) => void
  step: number
  min?: number
  label: string
  /** Shown while empty; − and + start from it. */
  placeholder?: number
}) {
  const bump = (by: number) => {
    const from = value ?? placeholder ?? 0
    // The last step down is a half, not nothing.
    const next = by < 0 && from <= -by ? from / 2 : from + by
    onChange(Math.max(min, Math.round(next * 100) / 100))
  }
  const cls = 'flex size-13 shrink-0 items-center justify-center rounded-2xl bg-surface text-accent transition active:scale-95 disabled:opacity-40'
  return (
    <div className="flex items-center gap-2">
      <button type="button" aria-label="Less" className={cls} disabled={(value ?? placeholder ?? 0) <= Math.max(min, 0.13)} onClick={() => bump(-step)}><IconMinus /></button>
      <NumberInput
        value={value}
        onChange={onChange}
        aria-label={label}
        placeholder={placeholder != null ? String(placeholder) : undefined}
        className="h-13 w-24 flex-1 border-transparent bg-surface text-center text-xl font-semibold"
      />
      <button type="button" aria-label="More" className={cls} onClick={() => bump(step)}><IconPlus /></button>
    </div>
  )
}

/** Grey lines where content will appear. */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden="true" className="animate-pulse divide-y divide-line">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center justify-between py-4">
          <div className="space-y-2"><div className="h-4 w-36 rounded bg-surface-2" /><div className="h-3 w-20 rounded bg-surface-2" /></div>
          <div className="h-4 w-10 rounded bg-surface-2" />
        </div>
      ))}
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
        'inline-flex min-h-13 items-center justify-center gap-2 rounded-2xl px-5 py-2 text-lg font-semibold transition active:scale-[0.98] disabled:opacity-40',
        variant === 'primary' && 'bg-accent text-on-accent',
        variant === 'secondary' && 'bg-surface text-text',
        variant === 'ghost' && 'text-accent',
        variant === 'danger' && 'bg-surface text-bad',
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
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx('min-h-10 min-w-0 flex-1 truncate rounded-[0.6rem] px-1.5 text-sm font-medium whitespace-nowrap transition', value === o.value ? 'bg-seg shadow-sm' : 'text-muted')}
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
  return <input {...p} className={cx('min-h-12 min-w-0 rounded-xl border border-line bg-bg px-3 outline-none focus:border-accent', !hasWidth && 'w-full', hasWidth && 'shrink-0', className)} />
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
  return <p role="alert" className="rounded-2xl bg-surface p-4 text-sm text-bad">{children}</p>
}

// Used by screens that haven't been redesigned yet.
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
