'use client'

import { useEffect, useRef, useState } from 'react'
import { Action, api, field, vnd } from './shared'

export function RegionSummary({ selected }: { selected?: string }) {
  const [reports, setReports] = useState<{
    code: string; name: string; coordinator: string; properties: number; rooms: number; tenants: number; leases: number;
    debt: string; revenue: string
  }[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void api<NonNullable<typeof reports>>('regions/summary').then(rows => {
      if (active) setReports(rows)
    }).catch(error => { if (active) setError(error.message) })
    return () => { active = false }
  }, [])
  if (error) return <p role="alert">{error}</p>
  if (!reports?.length) return null
  return <section className="tiles" aria-label="Doanh thu và công nợ theo khu vực">
    {reports.filter(row => !selected || row.code === selected).map(row => <article key={row.code}>
      <h2>{row.name}</h2><p>Phụ trách khu vực {row.coordinator}</p>
      <p>{row.properties} khu trọ · {row.rooms} phòng · {row.tenants} người thuê · {row.leases} hợp đồng</p>
      <p>Doanh thu đã xác nhận <strong>{vnd(row.revenue)}</strong></p>
      <p>Công nợ <strong>{vnd(row.debt)}</strong></p>
    </article>)}
  </section>
}

export function PrivatePaymentDocument({ path, label, filename, image = false }: {
  path: string; label: string; filename: string; image?: boolean
}) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const allocated = useRef(new Set<string>())
  useEffect(() => {
    const urls = allocated.current
    return () => urls.forEach(value => URL.revokeObjectURL(value))
  }, [])
  async function read(download: boolean) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/' + path + (download && !image ? '?download=1' : ''), {
        headers: { 'X-RentFlow-Web': '1' }, cache: 'no-store',
      })
      if (!response.ok) throw new Error('Không tải được chứng từ.')
      const object = URL.createObjectURL(await response.blob())
      allocated.current.add(object)
      if (!download) setUrl(object)
      else {
        const anchor = document.createElement('a')
        anchor.href = object
        anchor.download = filename
        anchor.click()
      }
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return <div className="payment-document no-print">
    <div className="payment-doc-actions">
      <button type="button" className="ghost" disabled={busy} onClick={() => url ? setUrl('') : void read(false)}>
        {url ? 'Đóng ' + label : 'Xem ' + label}
      </button>
      <button type="button" className="ghost" disabled={busy} onClick={() => void read(true)}>Tải {label}{image ? '' : ' PDF'}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {url && (image ? <img src={url} alt={label} /> : <><a className="button ghost payment-mobile-open" href={url} target="_blank" rel="noopener">Mở {label} PDF</a>
      <iframe title={label} src={url} /></>)}
  </div>
}

export function TransferProofForm({ invoiceId, transferNote, maximum, onSaved }: { invoiceId: string; transferNote: string; maximum: number; onSaved: () => Promise<void> }) {
  const key = useRef<string | undefined>(undefined)
  return <Action title="Gửi chứng từ chuyển khoản" button="Gửi đối soát" fields={[
    { ...field('amount', 'Số tiền đã chuyển', 'number'), value: String(maximum), min: '1', step: '1' },
    field('reference', 'Mã giao dịch ngân hàng'),
    field('transferredAt', 'Thời gian chuyển khoản (giờ Việt Nam)', 'datetime-local'),
    field('proof', 'Ảnh chứng từ', 'file'),
  ]} submit={async values => {
    if (!(values.proof instanceof File) || !values.proof.size) throw new Error('Vui lòng chọn ảnh chứng từ.')
    if (Number(values.amount) > maximum) throw new Error('Số tiền vượt quá số cần thanh toán.')
    key.current ??= crypto.randomUUID()
    const body = new FormData()
    body.append('requestKey', key.current)
    body.append('amount', String(values.amount))
    body.append('reference', String(values.reference))
    body.append('transferredAt', String(values.transferredAt) + ':00+07:00')
    body.append('transferNote', transferNote)
    body.append('proof', values.proof)
    const response = await fetch('/api/invoices/' + invoiceId + '/transfer-proof', {
      method: 'POST', headers: { 'X-RentFlow-Web': '1' }, body,
    })
    if (!response.ok) {
      const error = await response.json().catch(() => null)
      throw new Error([error?.message ?? 'Không gửi được chứng từ.'].flat().join(' · '))
    }
    key.current = undefined
    await onSaved()
  }} />
}
