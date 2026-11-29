'use client'

import { Card } from '@/components/ui'
import { shortDate } from '@/data/format'
import { TOPIC_LABEL } from './dataai'
import type { AiStats } from './dataai'

/** Pertanyaan per hari (tanggal WIB): batang sederhana, angka tampil saat disorot (title). */
export function GrafikHarian({ stats }: { stats?: AiStats }) {
  const days = stats?.daily ?? []
  const max = Math.max(1, ...days.map((d) => d.count))
  return (
    <Card title="Pertanyaan per hari" subtitle={stats ? `${stats.days} hari terakhir · tanggal WIB` : 'Memuat…'}>
      <div className="ai-daily" role="img" aria-label="Grafik jumlah pertanyaan Tanya Krida per hari">
        {days.map((d) => (
          <div key={d.day} className="ai-daily__col" title={`${shortDate(d.day)}: ${d.count} pertanyaan`}>
            <span className="ai-daily__value">{d.count || ''}</span>
            <div className="ai-daily__bar" style={{ height: `${(d.count / max) * 100}%` }} />
          </div>
        ))}
      </div>
      {days.length > 0 && (
        <div className="ai-daily__axis">
          <span>{shortDate(days[0].day, false)}</span>
          <span>{shortDate(days[days.length - 1].day, false)}</span>
        </div>
      )}
    </Card>
  )
}

/** Sebaran topik hasil klasifikasi AI (dari alat yang dipakai Tanya Krida). */
export function GrafikTopik({ stats }: { stats?: AiStats }) {
  const topics = stats?.topics ?? []
  const total = topics.reduce((s, t) => s + t.count, 0)
  return (
    <Card title="Topik pertanyaan" subtitle="Diklasifikasikan dari data yang diambil AI untuk menjawab.">
      {!topics.length ? (
        <p className="ai-empty">{stats ? 'Belum ada pertanyaan pada periode ini.' : 'Memuat…'}</p>
      ) : (
        <ul className="ai-topics">
          {topics.map((t) => {
            const pct = Math.round((t.count / total) * 100)
            return (
              <li key={t.topic}>
                <div className="ai-topics__label">
                  <span>{TOPIC_LABEL[t.topic] ?? t.topic}</span>
                  <span>
                    {t.count} · {pct}%
                  </span>
                </div>
                <div className="ai-topics__track">
                  <div className="ai-topics__bar" style={{ width: `${pct}%` }} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
