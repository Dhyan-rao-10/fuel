/**
 * Keeps --view-top and --view-height on the part of the screen above the keyboard. iPhones slide the
 * keyboard over the page without resizing it, so anything at the bottom would otherwise be hidden.
 */
export function trackViewport() {
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement
  const update = () => {
    const keyboard = window.innerHeight - vv.height > 120 && vv.scale < 1.05
    if (keyboard) {
      root.style.setProperty('--view-top', `${vv.offsetTop}px`)
      root.style.setProperty('--view-height', `${vv.height}px`)
      root.dataset.keyboard = ''
    } else {
      root.style.removeProperty('--view-top')
      root.style.removeProperty('--view-height')
      delete root.dataset.keyboard
    }
  }
  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
  update()
}
