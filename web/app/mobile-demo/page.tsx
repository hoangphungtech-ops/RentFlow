'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

const portals = /^\/(?:user|owner|manager|admin|staff|accountant)\/dashboard$/
const view = (path: string | null) => path && portals.test(path) ? path : '/login'
const devices = {
  iphone: { label: 'iPhone', width: 390, height: 844 },
  android: { label: 'Android', width: 412, height: 915 },
  desktop: { label: 'Desktop', width: 1366, height: 900 },
} as const

export default function MobileDemo() {
  const frame = useRef<HTMLIFrameElement>(null)
  const demo = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [initial, setInitial] = useState<string>()
  const [desktop, setDesktop] = useState('/login')
  const [device, setDevice] = useState<keyof typeof devices>('iphone')
  const [zoom, setZoom] = useState<number | null>(null)
  const [availableHeight, setAvailableHeight] = useState(0)
  const [availableWidth, setAvailableWidth] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { width, height, label } = devices[device]
  const widthLimit = availableWidth ? Math.max(.15, (availableWidth - 24) / width) : 1.5
  const fit = availableHeight ? Math.max(.35, Math.min(1, (availableHeight - 52) / height)) : 1
  const scale = Math.min(zoom ?? fit, widthLimit)
  const path = () => view(frame.current?.contentWindow?.location.pathname ?? desktop)

  useEffect(() => {
    setInitial(view(new URLSearchParams(window.location.search).get('view')))
    const surface = stage.current
    if (!surface) return
    const measure = () => {
      setAvailableWidth(surface.clientWidth)
      setAvailableHeight(window.innerHeight - surface.getBoundingClientRect().top)
    }
    const resize = new ResizeObserver(measure)
    resize.observe(surface)
    const toolbar = demo.current?.querySelector('.demo-toolbar')
    if (toolbar) resize.observe(toolbar)
    window.addEventListener('resize', measure)
    measure()
    const syncFullscreen = () => setFullscreen(document.fullscreenElement === demo.current)
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', measure)
      document.removeEventListener('fullscreenchange', syncFullscreen)
    }
  }, [])

  async function switchRole() {
    if (!frame.current) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/logout', {
        method: 'POST', cache: 'no-store', headers: { 'X-RentFlow-Web': '1', 'Content-Type': 'application/json' }, body: '{}',
      })
      if (!response.ok && response.status !== 401) throw new Error('Không thể đổi vai trò. Vui lòng thử lại.')
      frame.current.contentWindow?.location.replace('/login')
      setDesktop('/login')
    } catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }

  async function toggleFullscreen() {
    setError('')
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await demo.current?.requestFullscreen()
    } catch {
      setError('Trình duyệt chưa cho phép toàn màn hình.')
    }
  }

  return <main className="mobile-demo" ref={demo}>
    <header className="demo-toolbar">
      <div className="demo-toolbar-heading">
        <Link href="/" className="brand"><img src="/icons/rentflow-mark.png" width={32} height={32} alt="" /> RentFlow</Link>
        <h1>Mobile Demo</h1>
      </div>
      <div className="demo-controls">
        <div className="demo-segment" aria-label="Kích thước trình chiếu" role="group">
          {(Object.keys(devices) as (keyof typeof devices)[]).map(key => <button key={key} type="button" aria-pressed={device === key}
            onClick={() => { setDevice(key); setZoom(null) }}>{devices[key].label}</button>)}
        </div>
        <div className="demo-zoom" role="group" aria-label="Thu phóng trình chiếu">
          <button type="button" className="ghost" aria-label="Thu nhỏ" disabled={scale <= .35} onClick={() => setZoom(Math.max(.35, scale - .1))}>−</button>
          <output aria-label="Mức thu phóng">{Math.round(scale * 100)}%</output>
          <button type="button" className="ghost" aria-label="Phóng to" disabled={scale >= Math.min(1.5, widthLimit) - .001}
            onClick={() => setZoom(Math.min(1.5, scale + .1))}>+</button>
        </div>
        <button type="button" className="ghost" onClick={() => void toggleFullscreen()}>{fullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => void switchRole()}>Đổi vai trò</button>
        <a href={desktop} className="button ghost" onClick={event => { event.preventDefault(); window.location.assign(path()) }}>Mở trên Desktop</a>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </header>
    <div className="demo-stage" ref={stage}>
      <p className="demo-dimensions">{label} · {width} × {height} px</p>
      <div className="mobile-demo-device" data-device={device} style={{ width: width * scale, height: height * scale }}>
        {initial && <iframe ref={frame} src={initial} title="RentFlow trên điện thoại" width={width} height={height}
          style={{ width, height, transform: 'scale(' + scale + ')' }} allow="clipboard-read; clipboard-write; fullscreen" onLoad={() => setDesktop(path())} />}
      </div>
    </div>
  </main>
}
