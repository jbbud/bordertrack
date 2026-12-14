/**
 * Track the part of the screen the user can actually see.
 *
 * On iPhone the on-screen keyboard does not shrink the page: `100vh` and
 * fixed `inset-0` overlays keep covering the whole screen, so a centered
 * popup ends up partly under the keyboard, and iOS also scrolls the page up
 * to keep the focused field in view. `window.visualViewport` reports the
 * visible rectangle; this mirrors it into CSS variables so popups can fit it:
 *
 *   --vv-height  visible height (px)
 *   --vv-top     how far the visible area is scrolled down from the top (px)
 */

export function installVisualViewportVars(): void {
  const root = document.documentElement
  const viewport = window.visualViewport

  const update = () => {
    const height = viewport ? viewport.height : window.innerHeight
    const top = viewport ? viewport.offsetTop : 0
    root.style.setProperty('--vv-height', `${Math.round(height)}px`)
    root.style.setProperty('--vv-top', `${Math.round(top)}px`)
  }

  update()
  if (viewport) {
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
  } else {
    window.addEventListener('resize', update)
  }
}
