'use client'

import { useEffect, useRef, useState } from 'react'
import { Action, api, field, vnd } from './shared'
import { RoomPhotoViewport } from './room-photo-viewport'
import type { Overview } from './quan-ly/dashboard'

type Booking = {
  contactPhone?: string | null
  id: string; status: string; kind: string; note: string; createdAt: string; visitDate: string | null
  reviewResponse: string | null; rejectionReason: string | null; user?: { fullName: string }
  room: { roomCode: string; catalogueKey: string | null; listingTitle: string | null; baseRentPrice: string
    property: { name: string; address: string }; images: { id: string; alt: string }[] }
}
type Room = {ownerContactPhone?:string|null;catalogueKey?:string|null;canRequest?:boolean;awaitingAssignment?:boolean;description?:string|null;roomAddress?:string|null;videos?:{id:string;title:string}[];listingFees?:{deposit?:number|null;electricity:number|null;water:number|null;service:number|null}|null;id:string;roomCode:string;baseRentPrice:string;maxOccupants:number;status:string;listingTitle?:string|null;floorArea:number|null;listingStatus?:string;amenities:string|null;property:{name:string;address:string;regionCode?:string|null};images:{id:string;alt:string;isPrimary:boolean}[]}
type Maintenance = { id: string; title: string; description: string; status: string; resultNote?: string | null;
  lease: { room: { roomCode: string; propertyId: string; property: { name: string } } } }
type AppData = { rooms:Room[]; bookings:Booking[]; maintenance:Maintenance[]; application:{status:string}|null }
type ManagerData = {rooms:Room[];bookings:(Booking & {user:{fullName:string}})[];maintenance:(Maintenance & { assigneeId: string | null })[];staff:{propertyId:string;user:{id:string;fullName:string}}[];payments:{amount:string;confirmedAt:string}[]}

