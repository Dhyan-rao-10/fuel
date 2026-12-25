/** Root size in px for the iPhone's text size setting, where 17 is its default for body text. */
export function rootSize(bodyPx: number): number {
  return Math.round(Math.min(1.6, Math.max(0.85, bodyPx / 17)) * 16 * 100) / 100
}

/** Follows Settings > Display & Brightness > Text Size, which web pages otherwise ignore. */
export function followTextSize() {
  if (!CSS.supports('font', '-apple-system-body')) return
  const probe = document.createElement('span')
  probe.style.cssText = 'font: -apple-system-body; position: absolute; visibility: hidden'
  probe.setAttribute('aria-hidden', 'true')
  document.body.append(probe)
  const apply = () => {
    const px = parseFloat(getComputedStyle(probe).fontSize)
    if (px > 0) document.documentElement.style.fontSize = `${rootSize(px)}px`
  }
  apply()
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && apply())
}
