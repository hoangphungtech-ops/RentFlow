'use client'

import { useEffect, useState } from 'react'
import { api, vnd } from '../shared'
import type { Overview } from './dashboard'

type Staff = { rooms: number; month: string; metersMissing: number; assigned: Record<string, number>; handovers: number }
type Accountant = { billed: string; received: string; debt: string; deposits: string; pending: number; overdue: number }

export function SupportOverview({ role, overview, navigate }: {
  role: 'staff' | 'accountant'; overview: Overview; navigate: (tab: string, state?: string, debtOnly?: boolean) => void
}) {
  const [propertyId, setPropertyId] = useState('')
  const [summary, setSummary] = useState<{ key: string; data: Staff | Accountant }>()
  const [error, setError] = useState('')
  const path = 'workspace/' + role + (propertyId ? '?propertyId=' + encodeURIComponent(propertyId) : '')
  useEffect(() => {
    let active = true
    setError('')
    void api<Staff | Accountant>(path).then(data => { if (active) setSummary({ key: path, data }) })
      .catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [path, overview])
  const result = summary?.key === path ? summary.data : undefined
  const staff = result && 'rooms' in result ? result : null
  const financial = result && 'billed' in result ? result : null
  return <section className="card" aria-label={role === 'staff' ? 'Công việc được giao' : 'Tổng quan tài chính'}>
    <h2>{role === 'staff' ? 'Công việc được giao' : 'Tổng quan tài chính'}</h2>
    {role === 'accountant' && <label>Khu trọ <select value={propertyId} onChange={event => setPropertyId(event.target.value)}>
      <option value="">Tất cả khu trọ được giao</option>{overview.properties.map(property =>
        <option key={property.id} value={property.id}>{property.name}</option>)}
    </select></label>}
    {error ? <p role="alert">{error}</p> : !result && <p role="status">Đang tải số liệu…</p>}
    {staff && <div className="tiles">
      <article><h3>Phòng phụ trách</h3><strong>{staff.rooms}</strong><button className="ghost" onClick={() => navigate('Khu trọ & phòng')}>Mở danh sách phòng</button></article>
      <article><h3>Chưa ghi chỉ số kỳ {staff.month}</h3><strong>{staff.metersMissing}</strong><button className="ghost" onClick={() => navigate('Điện nước')}>Nhập chỉ số và ảnh</button></article>
      <article><h3>Bảo trì đang xử lý</h3><strong>{staff.assigned.IN_PROGRESS ?? 0}</strong><p>{staff.assigned.OPEN ?? 0} việc mới</p><button className="ghost" onClick={() => navigate('Bảo trì')}>Xem việc đã giao</button></article>
      <article><h3>Phòng chờ bàn giao</h3><strong>{staff.handovers}</strong><button className="ghost" onClick={() => navigate('Hợp đồng')}>Mở bàn giao</button></article>
    </div>}
    {financial && <div className="tiles">
      <article><h3>Tổng phải thu</h3><strong>{vnd(financial.billed)}</strong><button className="ghost" onClick={() => navigate('Hóa đơn & thanh toán')}>Mở hóa đơn</button></article>
      <article><h3>Tiền thực nhận</h3><strong>{vnd(financial.received)}</strong><p>{financial.pending} khoản chờ xác nhận</p><button className="ghost" onClick={() => navigate('Hóa đơn & thanh toán')}>Mở đối soát</button></article>
      <article><h3>Công nợ</h3><strong>{vnd(financial.debt)}</strong><p>{financial.overdue} hóa đơn quá hạn</p><button className="ghost" onClick={() => navigate('Hóa đơn & thanh toán', '', true)}>Xem hóa đơn còn nợ</button></article>
      <article><h3>Tiền cọc đang giữ</h3><strong>{vnd(financial.deposits)}</strong></article>
    </div>}
  </section>
}
