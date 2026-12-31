import { useEffect } from 'react'

const LOCKED_VIEWPORT = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no'

/**
 * While the life counter is on screen, block zooming, scrolling, text selection and
 * long-press menus so stray table touches cannot disturb the view. CSS `touch-action`
 * covers most browsers; the listeners cover iOS Safari, which ignores `user-scalable=no`.
 */
export function useGameInputLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return

    const root = document.documentElement
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
    const previousViewport = viewport?.content
    root.classList.add('input-locked')
    if (viewport) viewport.content = LOCKED_VIEWPORT

    // Close the on-screen keyboard and undo any scroll it (or a rotation) left behind.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    const resetScroll = () => {
      if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0)
    }
    resetScroll()

    const prevent = (event: Event) => event.preventDefault()
    const preventZoomWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) event.preventDefault()
    }
    const preventZoomKeys = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && ['+', '=', '-', '0'].includes(event.key)) {
        event.preventDefault()
      }
    }
    const options = { passive: false } as const
    const listeners: [string, EventListener][] = [
      ['gesturestart', prevent],
      ['gesturechange', prevent],
      ['gestureend', prevent],
      ['dblclick', prevent],
      ['contextmenu', prevent],
      ['selectstart', prevent],
      ['dragstart', prevent],
      ['touchmove', prevent],
      ['wheel', preventZoomWheel as EventListener],
      ['keydown', preventZoomKeys as EventListener],
    ]
    for (const [type, listener] of listeners) document.addEventListener(type, listener, options)
    window.addEventListener('resize', resetScroll)
    window.visualViewport?.addEventListener('resize', resetScroll)

    return () => {
      for (const [type, listener] of listeners) document.removeEventListener(type, listener)
      window.removeEventListener('resize', resetScroll)
      window.visualViewport?.removeEventListener('resize', resetScroll)
      root.classList.remove('input-locked')
      if (viewport && previousViewport !== undefined) viewport.content = previousViewport
    }
  }, [locked])
}
