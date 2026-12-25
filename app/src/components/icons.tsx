// Minimal stroke icons (24x24), inherit currentColor.
// In rem, so they grow with the text.
const base = { width: '1.5rem', height: '1.5rem', 'aria-hidden': true, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export const IconToday = () => (
  <svg {...base}><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></svg>
)
export const IconChart = () => (
  <svg {...base}><path d="M4 19h16" /><path d="M6 15l4-4 3 3 5-6" /></svg>
)
export const IconBook = () => (
  <svg {...base}><path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h10" /></svg>
)
export const IconGear = () => (
  <svg {...base}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
)
export const IconPlus = () => (
  <svg {...base}><path d="M12 5v14M5 12h14" /></svg>
)
export const IconSearch = () => (
  <svg {...base}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg>
)
export const IconBarcode = () => (
  <svg {...base}><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2" /><path d="M8 8v8M11 8v8M14 8v8M17 8v8" /></svg>
)
export const IconCamera = () => (
  <svg {...base}><path d="M4 8h3l2-2.5h6L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
)
export const IconText = () => (
  <svg {...base}><path d="M4 6h16M4 11h16M4 16h10" /></svg>
)
export const IconBolt = () => (
  <svg {...base}><path d="M13 3L5 14h6l-1 7 8-11h-6z" /></svg>
)
export const IconSpark = () => (
  <svg {...base}><path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8zM19 16v4M17 18h4" /></svg>
)
export const IconStar = ({ filled }: { filled?: boolean }) => (
  <svg {...base} fill={filled ? 'currentColor' : 'none'}><path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z" /></svg>
)
const CHEVRON = { left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M6 9l6 6 6-6' }
export const IconChevron = ({ dir = 'right', small }: { dir?: keyof typeof CHEVRON; small?: boolean }) => (
  <svg {...base} {...(small && { width: '1.125rem', height: '1.125rem' })}><path d={CHEVRON[dir]} /></svg>
)
export const IconMinus = () => (
  <svg {...base}><path d="M5 12h14" /></svg>
)
export const IconCheck = () => (
  <svg {...base}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
)
export const IconClose = () => (
  <svg {...base} width="1.125rem" height="1.125rem" strokeWidth={2.4}><path d="M6 6l12 12M18 6L6 18" /></svg>
)
export const IconSend = () => (
  <svg {...base} strokeWidth={2.2}><path d="M12 19V5M6 11l6-6 6 6" /></svg>
)
export const IconMore = () => (
  <svg {...base} strokeWidth={2.6}><path d="M6 12h.01M12 12h.01M18 12h.01" /></svg>
)
export const IconScale = () => (
  <svg {...base} width="1.25rem" height="1.25rem"><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M8 9a6 6 0 0 1 8 0l-2 2.5h-4z" /></svg>
)
export const IconPhotos = () => (
  <svg {...base}><rect x="4" y="5" width="16" height="14" rx="2.5" /><path d="M4 16l4.5-4.5 4 4 2.5-2.5 5 4.5" /><circle cx="15.5" cy="9.5" r="1.2" /></svg>
)
export const IconCopy = () => (
  <svg {...base}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
)
export const IconTrash = () => (
  <svg {...base}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
)
