'use client'

import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { vnd } from './shared'

function tlv(id: string, value: string) { return id + String(value.length).padStart(2, '0') + value }
function crc16(text: string) {
  let crc = 0xffff
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1
    crc &= 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}
function vietQr(bin: string, account: string, amount: number, memo: string) {
  const bankAccount = tlv('00', 'A000000727') + tlv('01', tlv('00', '0006' + bin) + tlv('01', account)) + tlv('02', 'QRIBFTTA')
  const extra = tlv('08', memo.slice(0, 25))
  const payload = tlv('00', '01') + tlv('01', '12') + tlv('38', bankAccount) + tlv('53', '704') + tlv('54', String(Math.max(0, Math.floor(amount)))) + tlv('58', 'VN') + tlv('62', extra) + '6304'
  return payload + crc16(payload)
}

export function PaymentQr({ bin, account, accountName, amount, invoiceId }: { bin: string | null; account: string | null; accountName: string | null; amount: number; invoiceId: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!bin || !account || !accountName || amount <= 0) { setSrc(''); return }
    const memo = 'RF' + invoiceId.replaceAll('-', '').slice(0, 20)
    let active = true
    QRCode.toDataURL(vietQr(bin, account, amount, memo), { errorCorrectionLevel: 'M', margin: 2, width: 240 })
      .then(value => { if (active) setSrc(value) }).catch(() => { if (active) setSrc('') })
    return () => { active = false }
  }, [bin, account, accountName, amount, invoiceId])
  if (!src) return null
  return <aside className="payment-qr card">
    <h4>QR chuyển khoản · {vnd(amount)}</h4>
    <img src={src} width="240" height="240" alt="Mã VietQR chứa thông tin tài khoản và số tiền hóa đơn" />
    <p>{accountName} · {account}</p><p>Nội dung: RF{invoiceId.replaceAll('-', '').slice(0, 20)}</p>
    <p>Demo chỉ ghi nhận khoản chờ xác nhận. Không tự động xác minh giao dịch; chủ trọ xác nhận thủ công sau khi đối chiếu.</p>
  </aside>
}
