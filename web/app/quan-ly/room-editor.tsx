'use client'

import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api, vnd } from '../shared'

type Site = { id: string; name: string; address: string; bankAccountNo?: string | null }
type Asset = { id: string; isPrimary?: boolean; alt?: string; title?: string }
type Room = {
  id: string; roomCode: string; listingTitle?: string | null; baseRentPrice: string; floorArea?: string | null;
  maxOccupants: number; description?: string | null; amenities?: string | null; roomAddress?: string | null;
  listingStatus: string; listingFees?: Record<string, number>; property: Site; images: Asset[]; videos: Asset[];
}
type Kind = 'image' | 'video'
type Tool = { mode: 'room' | 'property' | 'edit'; roomId?: string }
const MAX = { image: 14, video: 3 }
const LIMIT = { image: 8 * 1024 ** 2, video: 50 * 1024 ** 2 }
const assetName = { image: 'ảnh', video: 'video' }
const inputType = { image: 'image/jpeg,image/png,image/webp', video: 'video/mp4,.mp4' }

function Preview({ file, kind }: { file: File; kind: Kind }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const source = URL.createObjectURL(file)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [file])
  if (!url) return null
  return kind === 'image' ? <img src={url} alt={file.name} /> : <video src={url} controls preload="none" playsInline />
}

