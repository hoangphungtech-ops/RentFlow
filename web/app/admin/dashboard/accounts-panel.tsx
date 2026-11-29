'use client'

import { useEffect, useState } from 'react'
import { Action, api, select } from '../../shared'

type Account = { id: string; fullName: string; email: string; role: string; lockedAt: string | null }
type AccountPage = { total: number; size: number; rows: Account[] }
const roles = [['OWNER', 'Chủ trọ'], ['MANAGER', 'Quản lý'], ['STAFF', 'Nhân viên'], ['ACCOUNTANT', 'Kế toán'], ['RENTER', 'Người thuê'], ['ADMIN', 'Quản trị']]

export function AdminAccounts({ onChange }: { onChange: () => Promise<void> }) {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<AccountPage>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  useEffect(() => {
    let active = true
    const params = new URLSearchParams({ page: String(page) })
    if (search) params.set('search', search)
    if (role) params.set('role', role)
    if (status) params.set('status', status)
    setError('')
    setData(undefined)
    void api<AccountPage>('workspace/admin/accounts?' + params.toString()).then(result => {
      if (!active) return
      if (page > Math.max(1, Math.ceil(result.total / result.size))) setPage(page - 1)
      else setData(result)
    }).catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [search, role, status, page, revision])
  async function update(path: string, values: Record<string, unknown>) {
    await api(path, '', values)
    setRevision(value => value + 1)
    await onChange()
  }
  return <section className="card">
    <form className="property-filters" onSubmit={event => { event.preventDefault(); setSearch(query.trim()); setPage(1) }}>
      <label>Tìm tài khoản<input value={query} maxLength={150} onChange={event => setQuery(event.target.value)} /></label>
      <label>Vai trò<select value={role} onChange={event => { setRole(event.target.value); setPage(1) }}>
        <option value="">Tất cả</option>{roles.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select></label>
      <label>Trạng thái<select value={status} onChange={event => { setStatus(event.target.value); setPage(1) }}>
        <option value="">Tất cả</option><option value="active">Hoạt động</option><option value="locked">Đã khóa</option>
      </select></label>
      <button>Tìm</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Đang tải tài khoản…</p>}
    {data && !data.rows.length && <p>Không tìm thấy tài khoản.</p>}
    {data?.rows.map(user => <article className="card" key={user.id}>
      <h2>{user.fullName}</h2><p>{user.email} · {roles.find(([code]) => code === user.role)?.[1]} · {user.lockedAt ? 'Đã khóa' : 'Hoạt động'}</p>
      {user.role !== 'ADMIN' && <button disabled={Boolean(busy)} onClick={async () => {
        if (!window.confirm((user.lockedAt ? 'Mở khóa ' : 'Khóa và thu hồi phiên của ') + user.fullName + '?')) return
        setBusy(user.id)
        try { await update('v10/admin/users/' + user.id, { locked: !user.lockedAt }) }
        catch (failure) { setError((failure as Error).message) }
        finally { setBusy('') }
      }}>{user.lockedAt ? 'Mở khóa' : 'Khóa'}</button>}
      {['MANAGER', 'STAFF', 'ACCOUNTANT'].includes(user.role) && <Action title="Cập nhật vai trò vận hành"
        fields={[{ ...select('role', 'Vai trò mới', [['MANAGER', 'Quản lý'], ['STAFF', 'Nhân viên'], ['ACCOUNTANT', 'Kế toán']]), value: user.role }]}
        submit={async value => { if (window.confirm('Đổi vai trò và thu hồi phiên hiện tại?')) await update('v10/admin/users/' + user.id + '/role', value) }} />}
    </article>)}
    {data && <nav aria-label="Phân trang tài khoản">
      <button className="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>Trước</button>
      <span>Trang {page} · {data.total} tài khoản</span>
      <button className="ghost" disabled={page * data.size >= data.total} onClick={() => setPage(page + 1)}>Sau</button>
    </nav>}
  </section>
}
