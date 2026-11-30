'use client'

import Link from 'next/link'
import { useId, useState } from 'react'

type Props = {
  label: string
  sections: string[]
  active: string
  onSelect: (section: string) => void
  quick?: [string, string][]
  quickLabel?: string
}

const icons: Record<string, string> = {
  'Tổng quan': 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  'Tìm phòng': 'm3 11 9-8 9 8M5 10v11h14V10M10 21v-6h4v6',
  'Khu trọ & phòng': 'M4 21V7h7v14m0 0V3h9v18M2 21h20M14 7h3m-3 4h3m-3 4h3M6.5 11h1m-1 4h1',
  'Hóa đơn & thanh toán': 'M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6m-6 4h6m-6 4h3',
  'Hợp đồng': 'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6',
  'Bảo trì': 'M14 6a5 5 0 0 0-6 6l-5 5 4 4 5-5a5 5 0 0 0 6-6l-3 2-3-3z',
  'Tài khoản': 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  'Thông báo': 'M6 10a6 6 0 0 1 12 0v4l2 3H4l2-3zM10 20h4',
  'Điện nước': 'm13 2-8 12h6l-1 8 9-12h-6z',
  'Menu': 'M4 6h16M4 12h16M4 18h16',
  'Đóng': 'm6 6 12 12M18 6 6 18',
}
function QuickIcon({ section }: { section: string }) {
  return <svg className="workspace-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icons[section] ?? 'M5 4h14v16H5zM8 9h8m-8 4h8m-8 4h4'} />
  </svg>
}

export function PortalSidebar({ label, sections, active, onSelect, quick, quickLabel }: Props) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const primary = (quick ?? sections.slice(0, 4).map(section => [section, section] as [string, string]))
    .filter(([section]) => sections.includes(section))

  function select(section: string) {
    onSelect(section)
    setOpen(false)
  }

  return <aside className="workspace-sidebar" onKeyDown={event => {
    if (event.key === 'Escape') setOpen(false)
  }}>
    <Link href="/" className="workspace-brand">
      <img src="/icons/rentflow-mark.png" className="workspace-mark" alt="" width={40} height={40} />
      <span>RentFlow<small>{label}</small></span>
    </Link>
    <nav id={menuId} aria-label="Quản lý" data-mobile-open={open}>
      {sections.map(section => <button
        type="button"
        key={section}
        aria-current={active === section ? 'page' : undefined}
        onClick={() => select(section)}
      >{section}</button>)}
    </nav>
    {primary.length > 0 && <nav className="workspace-mobile-nav" aria-label={quickLabel ?? 'Điều hướng nhanh'}>
      {primary.map(([section, title]) => <button type="button" key={section}
        aria-current={active === section ? 'page' : undefined} onClick={() => select(section)}><QuickIcon section={section} /><span>{title}</span></button>)}
      <button type="button" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(value => !value)}>
        <QuickIcon section={open ? 'Đóng' : 'Menu'} /><span>{open ? 'Đóng' : 'Menu'}</span>
      </button>
    </nav>}
  </aside>
}
