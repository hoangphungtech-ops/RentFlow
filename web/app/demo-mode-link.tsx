'use client'

import { useEffect, useState } from 'react'

export function DemoModeLink() {
  const [destination, setDestination] = useState<{ href: string; frame: boolean }>()
  useEffect(() => {
    const frame = window.self !== window.top
    const path = window.location.pathname
    setDestination({ href: frame ? path : '/mobile-demo?view=' + encodeURIComponent(path), frame })
  }, [])
  return destination && <a className="button ghost demo-mode-link" href={destination.href} target={destination.frame ? '_top' : undefined}>
    {destination.frame ? 'Desktop' : 'Mobile Demo'}
  </a>
}
