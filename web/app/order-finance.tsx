'use client'

import { useEffect, useState } from 'react'
import { Action, api, field, select, vnd } from './shared'
import { VietQrBox } from './vietqr'

const states: Record<string, string> = { WAITING: 'Chờ thanh toán', REPORTED: 'Chờ đối soát',
  CONFIRMED: 'Đã xác nhận', APPLIED: 'Đã chuyển sang hợp đồng', EXPIRED: 'Hết hạn', REFUND_DUE: 'Cần hoàn tiền', REFUNDED: 'Đã ghi nhận hoàn tiền' }
const methods: [string, string][] = [['TRANSFER', 'Chuyển khoản'], ['CASH', 'Tiền mặt']]
type Deposit = { reference: string; amount: string; status: string; method: string | null }
type Details = { deposit: Deposit | null; holdUntil: string | null; bank?: { bankBin: string; bankAccountNo: string; bankAccountName: string } }
const amountField = (key: string, label: string, value?: string) => ({ ...field(key, label, 'number'), step: '1', value })

function DepositActions({ path, deposit, refresh }: { path: string; deposit: Deposit; refresh: () => Promise<void> }) {
  const refund = deposit.status === 'REFUND_DUE'
  if (!['WAITING', 'REPORTED', 'EXPIRED', 'REFUND_DUE'].includes(deposit.status)) return null
  return <Action title={refund ? 'Ghi nhận hoàn cọc đã thực hiện' : 'Đối soát tiền thực nhận'}
    fields={[amountField('received', 'Số tiền đã đối soát', deposit.amount),
      ...(!refund ? [{ ...select('method', 'Phương thức', methods), value: deposit.method ?? 'TRANSFER' }] : []),
      field('evidence', refund ? 'Tham chiếu chứng từ hoàn' : 'Tham chiếu sao kê hoặc phiếu thu')]}
    submit={async values => { await api(path + (refund ? '/refund' : '/confirm'), '', values); await refresh() }} />
}