export function PortalSection({tab,role,overview,refresh,navigate}:{tab:string;role:'user'|'manager';overview:Overview;refresh:()=>Promise<void>;navigate:(section:string)=>void}) {
  const [data,setData]=useState<AppData|ManagerData>()
  const [message,setMessage]=useState('')
  const [thread, setThread] = useState('')
  const [busy,setBusy]=useState(false)
  async function load() {
    setBusy(true)
    setMessage('')
    try {
      setData(await api<AppData|ManagerData>(role === 'user' ? 'v10/user' : 'v10/manager' + (overview.regionFilter ? '?region=' + overview.regionFilter : '')))
    } catch (error) {
      setMessage((error as Error).message)
    } finally { setBusy(false) }
  }
  useEffect(() => {
    if (['Yêu cầu của tôi', 'Phản hồi', 'Trao đổi', 'Yêu cầu thuê', 'Bảo trì', 'Đăng phòng', ...(role === 'user' ? ['Cài đặt'] : [])].includes(tab)) void load()
  }, [tab, overview.regionFilter])
  const feedback = <>{busy && <p role="status">Đang tải…</p>}{message && <p role="alert" className="error">{message}</p>}</>
  if (tab==='Tìm phòng' && role==='user') return <RoomGallery onRequests={() => navigate('Yêu cầu của tôi')} />
  if (role === 'user' && ['Yêu cầu của tôi', 'Phản hồi', 'Trao đổi'].includes(tab)) {
    const account = data as AppData | undefined
    const bookings = account?.bookings ?? []
    const selected = bookings.find(item => item.id === thread) ?? bookings[0]
    if (tab === 'Trao đổi') return <>{feedback}<div className="booking-inbox">
      {selected ? <BookingThread key={selected.id} booking={selected} /> : <section className="card">Chưa có yêu cầu để trao đổi.</section>}
      <section className="card"><h2>Yêu cầu liên quan</h2>{bookings.map(item => <div className="booking-thread-link" key={item.id}>
        <span>{item.room.roomCode} · {stateLabel(item.status)}</span>
        <button className="ghost" aria-pressed={selected?.id === item.id} onClick={() => setThread(item.id)}>Mở</button>
      </div>)}</section>
    </div></>
    const visible = tab === 'Phản hồi' ? bookings.filter(item => item.status !== 'PENDING') : bookings
    return <>{feedback}<button className="ghost" onClick={() => void load()} disabled={busy}>Tải lại yêu cầu</button>
      {account && <BookingList bookings={visible} renter reload={load} />}
    </>
  }
  if (role === 'user' && tab === 'Cài đặt') {
    const account = data as AppData | undefined
    return <section className="card">{feedback}
      {account && (account.application ? <p>Đơn đăng ký chủ trọ · {stateLabel(account.application.status)}</p> :
        <Action title="Đăng ký làm chủ trọ" fields={[field('reason', 'Thông tin khu trọ')]}
          submit={async value => { await api('v10/owner-applications', '', value); await load() }} />)}
    </section>
  }
  if (role === 'manager' && tab === 'Yêu cầu thuê') {
    const account = data as ManagerData | undefined
    return <>{feedback}<button className="ghost" onClick={() => void load()} disabled={busy}>Tải lại yêu cầu</button>
      {account && <BookingList bookings={account.bookings} renter={false} reload={load} />}
    </>
  }
  if(role==='user'&&tab==='Bảo trì') {
    const d=data as AppData|undefined
    return <section className="card"><h2>Báo sự cố</h2>{feedback}
      {overview.leases.filter(l=>l.status==='ACTIVE').map(lease=><Action key={lease.id} title={'Phòng '+lease.room.roomCode+' · Gửi yêu cầu'} fields={[field('title','Sự cố'),field('description','Mô tả')]} submit={async value=>{await api('v10/user/leases/'+lease.id+'/maintenance','',value);await load()}}/>)}
      <div className="maintenance-list">
        <h2>Tiến độ sự cố</h2>
        <button type="button" className="ghost" onClick={() => void load()} disabled={busy}>Tải lại tiến độ</button>
        {d?.maintenance.length === 0 && <p>Chưa gửi yêu cầu bảo trì.</p>}
        {d?.maintenance.map(item => <article key={item.id} className="card maintenance-ticket">
          <h3>{item.title} · {stateLabel(item.status)}</h3>
          <p>{item.lease.room.property.name} · Phòng {item.lease.room.roomCode}</p>
          <p>{item.description}</p>
          {item.resultNote && <p><strong>Kết quả xử lý</strong> {item.resultNote}</p>}
        </article>)}
      </div>
    </section>
  }
  if(role==='manager'&&(tab==='Đăng phòng'||tab==='Bảo trì')) {
    const d=data as ManagerData|undefined
    return <section className="card"><h2>{tab}</h2>{feedback}
      {tab==='Đăng phòng'&&d?.rooms.map(room=><article key={room.id}><h3>{room.roomCode} · {room.property.address}</h3><p>Trạng thái niêm yết: {stateLabel(room.listingStatus ?? 'DRAFT')}</p>
        <ListingPhotos room={room} />
        <ListingFees room={room} />
        <Action title="Thông tin tin đăng" button="Gửi duyệt tin phòng" fields={[
          { ...field('listingTitle', 'Tiêu đề tin', 'text', true), value: room.listingTitle ?? '' },
          { ...field('floorArea', 'Diện tích (m²)', 'number', true), value: String(room.floorArea ?? '') },
          { ...field('amenities', 'Tiện nghi', 'text', true), value: room.amenities ?? '' },
        ]} submit={async value => { await api('v10/manager/rooms/' + room.id + '/listing', '', value); await load() }} />
      </article>)}
      {tab === 'Bảo trì' && <button type="button" className="ghost" onClick={() => void load()} disabled={busy}>Tải lại công việc</button>}
      {tab==='Bảo trì' && d && !d.maintenance.length && <p>Chưa có công việc bảo trì trong phạm vi.</p>}
      {tab === 'Bảo trì' && d?.maintenance.map(row => {
        const staff = d.staff.filter(entry => entry.propertyId === row.lease.room.propertyId)
        const assigned = staff.find(entry => entry.user.id === row.assigneeId)
        const next = row.status === 'OPEN' ? 'IN_PROGRESS' : 'DONE'
        return <article key={row.id} className="card maintenance-ticket">
          <h3>{row.title}</h3>
          <p><strong>{stateLabel(row.status)}</strong> · {row.lease.room.property.name} · Phòng {row.lease.room.roomCode}</p>
          <p>{row.description}</p>
          {assigned && <p>Phụ trách · {assigned.user.fullName}</p>}
          {row.resultNote && <p><strong>Kết quả xử lý</strong> {row.resultNote}</p>}
          {row.status !== 'DONE' && <>
            <Action title="Cập nhật tiến độ"
              fields={next === 'DONE' ? [{ ...field('resultNote', 'Ghi chú kết quả xử lý', 'text', true), maxLength: 255 }] : []}
              extra={<p>Trạng thái tiếp theo · {stateLabel(next)}</p>}
              submit={async values => { await api('v10/manager/maintenance/' + row.id, '', { ...values, status: next }); await load() }} />
            {staff.length > 0 && <Action title="Giao việc" fields={[{ key: 'assigneeId', label: 'Nhân viên',
              value: row.assigneeId ?? '', options: staff.map(entry => [entry.user.id, entry.user.fullName]) }]}
              submit={async value => { await api('v10/manager/maintenance/' + row.id + '/assign', '', value); await load() }} />}
          </>}
        </article>
      })}
    </section>
  }
  if(role==='manager'&&tab==='Điện nước') return <section className="card"><h2>Chỉ số và ảnh đối chiếu</h2>
    {overview.properties.flatMap(property=>property.rooms).map(room=><Action key={room.id} title={'Phòng '+room.roomCode} fields={[field('billingPeriod','Kỳ hóa đơn (YYYY-MM)'),field('electricOld','Điện đầu kỳ','number'),field('electricNew','Điện cuối kỳ','number'),field('waterOld','Nước đầu kỳ','number'),field('waterNew','Nước cuối kỳ','number'),field('electric','Ảnh công tơ điện','file'),field('water','Ảnh công tơ nước','file')]} submit={async value=>{const form=new FormData();Object.entries(value).forEach(([k,v])=>form.append(k,v as string|Blob));const response=await fetch('/api/v10/manager/rooms/'+room.id+'/meter-evidence',{method:'POST',headers:{'X-RentFlow-Web':'1'},body:form});if(!response.ok)throw new Error((await response.json()).message);await refresh()}}/>)}
  </section>
  return null
}

