'use client'

import { useState } from 'react'
import { Badge, Card, Cell, DataTable, ErrorBanner, Filters, Metrics, PageFooter, PageHeader, TableFoot } from '@/components/ui'
import { type Paginated, useDebouncedValue, useQuery, withQuery } from '@/lib/api'
import { wibDateTime } from '@/data/format'

/** Satu baris dari GET /api/audit-logs. */
type AuditLog = {
  id: number
  source: 'dashboard' | 'mobile'
  actorType: 'staf' | 'pengunjung' | 'anonim'
  actorId: number | null
  actor: string
  action: string
  path: string
  statusCode: number
  ip: string | null
  requestId: string | null
  durationMs: number
  createdAt: string
}

const PAGE_SIZE = 15
const ALL_SOURCE = 'Semua sumber'
const ALL_RESULT = 'Semua hasil'
const SOURCES: Record<string, string> = { 'Dashboard web': 'dashboard', 'Aplikasi mobile': 'mobile' }
const RESULTS: Record<string, string> = { Berhasil: 'sukses', 'Akses ditolak (401/403)': 'ditolak', 'Gagal (4xx/5xx)': 'gagal' }
const ACTOR_LABEL = { staf: 'Staf', pengunjung: 'Pengunjung', anonim: 'Belum login' }
const NONE: AuditLog[] = []

const tone = (code: number) => (code < 400 ? 'success' : code === 401 || code === 403 ? 'warning' : 'neutral')

/**
 * Log audit kedua API (tabel audit_logs): perubahan data, login/logout, dan akses berkas sensitif dari dashboard
 * maupun aplikasi mobile. Body permintaan tidak disimpan. Request ID sama dengan log server untuk penelusuran.
 */
export default function LogAudit() {
  const [query, setQuery] = useState('')
  const [source, setSource] = useState(ALL_SOURCE)
  const [result, setResult] = useState(ALL_RESULT)
  const [page, setPage] = useState(0)
  const q = useDebouncedValue(query.trim())

  const listQ = useQuery<Paginated<AuditLog>>(
    withQuery('/audit-logs', { page: page + 1, limit: PAGE_SIZE, q, source: SOURCES[source], result: RESULTS[result] }),
    { keepPrevious: true, refreshInterval: 30_000 },
  )
  const stats = useQuery<{ total: number; dashboard: number; mobile: number; denied: number; failedLogins: number }>('/audit-logs/stats', {
    refreshInterval: 30_000,
  }).data
  const rows = listQ.data?.data ?? NONE
  const pagination = listQ.data?.pagination
  const from = pagination?.total ? (pagination.page - 1) * pagination.limit + 1 : 0

  const filter = (fn: (v: string) => void) => (v: string) => {
    fn(v)
    setPage(0)
  }

  return (
    <>
      <PageHeader
        title="Log audit"
        subtitle="Jejak setiap perubahan data, login/logout, dan pembukaan berkas sensitif dari dashboard web maupun aplikasi mobile. Isi formulir (kata sandi, data pribadi) tidak ikut disimpan."
      />
      <ErrorBanner error={listQ.error} onRetry={listQ.reload} />
      <Metrics
        items={[
          { label: 'Aktivitas 24 jam', value: stats?.total ?? '—', hint: 'tercatat di kedua API' },
          { label: 'Dari aplikasi mobile', value: stats?.mobile ?? '—', hint: `${stats?.dashboard ?? '—'} dari dashboard web` },
          { label: 'Akses ditolak', value: stats?.denied ?? '—', hint: '401/403 dalam 24 jam' },
          { label: 'Login gagal', value: stats?.failedLogins ?? '—', hint: 'dashboard & aplikasi, 24 jam' },
        ]}
      />
      <Filters
        search={{ placeholder: 'Cari pelaku, path, IP, atau request ID...', value: query, onChange: filter(setQuery) }}
        selects={[
          { label: 'Sumber', value: source, onChange: filter(setSource), options: [ALL_SOURCE, ...Object.keys(SOURCES)] },
          { label: 'Hasil', value: result, onChange: filter(setResult), options: [ALL_RESULT, ...Object.keys(RESULTS)] },
        ]}
      />
      <Card title="Jejak aktivitas" subtitle="Terbaru di atas. Diperbarui otomatis tiap 30 detik.">
        <DataTable<AuditLog>
          columns={[
            { label: 'Waktu', width: 190, render: (r) => <Cell main={wibDateTime(r.createdAt)} sub={`${r.durationMs} ms`} /> },
            {
              label: 'Pelaku',
              width: 230,
              render: (r) => <Cell main={r.actor} sub={`${ACTOR_LABEL[r.actorType]} · ${r.source === 'mobile' ? 'Aplikasi mobile' : 'Dashboard web'}`} />,
            },
            { label: 'Aksi', width: 320, render: (r) => <Cell main={`${r.action} ${r.path}`} sub={r.requestId ? `Request ID ${r.requestId}` : undefined} /> },
            { label: 'IP', width: 130, render: (r) => <p>{r.ip ?? '—'}</p> },
            { label: 'Hasil', width: 90, render: (r) => <Badge tone={tone(r.statusCode)}>{r.statusCode}</Badge> },
          ]}
          rows={rows}
          getKey={(r) => String(r.id)}
          footer={
            <TableFoot page={page} pages={pagination?.totalPages ?? 1} onPage={setPage}>
              {!pagination
                ? 'Memuat log…'
                : pagination.total
                  ? `Menampilkan ${from}–${from + rows.length - 1} dari ${pagination.total} catatan`
                  : 'Belum ada catatan untuk filter ini.'}
            </TableFoot>
          }
        />
      </Card>
      <PageFooter />
    </>
  )
}
