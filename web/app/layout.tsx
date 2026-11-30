import type { Metadata, Viewport } from 'next'
import { MobileViewport } from './mobile-viewport'
import { RegisterPwa } from './pwa'
import type { ReactNode } from 'react'
import './style.css'

export const metadata: Metadata = {
  title: 'RentFlow | Nền tảng thuê và quản lý nhà trọ',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icons/rentflow-192.png', apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'RentFlow', statusBarStyle: 'default' },
}

export const viewport: Viewport = { themeColor: '#14372f', viewportFit: 'cover', interactiveWidget: 'resizes-content' }

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="vi"><body>{children}<RegisterPwa /><MobileViewport /></body></html>
}