function stateLabel(value: string) {
  const names: Record<string, string> = {
    HIDDEN: 'Ẩn khỏi tìm phòng', DRAFT: 'Nháp', PENDING: 'Chờ duyệt', PUBLISHED: 'Đã đăng', REJECTED: 'Từ chối',
    APPROVED: 'Đã duyệt', CONFIRMED: 'Đã xác nhận', CANCELLED: 'Đã hủy',
    OPEN: 'Mới', IN_PROGRESS: 'Đang xử lý', DONE: 'Hoàn thành',
  }
  return names[value] ?? value
}

function ListingPhotos({ room }: { room: Room }) {
  const [open, setOpen] = useState(false)
  if (!room.images.length) return <p>Phòng này chưa có ảnh.</p>
  return <div>
    <button className="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Ẩn ảnh phòng' : 'Xem ảnh phòng'}</button>
    {open && <RoomPhotoViewer room={room} />}
  </div>
}

async function readListingPhoto(roomId: string, photoId: string, signal: AbortSignal, size?: 'thumb' | 'preview') {
  const path = '/api/v10/listing-photos/' + roomId + '/' + photoId
  const response = await fetch(path + (size ? '?size=' + size : ''), { headers: { 'X-RentFlow-Web': '1' }, signal })
  if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/')) {
    throw new Error('Không tải được ảnh phòng.')
  }
  return response.blob()
}

function ListingPhoto({ roomId, photo, size, decorative = false }: {
  roomId: string; photo: Room['images'][number]; size?: 'thumb' | 'preview'; decorative?: boolean
}) {
  const placeholder = useRef<HTMLSpanElement>(null)
  const [src, setSrc] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const element = placeholder.current
    if (!element) return
    const request = new AbortController()
    let url = ''
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || request.signal.aborted) return
      observer.disconnect()
      void readListingPhoto(roomId, photo.id, request.signal, size).then(blob => {
        if (request.signal.aborted) return
        url = URL.createObjectURL(blob)
        setSrc(url)
      }).catch(() => { if (!request.signal.aborted) setFailed(true) })
    }, { rootMargin: '120px' })
    observer.observe(element)
    return () => { observer.disconnect(); request.abort(); if (url) URL.revokeObjectURL(url) }
  }, [roomId, photo.id, size])
  if (src) return <img src={src} alt={decorative ? '' : photo.alt || 'Ảnh phòng'} decoding="async" />
  return <span className="listing-photo-placeholder" ref={placeholder} role={decorative ? undefined : failed ? 'alert' : 'status'}>
    {!decorative && (failed ? 'Không tải được ảnh phòng.' : 'Đang tải ảnh…')}
  </span>
}

