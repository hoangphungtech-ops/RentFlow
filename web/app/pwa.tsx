'use client'

import { useEffect } from 'react'

export function RegisterPwa() {
  useEffect(() => {
    if (window.isSecureContext && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(error => console.warn('RentFlow PWA:', error))
    }
  }, [])
  return null
}
