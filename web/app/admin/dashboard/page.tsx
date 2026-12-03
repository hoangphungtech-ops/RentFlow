'use client'
import { RegionSummary } from '../../payment-tools'

import Link from 'next/link'
import { DemoModeLink } from '../../demo-mode-link'
import {useEffect,useState} from 'react'
import {useRouter} from 'next/navigation'
import {Action,api,ApiError,select,vnd} from '../../shared'
import {PortalGate} from '../../portal-gate'
import {PortalSidebar} from '../../portal-sidebar'

type AdminData={users:{id:string;email:string;fullName:string;role:string;lockedAt:string|null}[];rooms:{id:string;roomCode:string;catalogueKey:string|null;listingStatus:string;baseRentPrice:string;roomAddress:string|null;property:{name:string;address:string;regionCode:string|null};images:{id:string;alt:string}[]}[];properties:{id:string;name:string;address:string;_count:{rooms:number}}[];applications:{id:string;status:string;reason:string;user:{fullName:string;email:string}}[];auditTrail:{id:string;action:string;createdAt:string}[]}
const roleLabels: Record<string, string> = { ADMIN: 'Quản trị viên', OWNER: 'Chủ trọ', MANAGER: 'Quản lý', STAFF: 'Nhân viên', ACCOUNTANT: 'Kế toán', RENTER: 'Người thuê' }
const roomRegionLabels: Record<string, string> = { BINH_THANH: 'Bình Thạnh', PHU_NHUAN: 'Phú Nhuận', UNCLASSIFIED: 'Chưa phân khu vực' }
const listingLabels: Record<string, string> = { DRAFT: 'Bản nháp', PENDING: 'Chờ duyệt', PUBLISHED: 'Đã công bố', REJECTED: 'Từ chối', HIDDEN: 'Đã ẩn' }
function Admin() {
 const [data,setData]=useState<AdminData>();const [tab,setTab]=useState('Tổng quan');const router=useRouter()
 const [roomRegion, setRoomRegion] = useState('')
 const [listingStatus, setListingStatus] = useState('')
 const rooms = data?.rooms ?? []
 const roomRegions = new Map<string, number>()
 for (const room of rooms) {
   const region = room.property.regionCode ?? 'UNCLASSIFIED'
   roomRegions.set(region, (roomRegions.get(region) ?? 0) + 1)
 }
 const visibleRooms = rooms.filter(room =>
   (!roomRegion || (room.property.regionCode ?? 'UNCLASSIFIED') === roomRegion) &&
   (!listingStatus || room.listingStatus === listingStatus))
 const [viewer,setViewer]=useState('');const [error,setError]=useState('')
 const [health, setHealth] = useState('Đang kiểm tra…')
 async function checkHealth() {
   setHealth('Đang kiểm tra…')
   try { await api('health'); setHealth('API và cơ sở dữ liệu đang hoạt động') }
   catch { setHealth('Không xác nhận được kết nối API hoặc cơ sở dữ liệu') }
 }
 async function refresh(){setData(await api<AdminData>('v10/admin'))}
 async function moderateRoom(id:string, approve:boolean) {
   setError('')
   try { await api('v10/admin/rooms/'+id,'',{approve}); await refresh() }
   catch (failure) { setError(failure instanceof Error ? failure.message : 'Không thể cập nhật tin phòng.') }
 }
 useEffect(()=>{
  void checkHealth()
  Promise.all([refresh(),api<{fullName:string}>('v10/me').then(actor=>setViewer(actor.fullName))]).catch(e=>{
   if(e instanceof ApiError&&e.status===401)router.replace('/login');else setError(e.message)
  })
 },[])
 return <div className="workspace">
 <PortalSidebar label="Cổng quản trị hệ thống" sections={['Tổng quan','Tài khoản','Duyệt tin phòng','Đơn chủ trọ','Nhật ký']} active={tab} onSelect={section=>{setRoomRegion('');setListingStatus('');setTab(section)}}
   quick={[[ 'Tổng quan', 'Tổng quan' ], [ 'Tài khoản', 'Tài khoản' ], [ 'Duyệt tin phòng', 'Duyệt tin' ], [ 'Nhật ký', 'Nhật ký' ]]} />
 <div className="workspace-content"><header className="mast"><Link href="/" className="brand">RentFlow</Link><span className="workspace-user">{viewer}</span><DemoModeLink /><button onClick={async()=>{await api('logout','',{}).catch(()=>{});router.replace('/login')}}>Đăng xuất</button></header><main className="shell"><h1>{tab}</h1>{error ? <p className="error" role="alert">{error}</p> : !data && <p role="status">Đang tải…</p>}
 {tab==='Tổng quan'&&<section className="card" aria-label="Tình trạng hệ thống">
   <h2>Tình trạng hệ thống</h2><p role="status">{health}</p>
   <button type="button" className="ghost" onClick={() => void checkHealth()}>Kiểm tra lại</button>
 </section>}
 {tab==='Tổng quan'&&<RegionSummary />}
 {tab==='Tổng quan'&&<div className="tiles"><article><h2>Tài khoản</h2><strong>{data?.users.length??'…'}</strong><button className="ghost metric-link" onClick={()=>setTab('Tài khoản')}>Xem tài khoản</button></article><article><h2>Tin phòng chờ duyệt</h2><strong>{data?.rooms.filter(room=>room.listingStatus==='PENDING').length??'…'}</strong><button className="ghost metric-link" onClick={()=>{setRoomRegion('');setListingStatus('PENDING');setTab('Duyệt tin phòng')}}>Xem tin chờ duyệt</button></article><article><h2>Đơn chủ trọ chờ duyệt</h2><strong>{data?.applications.filter(row=>row.status==='PENDING').length??'…'}</strong><button className="ghost metric-link" onClick={()=>setTab('Đơn chủ trọ')}>Xem đơn chờ duyệt</button></article></div>}
 {tab==='Tài khoản'&&data?.users.map(u=><article className="card admin-account-card" key={u.id}>
   <h2>{u.fullName}</h2><p className="account-email">{u.email}</p>
   <div className="admin-account-actions"><span className="badge">{roleLabels[u.role] ?? u.role}</span>
   <span className={u.lockedAt ? 'badge badge-cancelled' : 'badge'}>{u.lockedAt?'Đã khóa':'Hoạt động'}</span> {u.role!=='ADMIN'&&<button onClick={async()=>{await api('v10/admin/users/'+u.id,'',{locked:!u.lockedAt});await refresh()}}>{u.lockedAt?'Mở khóa':'Khóa'}</button>}</div>{['MANAGER','STAFF','ACCOUNTANT'].includes(u.role) && <Action title="Cập nhật vai trò vận hành" fields={[{...select('role','Vai trò',[['MANAGER','Quản lý'],['STAFF','Nhân viên'],['ACCOUNTANT','Kế toán']]), value:u.role}]} submit={async values=>{await api('v10/admin/users/'+u.id+'/role','',values);await refresh()}} />}</article>)}
 {tab==='Duyệt tin phòng'&&data&&<>
   <div className="property-filters">
     <label>Khu vực<select value={roomRegion} onChange={event=>setRoomRegion(event.target.value)}>
       <option value="">Tất cả khu vực</option>
       {Object.entries(roomRegionLabels).map(([key,label])=><option key={key} value={key}>{label} ({roomRegions.get(key) ?? 0})</option>)}
     </select></label>
     <label>Trạng thái tin<select value={listingStatus} onChange={event=>setListingStatus(event.target.value)}>
       <option value="">Tất cả trạng thái</option>
       {Object.entries(listingLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
     </select></label>
   </div>
   <p role="status">{visibleRooms.length}/{rooms.length} phòng</p>
   {visibleRooms.map(r=><article className="card" key={r.id} data-room-id={r.id}>
     <h2>{r.catalogueKey ?? r.roomCode} · {r.property.name}</h2>
     <p>{r.roomAddress || r.property.address}</p>
     <p>{roomRegionLabels[r.property.regionCode ?? 'UNCLASSIFIED']} · {listingLabels[r.listingStatus] ?? r.listingStatus} · {vnd(r.baseRentPrice)}/tháng</p>
     <AdminRoomPhotos room={r} />
     {r.listingStatus==='PENDING'&&<div className="admin-room-actions">
       <button onClick={()=>void moderateRoom(r.id,true)}>Duyệt</button>
       <button className="ghost" onClick={()=>void moderateRoom(r.id,false)}>Từ chối</button>
     </div>}
   </article>)}
 </>}
 {tab==='Đơn chủ trọ'&&data?.applications.map(a=><article className="card" key={a.id}>{a.user.fullName} · {a.reason} · {a.status}{a.status==='PENDING'&&<><button onClick={async()=>{await api('v10/admin/owner-applications/'+a.id,'',{approve:true});await refresh()}}>Duyệt</button><button onClick={async()=>{await api('v10/admin/owner-applications/'+a.id,'',{approve:false});await refresh()}}>Từ chối</button></>}</article>)}
 {tab==='Nhật ký'&&data?.auditTrail.map(a=><p key={a.id}>{a.action} · {new Date(a.createdAt).toLocaleString('vi-VN')}</p>)}
 </main></div></div>
}
export default function Page(){return <PortalGate role="admin"><Admin/></PortalGate>}


function AdminRoomPhotos({ room }: { room: AdminData['rooms'][number] }) {
  const [open, setOpen] = useState(false)
  return <div className="admin-room-photos">
    <button type="button" className="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? 'Ẩn ảnh phòng' : 'Xem ảnh phòng'} ({room.images.length})
    </button>
    {open && (room.images.length === 0 ? <p role="status">Phòng này chưa có ảnh. Chủ trọ cần tải ảnh lên trước.</p> :
      <div className="admin-photo-grid">{room.images.map(photo => <AdminRoomPhoto key={photo.id} roomId={room.id} photo={photo} />)}</div>)}
  </div>
}

function AdminRoomPhoto({ roomId, photo }: { roomId: string; photo: AdminData['rooms'][number]['images'][number] }) {
  const [src, setSrc] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    let url = ''
    const timer = window.setTimeout(() => controller.abort(), 15000)
    let active = true
    void fetch('/api/v10/listing-photos/' + roomId + '/' + photo.id, {
      headers: { 'X-RentFlow-Web': '1' }, signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error('Không tải được ảnh (HTTP ' + response.status + ').')
      const blob = await response.blob()
      if (!blob.type.startsWith('image/')) throw new Error('Dữ liệu trả về không phải ảnh.')
      if (!active) return
      url = URL.createObjectURL(blob)
      setSrc(url)
    }).catch(failure => {
      if (active) setError(controller.signal.aborted ? 'Tải ảnh quá thời gian chờ.' : (failure instanceof Error ? failure.message : 'Không tải được ảnh.'))
    }).finally(() => window.clearTimeout(timer))
    return () => { active = false; controller.abort(); window.clearTimeout(timer); if (url) URL.revokeObjectURL(url) }
  }, [roomId, photo.id])
  if (error) return <p role="alert">{error} Hãy ẩn ảnh rồi mở lại để thử lại.</p>
  if (!src) return <p role="status">Đang tải ảnh…</p>
  return <img src={src} alt={photo.alt || 'Ảnh phòng'} onError={() => setError('Không thể hiển thị ảnh.')} />
}