const dateLabel = (value: string) => bookingDate.format(new Date(value))

const bookingStates = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'CONFIRMED']
const bookingDate = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' })
const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short' })
const localMinute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' })
const foldBooking = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd').trim()

function BookingCover({ booking }: { booking: Booking }) {
  const [source, setSource] = useState<string>()
  const cover = booking.room.images[0]
  useEffect(() => {
    if (!cover) return
    const controller = new AbortController()
    let url = ''
    void fetch('/api/v10/bookings/' + booking.id + '/cover', {
      headers: { 'X-RentFlow-Web': '1' }, signal: controller.signal,
    }).then(response => {
      if (!response.ok) throw new Error()
      return response.blob()
    }).then(blob => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(blob)
      setSource(url)
    }).catch(() => { if (!controller.signal.aborted) setSource(undefined) })
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url) }
  }, [booking.id, cover?.id])
  return source ? <img className="booking-cover" src={source} alt={cover?.alt || 'Ảnh đại diện phòng'} /> : null
}

function BookingList({ bookings, renter, reload }: { bookings: Booking[]; renter: boolean; reload: () => Promise<void> }) {
  const [status, setStatus] = useState('')
  const [kind, setKind] = useState('')
  const [query, setQuery] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [oldest, setOldest] = useState(false)
  const [thread, setThread] = useState('')

  const counts = Object.fromEntries(bookingStates.map(state => [state, bookings.filter(item => item.status === state).length]))
  const visible = bookings.filter(item => {
    const day = localDate.format(new Date(item.createdAt))
    return (!status || item.status === status) && (!kind || item.kind === kind)
      && (!from || day >= from) && (!to || day <= to)
      && foldBooking([item.id, item.room.roomCode, item.room.catalogueKey, item.room.listingTitle,
        item.room.property.name, item.room.property.address].join(' ')).includes(foldBooking(query))
  })
  if (oldest) visible.reverse()

  return <section aria-label="Danh sách yêu cầu" className="booking-list">
    <div className="booking-filter card">
      <div className="booking-states" aria-label="Lọc theo trạng thái">
        <button type="button" className="ghost" aria-pressed={!status} onClick={() => setStatus('')}>Tất cả ({bookings.length})</button>
        {bookingStates.map(state => <button type="button" key={state} className="ghost"
          aria-pressed={status === state} onClick={() => setStatus(state)}>{stateLabel(state)} ({counts[state]})</button>)}
      </div>
      <div className="booking-filter-fields">
        <label>Phòng, địa chỉ hoặc mã yêu cầu<input value={query} onChange={event => setQuery(event.target.value)} /></label>
        <label>Loại yêu cầu<select value={kind} onChange={event => setKind(event.target.value)}>
          <option value="">Tất cả loại yêu cầu</option><option value="VIEW">Xem phòng</option><option value="RENT">Thuê phòng</option>
        </select></label>
        <label>Gửi từ ngày<input type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)} /></label>
        <label>Gửi đến ngày<input type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)} /></label>
        <label>Sắp xếp<select value={oldest ? 'asc' : 'desc'} onChange={event => setOldest(event.target.value === 'asc')}>
          <option value="desc">Mới nhất</option><option value="asc">Cũ nhất</option>
        </select></label>
      </div>
    </div>
    {!visible.length && <p>Không có yêu cầu phù hợp.</p>}
    {visible.map(item => <article key={item.id} className="card booking-record">
      <div className="booking-record-main">
        <BookingCover booking={item} />
        <div>
          <span className="rental-badge" data-booking-status={item.status}>{stateLabel(item.status)}</span>
          <h2>{item.room.listingTitle ?? item.room.property.name}</h2>
          <p>{item.room.property.address}</p>
          <p>Phòng {item.room.roomCode}{item.room.catalogueKey && item.room.catalogueKey !== item.room.roomCode ? ' · Mã tin ' + item.room.catalogueKey : ''} · {vnd(item.room.baseRentPrice)}/tháng</p>
          <p className="booking-id">Mã yêu cầu {item.id}</p>
        </div>
      </div>
      <dl>
        {item.user && <div><dt>Người gửi</dt><dd>{item.user.fullName}</dd></div>}
        <div><dt>Số điện thoại liên hệ</dt><dd>{item.contactPhone ? <a href={'tel:' + item.contactPhone}>{item.contactPhone}</a> : 'Chưa cung cấp'}</dd></div>
        <div><dt>Loại yêu cầu</dt><dd>{item.kind === 'RENT' ? 'Thuê phòng' : 'Xem phòng'}</dd></div>
        <div><dt>Thời điểm gửi</dt><dd>{bookingDate.format(new Date(item.createdAt))}</dd></div>
        <div><dt>{item.kind === 'RENT' ? 'Dự kiến bắt đầu thuê' : 'Lịch xem mong muốn'}</dt>
          <dd>{item.visitDate ? bookingDate.format(new Date(item.visitDate)) : 'Chưa chọn'}</dd></div>
        <div><dt>Lời nhắn</dt><dd>{item.note}</dd></div>
        {item.reviewResponse && <div><dt>Phản hồi xử lý</dt><dd>{item.reviewResponse}</dd></div>}
        {item.rejectionReason && <div><dt>Lý do từ chối</dt><dd>{item.rejectionReason}</dd></div>}
      </dl>
      <div className="booking-actions">
        {renter && item.status === 'PENDING' && <Action title="Hủy yêu cầu đang chờ" button="Hủy yêu cầu" submit={async () => {
          await api('v10/user/bookings/' + item.id + '/cancel', '', {}); await reload()
        }} />}
        {renter && item.status === 'APPROVED' && <Action title="Xác nhận yêu cầu" button="Xác nhận" submit={async () => {
          await api('v10/user/bookings/' + item.id + '/confirm', '', {}); await reload()
        }} />}
        {!renter && item.status === 'PENDING' && <>
          <Action title="Duyệt yêu cầu" button="Duyệt" fields={[field('response', 'Phản hồi khi duyệt', 'text', true)]} submit={async values => {
            await api('v10/manager/bookings/' + item.id, '', { approve: true, ...values }); await reload()
          }} />
          <Action title="Từ chối yêu cầu" button="Từ chối" fields={[field('reason', 'Lý do từ chối')]} submit={async values => {
            await api('v10/manager/bookings/' + item.id, '', { approve: false, ...values }); await reload()
          }} />
        </>}
      </div>
      <button className="ghost" aria-expanded={thread === item.id} onClick={() => setThread(thread === item.id ? '' : item.id)}>Trao đổi</button>
      {thread === item.id && <BookingThread booking={item} />}
    </article>)}
  </section>
}

