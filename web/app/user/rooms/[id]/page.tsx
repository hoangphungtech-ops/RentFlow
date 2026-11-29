'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { PortalGate } from '../../../portal-gate'
import { ListingPhoto } from '../../../portal-sections'
import { Action, api, field, vnd } from '../../../shared'

type Rate = { serviceType: string; serviceName: string; unit: string; unitPrice: string }
type Room = {
  id: string; roomCode: string; listingTitle: string | null; baseRentPrice: string
  floorArea: string | null; maxOccupants: number; status: string; amenities: string | null
  property: { name: string; address: string }
  images: { id: string; alt: string; isPrimary: boolean }[]
  rates: Rate[]
}

function RoomDetail({ id }: { id: string }) {
  const [room, setRoom] = useState<Room>()
  const [error, setError] = useState('')
  const [electricity, setElectricity] = useState('')
  const [water, setWater] = useState('')
  const [request, setRequest] = useState<'VIEW' | 'RENT'>()
  const [sent, setSent] = useState(false)
  useEffect(() => {
    let active = true
    void api<Room>('v10/listings/' + id).then(result => { if (active) setRoom(result) })
      .catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [id])
  if (!room) return <main className="shell"><Link href="/user/dashboard">Về danh sách phòng</Link>
    <p role={error ? 'alert' : 'status'}>{error || 'Đang tải phòng…'}</p></main>
  const electricRate = room.rates.find(rate => rate.serviceType === 'ELECTRICITY')
  const waterRate = room.rates.find(rate => rate.serviceType === 'WATER')
  const monthly = room.rates.filter(rate => rate.serviceType === 'SERVICE' && /^(tháng|month)$/i.test(rate.unit.trim()))
  const electricCost = electricRate && electricity !== '' ? Math.round(Number(electricRate.unitPrice) * Number(electricity)) : 0
  const waterCost = waterRate && water !== '' ? Math.round(Number(waterRate.unitPrice) * Number(water)) : 0
  const total = Number(room.baseRentPrice) + electricCost + waterCost +
    monthly.reduce((sum, rate) => sum + Math.round(Number(rate.unitPrice)), 0)
  return <main className="shell renter-detail">
    <Link href="/user/dashboard">← Tìm phòng</Link>
    <header><h1>{room.listingTitle ?? room.roomCode + ' · ' + room.property.name}</h1><p>{room.property.address}</p></header>
    <div className="renter-detail-grid">
      <div>
        {room.images.length ? <div className="rental-photo-list">{room.images.map(photo =>
          <ListingPhoto key={photo.id} roomId={room.id} photo={photo} />)}</div> : <p>Chưa có ảnh phòng.</p>}
        <section className="card">
          <h2>Thông tin phòng</h2>
          <p>{room.floorArea ? room.floorArea + ' m² · ' : ''}Tối đa {room.maxOccupants} người</p>
          <p>{room.amenities || 'Chưa công bố tiện ích.'}</p>
          <p>{room.status === 'AVAILABLE' ? 'Còn trống' : room.status === 'OCCUPIED' ? 'Đang thuê' : 'Tạm ngừng nhận yêu cầu'}</p>
          {room.status === 'AVAILABLE' && !sent && <div className="renter-detail-actions">
            <button onClick={() => setRequest('VIEW')}>Đặt lịch xem phòng</button>
            <button className="ghost" onClick={() => setRequest('RENT')}>Gửi yêu cầu thuê</button>
          </div>}
          {sent && <p role="status">Đã gửi yêu cầu. Theo dõi trong Đặt phòng của tôi.</p>}
          {request && !sent && <Action key={request} title={request === 'VIEW' ? 'Đặt lịch xem phòng' : 'Gửi yêu cầu thuê'}
            fields={[field('visitDate', request === 'VIEW' ? 'Ngày xem phòng' : 'Ngày dự kiến nhận phòng', 'date', true), field('note', 'Lời nhắn')]}
            button="Gửi yêu cầu" submit={async values => {
              await api('v10/listings/' + id + '/bookings', '', { ...values, kind: request })
              setSent(true)
            }} />}
        </section>
      </div>
      <section className="card">
        <h2>Ước tính chi phí mỗi tháng</h2>
        <p>Tiền phòng <strong>{vnd(room.baseRentPrice)}</strong></p>
        {electricRate ? <label>Điện ({vnd(electricRate.unitPrice)}/{electricRate.unit})
          <input type="number" min="0" max="100000" value={electricity} onChange={event => setElectricity(event.target.value)} />
        </label> : <p>Chưa công bố giá điện.</p>}
        {waterRate ? <label>Nước ({vnd(waterRate.unitPrice)}/{waterRate.unit})
          <input type="number" min="0" max="100000" value={water} onChange={event => setWater(event.target.value)} />
        </label> : <p>Chưa công bố giá nước.</p>}
        {room.rates.filter(rate => rate.serviceType === 'SERVICE').map(rate =>
          <p key={rate.serviceName}>{rate.serviceName} · {vnd(rate.unitPrice)}/{rate.unit}</p>)}
        <p aria-live="polite"><strong>{vnd(total)}/tháng</strong> từ các khoản đã biết và mức sử dụng đã nhập.</p>
        <h3>Chi phí ban đầu</h3><p>Tiền cọc và các khoản phí ban đầu chưa được công bố.</p>
      </section>
    </div>
  </main>
}

export default function Page() {
  const { id } = useParams<{ id: string }>()
  return <PortalGate role="user"><RoomDetail key={id} id={id} /></PortalGate>
}
