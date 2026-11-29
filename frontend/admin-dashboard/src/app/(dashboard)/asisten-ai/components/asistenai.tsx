'use client'

import { useState } from 'react'
import { Badge, Card, Cell, DataTable, ErrorBanner, Filters, Metrics, Note, PageFooter, PageHeader, TableFoot, Tabs } from '@/components/ui'
import { useOverlay } from '@/components/overlay'
import { type Paginated, useDebouncedValue, useQuery, withQuery } from '@/lib/api'
import { wibDateTime } from '@/data/format'
import { GrafikHarian, GrafikTopik } from './grafikai'
import { STATUS_LABEL, TOOL_LABEL, TOPIC_LABEL, seconds } from './dataai'
import type { AiLog, AiStats } from './dataai'

const PAGE_SIZE = 10
const ALL_STATUS = 'Semua status'
const ALL_TOPIC = 'Semua topik'
const ALL_FLAG = 'Semua penanda'
const FLAGS: Record<string, string> = { 'Data pribadi disamarkan': 'pii', 'Indikasi prompt injection': 'injection' }
const PERIODS = ['7 hari', '30 hari', '90 hari'] as const
const NONE: AiLog[] = []

const STATUS_TONE = { dijawab: 'success', ditolak: 'warning', gagal: 'neutral' } as const
const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '—')

/**
 * Analitik Tanya Krida: hasil pemrosesan AI dari aplikasi mobile (tabel ai_chat_logs).
 * Pertanyaan tersimpan setelah data pribadi disamarkan dan tanpa identitas pengunjung.
 */