function BookingThread({ booking }: { booking: Booking }) {
  type Message = { id: string; body: string; createdAt: string; author: { fullName: string } }
  const [messages, setMessages] = useState<Message[]>()
  const [error, setError] = useState('')
  const path = 'v10/bookings/' + booking.id + '/messages'
  useEffect(() => {
    let active = true
    void api<Message[]>(path).then(result => { if (active) setMessages(result) }).catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [path])
  return <section className="card booking-conversation">
    <h2>Trao đổi về {booking.room.roomCode}</h2>
    {error && <p role="alert">{error}</p>}
    {!messages && !error && <p role="status">Đang tải tin nhắn…</p>}
    {messages && !messages.length && <p>Chưa có tin nhắn. Bạn có thể hỏi thêm hoặc hẹn lịch xem phòng.</p>}
    {messages?.map(message => <article key={message.id}>
      <strong>{message.author.fullName}</strong> <small>{dateLabel(message.createdAt)}</small>
      <p>{message.body}</p>
    </article>)}
    {messages && <Action title="Tin nhắn mới" fields={[field('message','Nội dung trao đổi')]} button="Gửi" submit={async value => {
      const saved = await api<Message>(path, '', value)
      setMessages(previous => [...(previous ?? []), saved])
    }} />}
  </section>
}

function ListingFees({ room }: { room: Room }) {
  const fees = room.listingFees
  if (!fees || Object.values(fees).every(value => value == null)) return null
  return <div className="listing-fees">
    {fees.deposit != null && <p>Tiền cọc {vnd(fees.deposit)}</p>}
    {fees.electricity != null && <p>Điện {vnd(fees.electricity)}/kWh</p>}
    {fees.water != null && <p>Nước {vnd(fees.water)}/người (chưa xác nhận chu kỳ)</p>}
    {fees.service != null && <p>Phí dịch vụ {vnd(fees.service)} (chưa xác nhận chu kỳ)</p>}
  </div>
}

function RoomPhotoViewer({ room }: { room: Room }) {
  const [index, setIndex] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [retry, setRetry] = useState(0)
  const [loaded, setLoaded] = useState<{ id: string; src: string | null }>()
  const viewer = useRef<HTMLDivElement>(null)
  const thumbnail = useRef<HTMLButtonElement>(null)
  const total = room.images.length
  const current = room.images[index]
  const currentId = current?.id

  useEffect(() => {
    if (!currentId) return
    const request = new AbortController()
    let url = ''
    void readListingPhoto(room.id, currentId, request.signal).then(blob => {
      if (request.signal.aborted) return
      url = URL.createObjectURL(blob)
      setLoaded({ id: currentId, src: url })
    }).catch(() => {
      if (!request.signal.aborted) setLoaded({ id: currentId, src: null })
    })
    return () => { request.abort(); if (url) URL.revokeObjectURL(url) }
  }, [room.id, currentId, retry])

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === viewer.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  useEffect(() => {
    const button = thumbnail.current
    const strip = button?.parentElement
    if (!button || !strip) return
    const left = button.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft
    if (left < strip.scrollLeft) strip.scrollLeft = left
    if (left + button.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = left + button.offsetWidth - strip.clientWidth
    }
  }, [index])

  if (!current) return <p>Phòng này chưa có ảnh.</p>
  const source = loaded?.id === current.id ? loaded.src : undefined

  function selectPhoto(position: number) {
    setIndex((position + total) % total)
  }

  async function toggleFullscreen() {
    if (fullscreen) {
      await document.exitFullscreen()
    } else if (expanded) {
      setExpanded(false)
    } else {
      try {
        if (!viewer.current?.requestFullscreen) throw new Error()
        await viewer.current.requestFullscreen()
      } catch {
        setExpanded(true)
      }
    }
  }

  return <div ref={viewer} tabIndex={0} aria-label="Bộ ảnh phòng" className={expanded ? 'room-photo-viewer expanded' : 'room-photo-viewer'}
    onKeyDown={event => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        selectPhoto(index + (event.key === 'ArrowLeft' ? -1 : 1))
      } else if (event.key === 'Escape' && expanded) {
        event.preventDefault()
        setExpanded(false)
      }
    }}>
    <RoomPhotoViewport key={current.id} source={source} alt={current.alt || 'Ảnh phòng'}
      position={index + 1} total={total} fullscreen={expanded || fullscreen}
      onFullscreen={() => void toggleFullscreen()} onNavigate={step => selectPhoto(index + step)}
      onRetry={() => { setLoaded(undefined); setRetry(value => value + 1) }} />
    <div className="room-photo-thumbnails" role="group" aria-label="Ảnh thu nhỏ">
      {room.images.map((photo, position) => <button key={photo.id} type="button"
        ref={position === index ? thumbnail : undefined} aria-label={'Ảnh ' + (position + 1) + '/' + total}
        aria-pressed={position === index} onClick={() => selectPhoto(position)}>
        <ListingPhoto roomId={room.id} photo={photo} size="thumb" decorative />
      </button>)}
    </div>
  </div>
}

