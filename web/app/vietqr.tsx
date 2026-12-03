'use client'
import { useMemo, useState } from 'react'
import QRCode from 'qrcode'

export const VIETQR_BANKS: [string, string][] = [
  ['970422', 'MBBank (970422)'],
  ['970436', 'Vietcombank (970436)'],
  ['970407', 'Techcombank (970407)'],
  ['970418', 'BIDV (970418)'],
  ['970415', 'VietinBank (970415)'],
  ['970416', 'ACB (970416)'],
  ['970432', 'VPBank (970432)'],
  ['970423', 'TPBank (970423)'],
  ['970403', 'Sacombank (970403)'],
  ['970405', 'Agribank (970405)'],
  ['970441', 'VIB (970441)'],
  ['970437', 'HDBank (970437)'],
  ['970448', 'OCB (970448)'],
  ['970426', 'MSB (970426)'],
]

const bankNames = new Map(VIETQR_BANKS)

export type InvoiceVietQr = {
  bankBin: string | null
  bankAccountNo: string | null
  bankAccountName: string | null
  bankNameVerified: boolean | null
  amount: number
  transferNote: string
  payload: string | null
}

export function VietQrBox({ payment, roomCode, billingPeriod }: {
  payment: InvoiceVietQr
  roomCode: string
  billingPeriod: string
}) {
  const [copied, setCopied] = useState('')
  const { bankBin, bankAccountNo, bankAccountName, bankNameVerified, amount, transferNote, payload } = payment
  const moneyText = new Intl.NumberFormat('vi-VN').format(Math.round(amount)) + ' đ'

  const qrSvg = useMemo(() => {
    if (!payload) return null
    try {
      const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' })
      const size = qr.modules.size
      const margin = 4
      const parts: string[] = []
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (qr.modules.get(r, c)) {
            parts.push(`M${c + margin} ${r + margin}h1v1h-1z`)
          }
        }
      }
      return { total: size + margin * 2, path: parts.join('') }
    } catch {
      return null
    }
  }, [payload])

  async function copyText(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(label)
      setTimeout(() => setCopied(''), 2000)
    } catch {
      setCopied('')
    }
  }

  if (!bankBin || !bankAccountNo) {
    return (
      <div className="vietqr-box">
        <p className="vietqr-empty">
          Chưa cấu hình tài khoản ngân hàng VietQR cho khu trọ này (Chủ trọ thiết lập tại mục <strong>Khu trọ &amp; phòng → Cài đặt VietQR nhận tiền</strong>).
        </p>
      </div>
    )
  }

  return (
    <div className="vietqr-box">
      <div className="vietqr-qr">
        {qrSvg ? (
          <svg
            viewBox={`0 0 ${qrSvg.total} ${qrSvg.total}`}
            width={180}
            height={180}
            role="img"
            aria-label={`Mã VietQR hóa đơn phòng ${roomCode} kỳ ${billingPeriod}`}
            shapeRendering="crispEdges"
          >
            <rect width={qrSvg.total} height={qrSvg.total} fill="#ffffff" />
            <path d={qrSvg.path} fill="#000000" />
          </svg>
        ) : (
          <p>Không tạo được mã QR.</p>
        )}
      </div>
      <div className="vietqr-info" aria-label="Thông tin người nhận và số tiền">
        <h4>Chuyển khoản nhanh VietQR (NAPAS 247)</h4>
        <p><strong>Ngân hàng:</strong> {bankNames.get(bankBin) ?? bankBin}</p>
        <p>
          <strong>Số tài khoản:</strong> <code>{bankAccountNo}</code>{' '}
          <button type="button" className="ghost no-print" onClick={() => copyText('STK', bankAccountNo)}>
            {copied === 'STK' ? 'Đã chép' : 'Chép STK'}
          </button>
        </p>
        {bankAccountName && <p><strong>Chủ tài khoản:</strong> {bankAccountName}{bankNameVerified === false && ' (chưa xác minh tên ngân hàng)'}</p>}
        <p className="vietqr-amount"><strong>Số tiền cần chuyển:</strong> <strong>{moneyText}</strong>{' '}
          <button type="button" className="ghost no-print" onClick={() => copyText('AMOUNT', String(amount))}>
            {copied === 'AMOUNT' ? 'Đã chép' : 'Chép số tiền'}
          </button>
        </p>
        <p>
          <strong>Nội dung CK:</strong> <code>{transferNote}</code>{' '}
          <button type="button" className="ghost no-print" onClick={() => copyText('ND', transferNote)}>
            {copied === 'ND' ? 'Đã chép' : 'Chép nội dung'}
          </button>
        </p>
        {payload && qrSvg && <button type="button" className="ghost no-print" onClick={async () => {
              const link = document.createElement('a')
          link.href = await QRCode.toDataURL(payload, { width: 600, margin: 4 })
          link.download = 'vietqr-' + transferNote + '.png'
          link.click()
        }}>Tải ảnh QR</button>}
        <p className="vietqr-hint no-print">Kiểm tra người nhận trong ứng dụng ngân hàng trước khi chuyển. Sau đó gửi chứng từ để đối soát.</p>

      </div>
    </div>
  )
}