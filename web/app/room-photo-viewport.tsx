'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'

const minimum = 1
const maximum = 4
const step = .25
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
type Point = { x: number; y: number }
type View = Point & { scale: number }
const center: Point = { x: 0, y: 0 }
const initial: View = { ...center, scale: minimum }

function pair(points: Map<number, Point>) {
  const [first, second] = points.values()
  return {
    midpoint: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    distance: Math.hypot(first.x - second.x, first.y - second.y),
  }
}

export function RoomPhotoViewport({ source, alt, position, total, fullscreen, onFullscreen, onNavigate, onRetry }: {
  source: string | null | undefined
  alt: string
  position: number
  total: number
  fullscreen: boolean
  onFullscreen: () => void
  onNavigate: (step: number) => void
  onRetry: () => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const photo = useRef<HTMLImageElement>(null)
  const current = useRef(initial)
  const [view, setView] = useState(initial)
  const [dragging, setDragging] = useState(false)
  const points = useRef(new Map<number, Point>())
  const swipe = useRef<Point | null>(null)
  const wheelDelta = useRef(0)

  const apply = useCallback((next: View) => {
    const box = frame.current
    const image = photo.current
    if (!box || !image?.naturalWidth) return
    const fit = Math.min(box.clientWidth / image.naturalWidth, box.clientHeight / image.naturalHeight)
    const edgeX = Math.max(0, (image.naturalWidth * fit * next.scale - box.clientWidth) / 2)
    const edgeY = Math.max(0, (image.naturalHeight * fit * next.scale - box.clientHeight) / 2)
    const bounded = { scale: next.scale, x: clamp(next.x, -edgeX, edgeX), y: clamp(next.y, -edgeY, edgeY) }
    current.current = bounded
    setView(bounded)
  }, [])

  const zoom = useCallback((scale: number, from = center, to = from) => {
    const before = current.current
    const next = clamp(scale, minimum, maximum)
    const ratio = next / before.scale
    apply({
      scale: next,
      x: to.x - (from.x - before.x) * ratio,
      y: to.y - (from.y - before.y) * ratio,
    })
  }, [apply])

  const nudge = useCallback((direction: number, pivot = center) => {
    zoom(current.current.scale + direction * step, pivot)
  }, [zoom])

  useEffect(() => {
    const box = frame.current
    if (!box) return
    const observer = new ResizeObserver(() => apply(current.current))
    observer.observe(box)
    function onWheel(event: WheelEvent) {
      if (!photo.current?.naturalWidth || event.deltaY === 0) return
      event.preventDefault()
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1
      if (Math.sign(wheelDelta.current) !== Math.sign(event.deltaY)) wheelDelta.current = 0
      wheelDelta.current += event.deltaY * unit
      if (Math.abs(wheelDelta.current) < 32) return
      const rect = box!.getBoundingClientRect()
      nudge(wheelDelta.current < 0 ? 1 : -1, {
        x: event.clientX - rect.left - rect.width / 2,
        y: event.clientY - rect.top - rect.height / 2,
      })
      wheelDelta.current = 0
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      observer.disconnect()
      box.removeEventListener('wheel', onWheel)
    }
  }, [apply, nudge])

  function relative(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 }
  }

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!photo.current?.naturalWidth || event.button !== 0 || (event.pointerType !== 'touch' && current.current.scale === minimum)) return
    if (points.current.size >= 2) return
    const point = relative(event)
    points.current.set(event.pointerId, point)
    event.currentTarget.setPointerCapture(event.pointerId)
    swipe.current = points.current.size === 1 && event.pointerType === 'touch' && current.current.scale === minimum ? point : null
    setDragging(current.current.scale > minimum)
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const previous = points.current.get(event.pointerId)
    if (!previous) return
    const point = relative(event)
    const before = current.current
    if (points.current.size === 2) {
      const start = pair(points.current)
      points.current.set(event.pointerId, point)
      const end = pair(points.current)
      if (start.distance > 0 && end.distance > 0) zoom(before.scale * end.distance / start.distance, start.midpoint, end.midpoint)
    } else {
      points.current.set(event.pointerId, point)
      if (before.scale > minimum) apply({ scale: before.scale, x: before.x + point.x - previous.x, y: before.y + point.y - previous.y })
    }
  }

  function endPointer(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    if (!points.current.delete(event.pointerId)) return
    const start = swipe.current
    swipe.current = null
    if (!points.current.size) setDragging(false)
    if (!cancelled && start && current.current.scale === minimum) {
      const end = relative(event)
      const dx = end.x - start.x
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(end.y - start.y) * 1.3) onNavigate(dx < 0 ? 1 : -1)
    }
  }

  return <>
    <div className="room-photo-stage">
      <div ref={frame} className="room-photo-window" data-pannable={view.scale > minimum} data-dragging={dragging}
        onPointerDown={pointerDown} onPointerMove={pointerMove}
        onPointerUp={event => endPointer(event)} onPointerCancel={event => endPointer(event, true)}
        onLostPointerCapture={event => endPointer(event, true)}
        onDoubleClick={event => {
          if (!photo.current?.naturalWidth) return
          if (current.current.scale > minimum) apply(initial)
          else {
            const rect = event.currentTarget.getBoundingClientRect()
            zoom(2, { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 })
          }
        }}>
        {source ? <img ref={photo} src={source} alt={alt} draggable={false}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} /> :
          source === null ? <div role="alert">Không tải được ảnh này. <button type="button" onClick={onRetry}>Thử lại</button></div> :
            <p role="status">Đang tải ảnh…</p>}
      </div>
      {total > 1 && <>
        <button type="button" className="room-photo-arrow previous" aria-label="Ảnh trước" onClick={() => onNavigate(-1)}>‹</button>
        <button type="button" className="room-photo-arrow next" aria-label="Ảnh tiếp" onClick={() => onNavigate(1)}>›</button>
      </>}
    </div>
    <div className="room-photo-controls">
      <output aria-label="Vị trí ảnh" aria-live="polite">{position} / {total}</output>
      <button type="button" className="ghost" aria-label="Thu nhỏ" disabled={!source || view.scale <= minimum} onClick={() => nudge(-1)}>−</button>
      <output aria-label="Tỷ lệ zoom" aria-live="polite">{Math.round(view.scale * 100)}%</output>
      <button type="button" className="ghost" aria-label="Phóng to" disabled={!source || view.scale >= maximum} onClick={() => nudge(1)}>+</button>
      <button type="button" className="ghost" aria-label="Đặt lại ảnh" disabled={!source || view.scale === minimum} onClick={() => apply(initial)}>Reset</button>
      <button type="button" className="ghost" onClick={onFullscreen}>{fullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}</button>
    </div>
  </>
}