const monthlyRentRanges = [
  { label: 'Dưới 2 triệu', max: 2_000_000 },
  { label: 'Từ 2 – dưới 3 triệu', min: 2_000_000, max: 3_000_000 },
  { label: 'Từ 3 – dưới 5 triệu', min: 3_000_000, max: 5_000_000 },
  { label: 'Từ 5 – dưới 7 triệu', min: 5_000_000, max: 7_000_000 },
  { label: 'Từ 7 – dưới 10 triệu', min: 7_000_000, max: 10_000_000 },
  { label: 'Từ 10 – dưới 15 triệu', min: 10_000_000, max: 15_000_000 },
  { label: 'Từ 15 – dưới 20 triệu', min: 15_000_000, max: 20_000_000 },
  { label: 'Từ 20 triệu trở lên', min: 20_000_000 },
]

function OwnerContact({ room, floating = false }: { room: Room; floating?: boolean }) {
  if (!room.ownerContactPhone) return null
  const phone = room.ownerContactPhone
  return <a className={'rf-owner-contact' + (floating ? ' rf-owner-contact-floating' : '')} href={'tel:' + phone} aria-label={'Gọi chủ trọ ' + phone}><span aria-hidden="true">☎</span><span>Liên hệ chủ trọ <strong>{phone.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3')}</strong></span></a>
}

function RoomGallery({ onRequests }: { onRequests: () => void }) {
  const [rooms, setRooms] = useState<Room[]>()
  const [search, setSearch] = useState('')
  const [area, setArea] = useState('')
  const [priceRange, setPriceRange] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState('')
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<{ room: Room; mode: 'details' | 'request' }>()
  const [submitted, setSubmitted] = useState(false)
  const modal = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    let active = true
    void api<Room[]>('v10/listings?catalogue=1').then(result => { if (active) setRooms(result) }).catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (selected && !modal.current?.open) {
      modal.current?.showModal()
      if (selected.mode === 'details') modal.current?.querySelector<HTMLElement>('.room-photo-viewer')?.focus()
    }
  }, [selected])
  const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd')
  const title = (room: Room) => room.listingTitle ?? (room.roomCode + ' · ' + room.property.name)
  const district = (room: Room) => ({ BINH_THANH: 'Bình Thạnh', PHU_NHUAN: 'Phú Nhuận' })[room.property.regionCode as 'BINH_THANH' | 'PHU_NHUAN'] ?? 'Chưa phân khu vực'
  const areas = [...new Set((rooms ?? []).map(room => district(room)))]
  const statusLabels: Record<string, string> = { UNKNOWN: 'Chưa xác nhận', AVAILABLE: 'Còn trống', OCCUPIED: 'Đang thuê', MAINTENANCE: 'Đang bảo trì', RESERVED: 'Đã đặt trước' }
  const range = priceRange === '' ? undefined : monthlyRentRanges[Number(priceRange)]
  const visible = rooms?.filter(room => (!area || district(room) === area)
    && (!status || room.status === status)
    && (range?.min === undefined || Number(room.baseRentPrice) >= range.min)
    && (range?.max === undefined || Number(room.baseRentPrice) < range.max)
    && fold([title(room), room.catalogueKey, room.roomCode, room.roomAddress, room.property.address, room.amenities].join(' ')).includes(fold(search.trim())))
  if (sort) visible?.sort((left, right) =>
    (Number(left.baseRentPrice) - Number(right.baseRentPrice)) * (sort === 'asc' ? 1 : -1))
  function clearFilters() {
    setSearch('')
    setArea('')
    setStatus('')
    setPriceRange('')
    setSort('')
  }
  function open(room: Room, mode: 'details' | 'request') {
    setSubmitted(false)
    setSelected({ room, mode })
  }
  return <section className="rental-gallery">
    <p className="rental-subtitle">Tìm nhà trọ theo khu vực, gửi yêu cầu và theo dõi phản hồi.</p>
    <div className="rental-filters">
      <input aria-label="Tìm phòng, tuyến đường, khu vực" placeholder="Tìm phòng, tuyến đường, khu vực…" value={search} onChange={event => setSearch(event.target.value)} />
      <select aria-label="Khu vực" value={area} onChange={event => setArea(event.target.value)}>
        <option value="">Tất cả khu vực</option>{areas.map(item => <option key={item}>{item}</option>)}
      </select>
      <select aria-label="Trạng thái phòng" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">Mọi trạng thái</option>{Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <label className="rental-price-filter">
        Khoảng giá thuê/tháng
        <select value={priceRange} onChange={event => setPriceRange(event.target.value)}>
          <option value="">Tất cả mức giá</option>
          {monthlyRentRanges.map((range, index) => <option key={range.label} value={index}>{range.label}</option>)}
        </select>
      </label>
      <select aria-label="Sắp xếp giá thuê" value={sort} onChange={event => setSort(event.target.value)}>
        <option value="">Phòng ưu tiên</option>
        <option value="asc">Giá thấp đến cao</option>
        <option value="desc">Giá cao đến thấp</option>
      </select>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {!error && <div className="rental-results">
      <p role="status">{visible ? `Tìm thấy ${visible.length} phòng` : 'Đang tải phòng…'}</p>
      <button type="button" className="ghost" onClick={clearFilters} disabled={!search && !area && !status && !priceRange && !sort}>Xóa bộ lọc</button>
    </div>}
    {visible && !visible.length && <p>Không tìm thấy phòng phù hợp.</p>}
    <div className="rental-grid">{visible?.map(room => <article key={room.id} className="rental-card" data-room-id={room.id}>
      {room.images.length > 0 ? <button className="rental-cover" aria-label="Xem ảnh phòng" onClick={() => open(room, 'details')}>
        <ListingPhoto roomId={room.id} photo={room.images[0]} size="preview" />
        <span>{room.images.length} ảnh phòng · Bấm để xem</span>
      </button> : <div className="rental-cover rental-placeholder"><span>Chưa có ảnh · {district(room)}</span><b aria-hidden="true">⌂</b></div>}
      <div className="rental-card-body">
        <div className="rental-location"><small>{room.property.address}</small><span className="rental-badge" data-status={room.status}>{statusLabels[room.status] ?? room.status}</span></div>
        <h3>{title(room)}</h3>
        {(room.catalogueKey || room.roomCode) && <p>
          {room.roomCode !== room.catalogueKey && <>Phòng {room.roomCode}{room.catalogueKey && ' · '}</>}
          {room.catalogueKey && <>Mã tin {room.catalogueKey}</>}
        </p>}
        <p>{room.floorArea == null ? 'Diện tích chưa xác nhận' : room.floorArea + ' m²'}{room.amenities ? ' · ' + room.amenities : ''}</p>
        <ListingFees room={room} />
        <strong className="rental-price">{vnd(room.baseRentPrice)}<small>/tháng</small></strong>
        <footer>
          <button className="ghost" onClick={() => open(room, 'details')}>Xem chi tiết</button>
          <button disabled={!room.canRequest} onClick={() => open(room, 'request')}>{room.canRequest ? 'Gửi yêu cầu xem/đặt phòng' : 'Chưa nhận yêu cầu'}</button>
        </footer>
        <OwnerContact room={room} />
        {room.awaitingAssignment && <small>Chưa có người phụ trách tiếp nhận yêu cầu.</small>}
      </div>
    </article>)}</div>
    <dialog ref={modal} className="rental-dialog" aria-label={selected ? title(selected.room) : undefined} onClose={() => setSelected(undefined)}>
      {selected && <>
        <header><h2>{title(selected.room)}</h2><button className="ghost" onClick={() => modal.current?.close()}>Đóng</button></header>
        {selected.mode === 'details' ? <>
          <RoomPhotoViewer key={selected.room.id} room={selected.room} />
          {selected.room.roomAddress && <p>{selected.room.roomAddress}</p>}
          {selected.room.description && <p className="listing-description">{selected.room.description}</p>}
          {selected.room.videos?.length ? <section aria-label="Video phòng" className="listing-videos">
            <h3>Video phòng</h3>
            {selected.room.videos.map(video => <video key={video.id} aria-label={video.title}
              src={'/api/v10/listing-videos/' + selected.room.id + '/' + video.id} controls preload="none" playsInline />)}
          </section> : null}

          <p>{selected.room.property.address}</p>
          {selected.room.roomCode !== selected.room.catalogueKey && <p>Phòng {selected.room.roomCode}</p>}
          {selected.room.catalogueKey && <p>Mã tin {selected.room.catalogueKey}</p>}
          <p>{vnd(selected.room.baseRentPrice)}/tháng · {statusLabels[selected.room.status] ?? selected.room.status}</p>
          <p>{selected.room.floorArea == null ? 'Diện tích chưa xác nhận' : selected.room.floorArea + ' m²'}</p>
          {selected.room.amenities && <p>Tiện nghi {selected.room.amenities}</p>}
          <ListingFees room={selected.room} />
          {selected.room.canRequest && <button onClick={() => open(selected.room, 'request')}>Gửi yêu cầu xem/đặt phòng</button>}
        </>
          : submitted ? <div><p role="status">Đã gửi yêu cầu.</p><button onClick={() => { modal.current?.close(); onRequests() }}>Xem yêu cầu của tôi</button></div>
          : <Action title="Gửi yêu cầu" button="Gửi yêu cầu" fields={[{key:'kind',label:'Hình thức',value:'VIEW',options:[['VIEW','Đặt lịch xem'],['RENT','Đề nghị thuê']]},{key:'visitDate',label:'Ngày giờ dự kiến xem hoặc bắt đầu thuê',type:'datetime-local',min:localMinute.format(new Date()).replace(' ', 'T'),optional:true},{key:'contactPhone',label:'Số điện thoại cá nhân (để chủ trọ liên hệ)',type:'tel',pattern:'0[35789][0-9]{8}',placeholder:'Nhập số điện thoại 10 chữ số'},{key:'note',label:'Lời nhắn'}]} submit={async value => {
            await api('v10/listings/' + selected.room.id + '/bookings', '', value)
            setSubmitted(true)
          }} />}
        <OwnerContact room={selected.room} floating />
      </>}
    </dialog>
  </section>
}
