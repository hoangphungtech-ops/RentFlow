'use client'

import { useEffect, useState } from 'react'
import { api, vnd } from '../shared'
import type { Overview } from './dashboard'
import styles from './operations-overview.module.css'

type Summary = {
  month: string; rooms: Record<string, number>; holds: number; pending: number; repairs: number
  expiring: number; handovers: number
  visits: { id: string; room: { roomCode: string; property: { name: string } } }[]
  finances: { receipts: string; deposits: string; debt: string } | null
}

export function OperationsOverview({ overview, role, open }: {
  overview: Overview; role: 'owner' | 'manager'; open: (tab: string, status?: string, debtOnly?: boolean) => void
}) {
  const [propertyId, setPropertyId] = useState('')
  const [month, setMonth] = useState('')
  const [summary, setSummary] = useState<Summary>()
  const [error, setError] = useState('')
  const [layout, setLayout] = useState<'map' | 'table'>('map')
  useEffect(() => {
    let current = true
    const query = new URLSearchParams()
    if (propertyId) query.set('propertyId', propertyId)
    if (month) query.set('month', month)
    setError('')
    setSummary(undefined)
    void api<Summary>('operations/summary?' + query.toString()).then(data => {
      if (current) setSummary(data)
    }).catch(failure => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [propertyId, month, overview])
  const properties = overview.properties.filter(property => !propertyId || property.id === propertyId)
  const count = summary ? Object.values(summary.rooms).reduce((total, value) => total + value, 0) : 0
  const occupied = summary?.rooms.OCCUPIED ?? 0
  const statusLabels: Record<string, string> = { AVAILABLE: 'Còn trống', OCCUPIED: 'Đang thuê', MAINTENANCE: 'Bảo trì' }
  return <section className={styles.workspace} aria-label="Vận hành theo khu trọ">
    <div className={styles.filters}>
      <label>Khu trọ<select value={propertyId} onChange={event => setPropertyId(event.target.value)}>
        <option value="">Tất cả khu trọ</option>{overview.properties.map(property => <option value={property.id} key={property.id}>{property.name}</option>)}
      </select></label>
      {role === 'owner' && <label>Tháng ghi nhận tiền thu<input type="month" value={month || summary?.month || ''} onChange={event => setMonth(event.target.value)} /></label>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!summary && !error && <p role="status">Đang tải số liệu vận hành…</p>}
    {summary && <>
      <div className={styles.metrics}>
        {summary.finances && <>
          <article><h2>Tiền thu đã xác nhận</h2><strong>{vnd(summary.finances.receipts)}</strong><p>Kỳ {summary.month}</p><button className="ghost" onClick={() => open('Hóa đơn & thanh toán')}>Xem hóa đơn</button></article>
          <article><h2>Công nợ hiện tại</h2><strong>{vnd(summary.finances.debt)}</strong><button className="ghost" onClick={() => open('Hóa đơn & thanh toán', '', true)}>Xem hóa đơn còn nợ</button></article>
          <article><h2>Tiền cọc đang giữ</h2><strong>{vnd(summary.finances.deposits)}</strong><button className="ghost" onClick={() => open('Tiền cọc')}>Xem tiền cọc</button></article>
        </>}
        <article><h2>Phòng đang thuê</h2><strong>{occupied}/{count} phòng</strong><p>{summary.rooms.AVAILABLE ?? 0} còn trống · {summary.holds} giữ chỗ</p><button className="ghost" onClick={() => open('Khu trọ & phòng')}>Quản lý phòng</button></article>
        <article><h2>Yêu cầu thuê chờ xử lý</h2><strong>{summary.pending}</strong><button className="ghost" onClick={() => open('Yêu cầu thuê')}>Xử lý yêu cầu</button></article>
        <article><h2>Hợp đồng và bàn giao</h2><p>{summary.expiring} hợp đồng hết hạn trong 30 ngày</p><p>{summary.handovers} phòng chờ bàn giao</p><button className="ghost" onClick={() => open('Hợp đồng')}>Mở hợp đồng</button></article>
        <article><h2>Sự cố chưa hoàn thành</h2><strong>{summary.repairs}</strong><button className="ghost" onClick={() => open('Bảo trì')}>Xem bảo trì</button></article>
      </div>
      {role === 'manager' && <section className="card"><h2>Lịch xem phòng hôm nay</h2>
        {summary.visits.length ? <ul>{summary.visits.map(visit => <li key={visit.id}>{visit.room.roomCode} · {visit.room.property.name}</li>)}</ul> : <p>Chưa có lịch xem đã duyệt hôm nay.</p>}
        <button className="ghost" onClick={() => open('Yêu cầu thuê')}>Mở yêu cầu thuê</button>
      </section>}
    </>}
    <section className="card"><div className={styles.filters}><h2>Phòng theo khu trọ</h2>
      <button className="ghost" aria-pressed={layout === 'map'} onClick={() => setLayout('map')}>Sơ đồ</button>
      <button className="ghost" aria-pressed={layout === 'table'} onClick={() => setLayout('table')}>Bảng</button>
    </div>
      {!properties.length && <p>Chưa có khu trọ trong phạm vi.</p>}
      {properties.map(property => <section key={property.id}><h3>{property.name}</h3>
        {!property.rooms.length ? <p>Chưa có phòng.</p> : layout === 'map' ? <div className={styles.rooms}>
          {property.rooms.map(room => <article key={room.id} data-status={room.status}><strong>{room.roomCode}</strong><p>{statusLabels[room.status] ?? room.status}</p><p>{vnd(room.baseRentPrice)}/tháng</p></article>)}
        </div> : <div className="table-wrap"><table className="invoice-table"><thead><tr><th>Mã phòng</th><th>Trạng thái</th><th>Giá thuê</th><th>Sức chứa</th></tr></thead>
          <tbody>{property.rooms.map(room => <tr key={room.id}><th>{room.roomCode}</th><td>{statusLabels[room.status] ?? room.status}</td><td>{vnd(room.baseRentPrice)}</td><td>{room.maxOccupants}</td></tr>)}</tbody></table></div>}
      </section>)}
    </section>
  </section>
}