export default function AsistenAi() {
  const overlay = useOverlay()
  const [period, setPeriod] = useState<string>('30 hari')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState(ALL_STATUS)
  const [topic, setTopic] = useState(ALL_TOPIC)
  const [flag, setFlag] = useState(ALL_FLAG)
  const [page, setPage] = useState(0)
  const q = useDebouncedValue(query.trim())

  const statsQ = useQuery<AiStats>(`/ai/stats?days=${parseInt(period)}`, { keepPrevious: true, refreshInterval: 30_000 })
  const stats = statsQ.data
  const topicKey = Object.entries(TOPIC_LABEL).find(([, label]) => label === topic)?.[0]
  const statusKey = Object.entries(STATUS_LABEL).find(([, label]) => label === status)?.[0]
  const listQ = useQuery<Paginated<AiLog>>(
    withQuery('/ai/logs', { page: page + 1, limit: PAGE_SIZE, q, status: statusKey, topic: topicKey, flag: FLAGS[flag] }),
    { keepPrevious: true },
  )
  const rows = listQ.data?.data ?? NONE
  const pagination = listQ.data?.pagination
  const from = pagination?.total ? (pagination.page - 1) * pagination.limit + 1 : 0

  const filter = (fn: (v: string) => void) => (v: string) => {
    fn(v)
    setPage(0)
  }

  const showDetail = (log: AiLog) =>
    overlay.showDetail({
      title: 'Rincian pertanyaan',
      subtitle: `${wibDateTime(log.createdAt)} · ${STATUS_LABEL[log.status]}`,
      rows: [
        ['Pertanyaan (tersamar)', log.question],
        ['Jawaban AI', log.answer ?? '—'],
        ['Topik', TOPIC_LABEL[log.topic] ?? log.topic],
        ['Data yang diambil AI', log.tools.length ? log.tools.map((t) => TOOL_LABEL[t] ?? t).join(', ') : 'Tidak ada (tanpa alat)'],
        ['Data pribadi disamarkan', log.piiMasked ? `${log.piiMasked} data` : 'Tidak ada'],
        ['Indikasi prompt injection', log.injectionFlag ? 'Ya — ditolak tanpa memanggil AI' : 'Tidak'],
        ['Tombol ke aplikasi', `${log.linkCount} tautan tervalidasi`],
        ['Model · putaran · token', [log.model ?? '—', log.rounds ?? '—', log.tokens || '—'].join(' · ')],
        ['Waktu proses', seconds(log.latencyMs)],
        ...(log.error ? [['Kesalahan', log.error]] : []),
        ['Request ID', log.requestId ?? '—'],
      ],
      cancelLabel: 'Tutup',
    })

  return (
    <>
      <PageHeader
        title="Analitik Tanya Krida"
        subtitle="Hasil pemrosesan AI (Google Gemini) dari asisten Tanya Krida di aplikasi mobile: apa yang ditanyakan pengunjung, topik apa yang paling dicari, dan seberapa baik AI menjawab."
        actions={<Tabs items={PERIODS} value={period} onChange={setPeriod} />}
      />
      <ErrorBanner error={statsQ.error ?? listQ.error} onRetry={() => (statsQ.reload(), listQ.reload())} />
      <Metrics
        items={[
          { label: 'Pertanyaan', value: stats?.total ?? '—', hint: `${period} terakhir` },
          {
            label: 'Dijawab',
            value: stats ? pct(stats.answered, stats.total) : '—',
            hint: stats ? `${stats.answered} dijawab · ${stats.refused} ditolak · ${stats.failed} gagal` : '',
            progress: stats?.total ? Math.round((stats.answered / stats.total) * 100) : 0,
          },
          { label: 'Rata-rata waktu jawab', value: stats ? seconds(stats.avgLatencyMs) : '—', hint: stats ? `${stats.tokens.toLocaleString('id-ID')} token terpakai` : '' },
          {
            label: 'Pengaman AI',
            value: stats ? `${stats.withPii + stats.injections}` : '—',
            hint: stats ? `${stats.withPii} disamarkan · ${stats.injections} injection ditolak` : '',
          },
        ]}
      />
      <div className="split split--half">
        <GrafikHarian stats={stats} />
        <GrafikTopik stats={stats} />
      </div>

      <Note tone="info">
        Sebelum dikirim ke AI, email, nomor HP, NIK, nomor rekening, dan kata sandi di pertanyaan diganti penanda seperti [EMAIL] atau [TELEPON].
        Log ini tidak menyimpan identitas pengunjung. Pertanyaan berpola prompt injection langsung ditolak tanpa memanggil AI.
      </Note>

      <Filters
        search={{ placeholder: 'Cari isi pertanyaan...', value: query, onChange: filter(setQuery) }}
        selects={[
          { label: 'Status', value: status, onChange: filter(setStatus), options: [ALL_STATUS, ...Object.values(STATUS_LABEL)] },
          { label: 'Topik', value: topic, onChange: filter(setTopic), options: [ALL_TOPIC, ...Object.values(TOPIC_LABEL)] },
          { label: 'Penanda', value: flag, onChange: filter(setFlag), options: [ALL_FLAG, ...Object.keys(FLAGS)] },
        ]}
      />
      <Card title="Riwayat pertanyaan" subtitle="Klik baris untuk melihat jawaban AI dan rincian pemrosesannya.">
        <DataTable<AiLog>
          columns={[
            {
              label: 'Pertanyaan',
              width: 360,
              render: (l) => <Cell main={l.question} sub={l.answer ? l.answer.slice(0, 90) + (l.answer.length > 90 ? '…' : '') : (l.error ?? '—')} />,
            },
            { label: 'Topik', width: 150, render: (l) => <p>{TOPIC_LABEL[l.topic] ?? l.topic}</p> },
            {
              label: 'Pengaman',
              width: 170,
              render: (l) => (
                <p>
                  {[l.piiMasked > 0 && `${l.piiMasked} data disamarkan`, l.injectionFlag && 'Prompt injection'].filter(Boolean).join(' · ') || '—'}
                </p>
              ),
            },
            { label: 'Waktu', width: 190, render: (l) => <Cell main={wibDateTime(l.createdAt)} sub={seconds(l.latencyMs)} /> },
            { label: 'Status', width: 100, render: (l) => <Badge tone={STATUS_TONE[l.status]}>{STATUS_LABEL[l.status]}</Badge> },
          ]}
          rows={rows}
          getKey={(l) => String(l.id)}
          onRowClick={showDetail}
          footer={
            <TableFoot page={page} pages={pagination?.totalPages ?? 1} onPage={setPage}>
              {!pagination
                ? 'Memuat riwayat…'
                : pagination.total
                  ? `Menampilkan ${from}–${from + rows.length - 1} dari ${pagination.total} pertanyaan`
                  : 'Belum ada pertanyaan untuk filter ini.'}
            </TableFoot>
          }
        />
      </Card>
      <PageFooter />
    </>
  )
}
