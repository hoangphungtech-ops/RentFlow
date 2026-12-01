'use client'

import { useEffect } from 'react'

export function MobileViewport() {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    let restingHeight = viewport.height
    const sync = () => {
      const editing = document.activeElement?.matches('textarea, input:not([type=file],[type=checkbox],[type=radio],[type=button])')
      if (!editing) restingHeight = viewport.height
      const keyboard = Boolean(editing && restingHeight - viewport.height > 120)
      document.documentElement.toggleAttribute('data-keyboard-open', keyboard)
      if (keyboard) document.documentElement.style.setProperty('--keyboard-viewport', Math.floor(viewport.height) + 'px')
      else document.documentElement.style.removeProperty('--keyboard-viewport')
    }
    viewport.addEventListener('resize', sync)
    document.addEventListener('focusin', sync)
    document.addEventListener('focusout', sync)
    return () => {
      viewport.removeEventListener('resize', sync)
      document.removeEventListener('focusin', sync)
      document.removeEventListener('focusout', sync)
    }
  }, [])
  return null
}
