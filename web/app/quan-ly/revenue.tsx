'use client'

import { useEffect, useState } from 'react'
import { api, vnd } from '../shared'

type Month = { month: string; accrued: number; received: number; outstanding: number }
type Report = { year: number; months: Month[]; totals: Omit<Month, 'month'> }

export function RevenueReport() {
  const initialYear = new Date().getFullYear()
  const [year, setYear] = useState(initialYear)
  const [range, setRange] = useState('year')
  const [fromMonth, setFromMonth] = useState('01')
  const [toMonth, setToMonth] = useState('12')
  const [report, setReport] = useState<Report>()
  const [selected, setSelected] = useState<string>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api<Report>('reports/revenue?year=' + year).then(value => { if (active) { setReport(value); setError('') } })
      .catch(failure => { if (active) setError((failure as Error).message) })
    return () => { active = false }
  }, [year])
  const max = Math.max(1, ...(report?.months.map(month => month.accrued) ?? []))
  const detail = report?.months.find(month => month.month === selected)
  const endMonth = year === initialYear ? new Date().getMonth() + 1 : 12
  const startMonth = range === '1' ? endMonth : range === '3' ? Math.max(1, endMonth - 2) : range === '6' ? Math.max(1, endMonth - 5) : range === 'custom' ? Number(fromMonth) : 1
  const rangeEnd = range === 'custom' ? Number(toMonth) : range === 'year' ? 12 : endMonth
  const rangeMonths = (report?.months ?? []).filter(row => Number(row.month) >= startMonth && Number(row.month) <= rangeEnd)
  const rangeTotals = rangeMonths.reduce((total, row) => ({ accrued: total.accrued + row.accrued, received: total.received + row.received, outstanding: total.outstanding + row.outstanding }), { accrued: 0, received: 0, outstanding: 0 })
  const monthOptions = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'))
  return <section className="card">
    <h2>Báo cáo doanh thu</h2>
    <label>Năm <select aria-label="Năm báo cáo" value={year} onChange={event => setYear(Number(event.target.value))}>{Array.from({ length: 7 }, (_, index) => initialYear - 3 + index).map(value => <option key={value}>{value}</option>)}</select></label>
    <label>Khoảng thời gian <select aria-label="Khoảng thời gian doanh thu" value={range} onChange={event => setRange(event.target.value)}>
      <option value="1">Một tháng</option><option value="3">Ba tháng gần nhất</option><option value="6">Sáu tháng gần nhất</option><option value="custom">Tùy chọn</option><option value="year">Cả năm</option>
    </select></label>
    {range === 'custom' && <div className="revenue-range"><label>Từ tháng <select aria-label="Từ tháng" value={fromMonth} onChange={event => setFromMonth(event.target.value)}>{monthOptions.map(month => <option key={month}>{month}</option>)}</select></label>
      <label>Đến tháng <select aria-label="Đến tháng" value={toMonth} onChange={event => setToMonth(event.target.value)}>{monthOptions.map(month => <option key={month}>{month}</option>)}</select></label></div>}
    {error && <p role="alert">{error}</p>}
    {report && <>
      <h3>Doanh thu theo khoảng thời gian</h3>
      <p>Phát sinh {vnd(rangeTotals.accrued)} · Đã thu {vnd(rangeTotals.received)} · Chưa thu {vnd(rangeTotals.outstanding)}</p>
      <h3>Doanh thu cả năm {year}</h3>
      <p>Phát sinh {vnd(report.totals.accrued)} · Đã thu {vnd(report.totals.received)} · Chưa thu {vnd(report.totals.outstanding)}</p>
      <div className="revenue-chart" role="list" aria-label={'Doanh thu theo tháng năm ' + year}>
        {report.months.map(row => <button type="button" role="listitem" className="revenue-month" key={row.month} title={`${row.month}/${year} · Phát sinh ${vnd(row.accrued)} · Đã thu ${vnd(row.received)} · Chưa thu ${vnd(row.outstanding)}`} onClick={() => setSelected(row.month)} aria-pressed={selected === row.month}>
          <span className="revenue-bars"><i className="revenue-accrued" style={{ height: `${Math.max(2, row.accrued / max * 100)}%` }} /><i className="revenue-received" style={{ height: `${Math.max(2, row.received / max * 100)}%` }} /></span>
          <span>{row.month}</span>
        </button>)}
      </div>
      <p><span className="revenue-key revenue-accrued" /> Phát sinh · <span className="revenue-key revenue-received" /> Đã thu</p>
      {detail && <p role="status">Tháng {detail.month}/{year}: phát sinh {vnd(detail.accrued)}, đã thu {vnd(detail.received)}, chưa thu {vnd(detail.outstanding)}.</p>}
      <div className="table-wrap"><table className="revenue-table"><thead><tr><th>Tháng</th><th>Doanh thu phát sinh</th><th>Đã thu</th><th>Chưa thu</th></tr></thead><tbody>
        {report.months.map(row => <tr key={row.month}><th>{row.month}/{year}</th><td>{vnd(row.accrued)}</td><td>{vnd(row.received)}</td><td>{vnd(row.outstanding)}</td></tr>)}
        <tr><th>Tổng năm</th><td>{vnd(report.totals.accrued)}</td><td>{vnd(report.totals.received)}</td><td>{vnd(report.totals.outstanding)}</td></tr>
      </tbody></table></div>
    </>}
  </section>
}