export function BookingDeposit({ bookingId, role, status }: { bookingId: string; role: string; status: string }) {
  const path = 'order-finance/' + bookingId + '/deposit'
  const [details, setDetails] = useState<Details>()
  const [error, setError] = useState('')
  async function refresh() { setDetails(await api<Details>(path)) }
  const deposit = details?.deposit
  return <section>
    {!details && <button className="ghost" onClick={() => void refresh().catch(failure => setError(failure.message))}>Xem tiền cọc đặt phòng</button>}
    {error && <p role="alert">{error}</p>}
    {details?.holdUntil && <p>Hạn giữ phòng {new Date(details.holdUntil).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>}
    {details && !deposit && <p>Chưa có yêu cầu cọc.</p>}
    {details && !deposit && role === 'OWNER' && !!details.holdUntil && new Date(details.holdUntil).getTime() > Date.now() && ['APPROVED', 'CONFIRMED'].includes(status) &&
      <Action title="Lập yêu cầu cọc" fields={[amountField('amount', 'Số tiền cọc (VNĐ)')]}
        submit={async values => { await api(path, '', values); await refresh() }} />}
    {deposit && <>
      <p><strong>{vnd(deposit.amount)}</strong> · {deposit.reference} · {states[deposit.status]}</p>
      {role === 'RENTER' && ['WAITING', 'REPORTED'].includes(deposit.status) && <>
        {details?.bank?.bankBin && details.bank.bankAccountNo && <VietQrBox {...details.bank} amount={Number(deposit.amount)}
          reference={deposit.reference} roomCode="đặt phòng" billingPeriod="" />}
        <Action title="Báo đã gửi tiền cọc" fields={[select('method', 'Phương thức', methods), field('evidence', 'Tham chiếu giao dịch')]}
          submit={async values => { await api(path + '/report', '', values); await refresh() }} />
      </>}
      {role === 'OWNER' && <DepositActions path={path} deposit={deposit} refresh={refresh} />}
    </>}
  </section>
}

type QueueRow = Deposit & { bookingId: string; booking: { room: { roomCode: string; property: { name: string } } } }
export function DepositQueue() {
  const [rows, setRows] = useState<QueueRow[]>()
  const [error, setError] = useState('')
  async function refresh() { setRows(await api<QueueRow[]>('order-finance/deposits')) }
  useEffect(() => { void refresh().catch(failure => setError(failure.message)) }, [])
  return <section className="card"><h2>Đối soát cọc đặt phòng</h2>
    {error ? <p role="alert">{error}</p> : !rows ? <p role="status">Đang tải…</p> : !rows.length && <p>Không có khoản cần đối soát.</p>}
    {rows?.map(row => <article className="card" key={row.bookingId}>
      <p>{row.booking.room.property.name} · {row.booking.room.roomCode} · {row.reference} · {vnd(row.amount)} · {states[row.status]}</p>
      <DepositActions path={'order-finance/' + row.bookingId + '/deposit'} deposit={row} refresh={refresh} />
    </article>)}
  </section>
}

const categories: [string, string][] = [['UTILITIES', 'Điện nước'], ['INTERNET', 'Internet'], ['MAINTENANCE', 'Bảo trì'],
  ['REPAIR', 'Sửa chữa'], ['PAYROLL', 'Lương'], ['CLEANING', 'Vệ sinh'], ['EQUIPMENT', 'Thiết bị'], ['OTHER', 'Khác']]
type ExpenseReport = { income: string; cost: string; profit: string; count: number;
  rows: { id: string; occurredOn: string; amount: string; description: string; evidence: string; property: { name: string } }[] }
export function ExpenseLedger({ properties }: { properties: { id: string; name: string }[] }) {
  const [property, setProperty] = useState('')
  const [month, setMonth] = useState(() => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(new Date()))
  const [page, setPage] = useState(1)
  const [revision, reload] = useState(0)
  const [report, setReport] = useState<ExpenseReport>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setReport(undefined); setError('')
    if (!month) return
    const query = new URLSearchParams({ month, page: String(page) })
    if (property) query.set('propertyId', property)
    void api<ExpenseReport>('order-finance/expenses?' + query.toString()).then(data => { if (active) setReport(data) })
      .catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [property, month, page, revision])
  return <section className="card"><h2>Sổ chi phí và lợi nhuận quản trị</h2>
    <label>Khu trọ <select value={property} onChange={event => { setProperty(event.target.value); setPage(1) }}>
      <option value="">Tất cả khu trọ được phép</option>{properties.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select></label>
    <label> Tháng <input type="month" value={month} onChange={event => { setMonth(event.target.value); setPage(1) }} /></label>
    {error ? <p role="alert">{error}</p> : !report && <p role="status">{month ? 'Đang tải…' : 'Chọn tháng để xem số liệu.'}</p>}
    {report && <>
      <p>Thực nhận {vnd(report.income)} · Chi phí {vnd(report.cost)} · <strong>Lợi nhuận theo dòng tiền {vnd(report.profit)}</strong></p>
      {report.rows.length ? <ul>{report.rows.map(row => <li key={row.id}>{row.property.name} · {row.occurredOn.slice(0, 10)} · {row.description} · {vnd(row.amount)} · {row.evidence}</li>)}</ul> : <p>Chưa ghi chi phí trong kỳ.</p>}
      <button className="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>Trước</button>
      <button className="ghost" disabled={page * 20 >= report.count} onClick={() => setPage(page + 1)}>Sau</button>
    </>}
    {!!properties.length && <Action title="Ghi chi phí đã phát sinh" fields={[
      select('propertyId', 'Khu trọ', properties.map(row => [row.id, row.name])), select('category', 'Loại chi phí', categories),
      amountField('amount', 'Số tiền (VNĐ)'), field('occurredOn', 'Ngày phát sinh', 'date'),
      field('description', 'Nội dung'), field('evidence', 'Tham chiếu chứng từ'),
    ]} submit={async values => { await api('order-finance/expenses', '', values); setPage(1); reload(value => value + 1) }} />}
  </section>
}
