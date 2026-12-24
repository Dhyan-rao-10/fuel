// What you were describing, kept on this phone until it's logged: iOS closes Home Screen apps in the
// background whenever it likes, and losing a dictated meal is worse than typing it.
const KEY = 'fuel.describeDraft'
const MAX_AGE = 12 * 3_600_000

export function loadDraft(now = Date.now()): string {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { text?: unknown; at?: unknown } | null
    return d && typeof d.text === 'string' && typeof d.at === 'number' && now - d.at < MAX_AGE ? d.text : ''
  } catch {
    return ''
  }
}

export function saveDraft(text: string, now = Date.now()) {
  try {
    if (text.trim()) localStorage.setItem(KEY, JSON.stringify({ text, at: now }))
    else localStorage.removeItem(KEY)
  } catch { /* storage unavailable: the text still works, it just isn't kept */ }
}