function Editor({ tool, sites, refresh, close }: {
  tool: Tool; sites: Site[]; refresh: () => Promise<void>; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [room, setRoom] = useState<Room>()
  const [selected, setSelected] = useState(sites[0]?.id ?? 'new')
  const [queued, setQueued] = useState<{ image: File[]; video: File[] }>({ image: [], video: [] })
  const [pending, setPending] = useState(false)
  const [preview, setPreview] = useState(false)
  const [failure, setFailure] = useState('')
  const [message, setMessage] = useState('')
  const [revision, setRevision] = useState(0)
  const [loaded, setLoaded] = useState(!tool.roomId)
  const form = useRef<HTMLFormElement>(null)

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    if (!tool.roomId) return
    let active = true
    api<Room>('owner/room-drafts/' + tool.roomId).then(row => {
      if (active) { setRoom(row); setSelected(row.property.id); setLoaded(true) }
    }).catch(error => { if (active) setFailure(error.message) })
    return () => { active = false }
  }, [tool.roomId])

  const addingProperty = tool.mode === 'property' || (!room && selected === 'new')
  const field = (data: FormData, key: string) => String(data.get(key) ?? '').trim()

  function queue(kind: Kind, files: FileList | null) {
    if (!files?.length) return
    const items = Array.from(files)
    if (items.some(file => file.size < 1 || file.size > LIMIT[kind])) {
      setFailure('Mỗi ' + assetName[kind] + ' tối đa ' + LIMIT[kind] / 1024 ** 2 + ' MB.')
      return
    }
    const count = (kind === 'image' ? room?.images.length : room?.videos.length) ?? 0
    if (count + queued[kind].length + items.length > MAX[kind]) {
      setFailure('Mỗi phòng lưu tối đa ' + MAX[kind] + ' ' + assetName[kind] + '.')
      return
    }
    setFailure('')
    setQueued(current => ({ ...current, [kind]: [...current[kind], ...items] }))
  }

  async function transfer(roomId: string, kind: Kind, file: File, assetId?: string) {
    const data = new FormData()
    data.append(kind, file)
    const res = await fetch('/api/rooms/' + roomId + '/' + kind + 's' + (assetId ? '/' + assetId : ''), {
      method: assetId ? 'PUT' : 'POST', headers: { 'X-RentFlow-Web': '1' }, body: data,
    })
    if (!res.ok) {
      const error = await res.json().catch(() => null)
      throw Error(file.name + ' · ' + [error?.message || 'Không tải được tệp.'].flat().join(' · '))
    }
  }

  async function load(roomId: string) {
    const value = await api<Room>('owner/room-drafts/' + roomId)
    setRoom(value)
    setRevision(revision => revision + 1)
  }

  async function perform(work: () => Promise<void>) {
    setPending(true)
    setFailure('')
    setMessage('')
    try { await work() }
    catch (error) { setFailure((error as Error).message) }
    finally { setPending(false) }
  }

  function propertyInput(data: FormData) {
    return {
      name: field(data, 'propertyName'), address: field(data, 'propertyAddress'),
      regionCode: field(data, 'regionCode') || undefined,
      bankSourcePropertyId: field(data, 'bankSourcePropertyId') || undefined,
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const submit = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'submit'
    await perform(async () => {
      if (tool.mode === 'property') {
        await api('properties', '', propertyInput(data))
        await refresh()
        close()
        return
      }
      const listingFees = Object.fromEntries(['deposit', 'electricity', 'water', 'service'].flatMap(key => {
        const value = field(data, key)
        return value ? [[key, Number(value)]] : []
      }))
      const values = {
        roomCode: field(data, 'roomCode'), listingTitle: field(data, 'listingTitle'),
        baseRentPrice: Number(field(data, 'baseRentPrice')), floorArea: Number(field(data, 'floorArea')),
        maxOccupants: Number(field(data, 'maxOccupants')), description: field(data, 'description'),
        amenities: field(data, 'amenities'), roomAddress: field(data, 'roomAddress'), listingFees,
      }
      const saved = room
        ? await api<Room>('owner/room-drafts/' + room.id, '', values, 'PUT')
        : await api<Room>('owner/room-drafts', '', { room: values, ...(addingProperty ? { property: propertyInput(data) } : { propertyId: selected }) })
      setRoom(saved)
      setSelected(saved.property.id)
      for (const kind of ['image', 'video'] as const) {
        for (const file of queued[kind]) {
          try { await transfer(saved.id, kind, file) }
          catch (error) {
            await load(saved.id).catch(() => undefined)
            await refresh().catch(() => undefined)
            throw Error((error as Error).message + ' Phòng đã lưu nháp. Bấm Lưu nháp để tải lại các tệp còn chờ.')
          }
          setQueued(current => ({ ...current, [kind]: current[kind].filter(item => item !== file) }))
        }
      }
      if (submit) await api('owner/room-drafts/' + saved.id + '/status', '', { action: 'submit' })
      await load(saved.id)
      await refresh()
      setMessage(submit ? 'Đã gửi tin cho Admin duyệt.' : 'Đã lưu phòng và tất cả tệp đã chọn.')
    })
  }

  function changeAsset(kind: Kind, action: 'primary' | 'delete' | 'replace' | 'up' | 'down', id: string, file?: File) {
    if (!room) return
    const root = 'rooms/' + room.id + '/' + kind + 's/' + id
    void perform(async () => {
      if (action === 'replace' && file) await transfer(room.id, kind, file, id)
      if (action === 'primary') await api(root + '/primary', '', {})
      if (action === 'delete') {
        if (!confirm('Xóa tệp này khỏi phòng?')) return
        await api(root, '', undefined, 'DELETE')
      }
      if (action === 'up' || action === 'down') {
        const ids = (kind === 'image' ? room.images : room.videos).map(asset => asset.id)
        const position = ids.indexOf(id)
        const next = position + (action === 'up' ? -1 : 1)
        if (next < 0 || next >= ids.length) return
        ;[ids[position], ids[next]] = [ids[next], ids[position]]
        await api('owner/room-drafts/' + room.id + '/media-order', '', { kind, ids })
      }
      await load(room.id)
      await refresh()
      setMessage('Đã cập nhật album phòng.')
    })
  }

  function hide() {
    if (!room) return
    void perform(async () => {
      await api('owner/room-drafts/' + room.id + '/status', '', { action: 'hide' })
      await load(room.id)
      await refresh()
      setMessage('Đã ẩn tin khỏi danh sách người thuê.')
    })
  }

  const numeric = (name: string, title: string, value?: number | string | null, required = false, min = 0, max = 9999999999, step = 1) =>
    <label key={name}>{title}<input name={name} type="number" min={min} max={max} step={step} defaultValue={value ?? ''} required={required} /></label>

  const building = <fieldset className="editor-fields">
    <legend>Thông tin khu trọ</legend>
    <label>Tên khu trọ<input name="propertyName" maxLength={150} required /></label>
    <label>Địa chỉ khu trọ<input name="propertyAddress" maxLength={255} required /></label>
    <label>Khu vực<select name="regionCode"><option value="">Chọn nếu phù hợp</option><option value="BINH_THANH">Bình Thạnh</option><option value="PHU_NHUAN">Phú Nhuận</option></select></label>
    <label>Kế thừa tài khoản từ khu trọ<select name="bankSourcePropertyId"><option value="">Tự chọn trong khu thuộc chủ trọ này</option>
      {sites.filter(site => site.bankAccountNo).map(site => <option value={site.id} key={site.id}>{site.name}</option>)}</select></label>
  </fieldset>

  return <dialog ref={dialog} className="room-editor" onCancel={event => { event.preventDefault(); if (!pending) close() }} aria-labelledby="editor-title">
    <header className="room-editor-header"><h2 id="editor-title">{tool.mode === 'property' ? 'Thêm khu trọ' : tool.mode === 'edit' ? 'Chỉnh sửa phòng & album' : 'Thêm phòng mới'}</h2>
      <button type="button" className="ghost" disabled={pending} onClick={close}>Đóng</button></header>
    {failure && <p className="error" role="alert">{failure}</p>}
    {message && <p role="status">{message}</p>}
    {loaded && <form ref={form} onSubmit={save}>
      <fieldset disabled={pending} className="editor-root">
        {tool.mode !== 'property' && !room && <label>Khu trọ<select value={selected} onChange={event => setSelected(event.target.value)}>
          {sites.map(site => <option value={site.id} key={site.id}>{site.name} · {site.address}</option>)}
          <option value="new">+ Tạo khu trọ mới</option></select></label>}
        {addingProperty && building}
        {tool.mode !== 'property' && <>
          {room && <p>{room.property.name} · {room.property.address} · {({ DRAFT: 'Nháp', PENDING: 'Chờ duyệt', PUBLISHED: 'Đã đăng', REJECTED: 'Bị từ chối' } as Record<string, string>)[room.listingStatus] ?? room.listingStatus}</p>}
          <fieldset className="editor-fields">
            <legend>Thông tin phòng</legend>
            <label>Mã phòng<input name="roomCode" maxLength={30} defaultValue={room?.roomCode} required /></label>
            <label>Địa chỉ phòng<input name="roomAddress" maxLength={255} defaultValue={room?.roomAddress ?? ''} placeholder="Để trống nếu dùng địa chỉ khu trọ" /></label>
            <label>Tiêu đề tin<input name="listingTitle" maxLength={150} defaultValue={room?.listingTitle ?? ''} required /></label>
            {numeric('baseRentPrice', 'Giá thuê (₫/tháng)', room?.baseRentPrice, true)}
            {numeric('floorArea', 'Diện tích (m²)', room?.floorArea, true, 1, 10000, .01)}
            {numeric('maxOccupants', 'Sức chứa (người)', room?.maxOccupants ?? 2, true, 1, 50)}
            {numeric('deposit', 'Tiền cọc (₫)', room?.listingFees?.deposit)}
            {numeric('electricity', 'Điện (₫/kWh)', room?.listingFees?.electricity)}
            {numeric('water', 'Nước (₫/người)', room?.listingFees?.water)}
            {numeric('service', 'Phí dịch vụ (₫)', room?.listingFees?.service)}
            <label>Mô tả<textarea name="description" maxLength={3000} defaultValue={room?.description ?? ''} /></label>
            <label>Tiện nghi<textarea name="amenities" maxLength={500} defaultValue={room?.amenities ?? ''} /></label>
          </fieldset>
          {(['image', 'video'] as const).map(kind => {
            const assets = (kind === 'image' ? room?.images : room?.videos) ?? []
            return <fieldset className="editor-media" key={kind}><legend>{kind === 'image' ? 'Ảnh' : 'Video'} ({assets.length + queued[kind].length}/{MAX[kind]})</legend>
              <div className="editor-media-picker">
                <label className="editor-file">{kind === 'image' ? 'Chọn nhiều ảnh' : 'Chọn video MP4'}<input type="file" multiple accept={inputType[kind]} onChange={event => { queue(kind, event.currentTarget.files); event.currentTarget.value = '' }} /></label>
                {kind === 'image' && <label className="editor-file">Chụp ảnh<input type="file" accept="image/*" capture="environment" onChange={event => { queue(kind, event.currentTarget.files); event.currentTarget.value = '' }} /></label>}
              </div>
              <div className="editor-assets">
                {assets.map((asset, index) => <figure key={asset.id}>
                  {kind === 'image' ? <img loading="lazy" src={'/api/v10/listing-photos/' + room?.id + '/' + asset.id + '?revision=' + revision} alt={asset.alt ?? 'Ảnh phòng'} /> :
                    <video src={'/api/v10/listing-videos/' + room?.id + '/' + asset.id + '?revision=' + revision} controls playsInline preload="none" />}
                  <figcaption>{asset.isPrimary ? 'Ảnh bìa' : (asset.title ?? 'Ảnh ' + (index + 1))}</figcaption>
                  <div className="editor-asset-actions">
                    {kind === 'image' && !asset.isPrimary && <button type="button" className="ghost" onClick={() => changeAsset(kind, 'primary', asset.id)}>Đặt làm ảnh bìa</button>}
                    <button type="button" className="ghost" disabled={index === 0 || (kind === 'image' && (asset.isPrimary || assets[index - 1]?.isPrimary))} onClick={() => changeAsset(kind, 'up', asset.id)}>Lên</button>
                    <button type="button" className="ghost" disabled={index === assets.length - 1 || asset.isPrimary} onClick={() => changeAsset(kind, 'down', asset.id)}>Xuống</button>
                    <button type="button" className="ghost" onClick={() => changeAsset(kind, 'delete', asset.id)}>Xóa</button>
                  </div>
                  <label className="editor-file">Thay tệp<input type="file" accept={inputType[kind]} onChange={event => { const file = event.currentTarget.files?.[0]; if (file) changeAsset(kind, 'replace', asset.id, file); event.currentTarget.value = '' }} /></label>
                </figure>)}
                {queued[kind].map((file, index) => <figure key={file.name + index}><Preview file={file} kind={kind} />
                  <figcaption>{file.name} · Chờ tải</figcaption>
                  <button type="button" className="ghost" onClick={() => setQueued(items => ({ ...items, [kind]: items[kind].filter((_, i) => i !== index) }))}>Bỏ tệp</button>
                </figure>)}
              </div>
            </fieldset>
          })}
          {preview && <div className="editor-preview card">
            <h3>{String(new FormData(form.current ?? undefined).get('listingTitle') ?? '') || 'Xem trước tin'}</h3>
            <p>{vnd(Number(new FormData(form.current ?? undefined).get('baseRentPrice')))} / tháng</p>
            <p>{String(new FormData(form.current ?? undefined).get('description') ?? '')}</p>
          </div>}
        </>}
        <div className="editor-footer">
          {tool.mode !== 'property' && <button type="button" className="ghost" onClick={() => setPreview(value => !value)}>{preview ? 'Đóng xem trước' : 'Xem trước tin'}</button>}
          {room && room.listingStatus !== 'DRAFT' && <button type="button" className="ghost" onClick={hide}>Ẩn tin</button>}
          <button type="submit" value="draft">{pending ? 'Đang lưu…' : tool.mode === 'property' ? 'Lưu khu trọ' : 'Lưu nháp'}</button>
          {tool.mode !== 'property' && <button type="submit" value="submit">Gửi Admin duyệt</button>}
        </div>
      </fieldset>
    </form>}
  </dialog>
}

export function RoomEditorTools({ sites, refresh, tool, setTool }: {
  sites: Site[]; refresh: () => Promise<void>; tool: Tool | undefined; setTool: (tool: Tool | undefined) => void
}) {
  return <>
    <div className="owner-room-tools">
      <button type="button" onClick={() => setTool({ mode: 'room' })}>+ Thêm phòng mới</button>
      <button type="button" className="ghost" onClick={() => setTool({ mode: 'property' })}>+ Thêm khu trọ</button>
    </div>
    {tool && <Editor key={tool.mode + (tool.roomId || '')} tool={tool} sites={sites} refresh={refresh} close={() => setTool(undefined)} />}
  </>
}
