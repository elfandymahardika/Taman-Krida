/** Ringkasan dari GET /api/ai/stats. */
export type AiStats = {
  days: number
  total: number
  answered: number
  refused: number
  failed: number
  avgLatencyMs: number
  withPii: number
  injections: number
  withLinks: number
  tokens: number
  topics: { topic: string; count: number }[]
  daily: { day: string; count: number }[]
}

/** Satu pertanyaan Tanya Krida dari GET /api/ai/logs (pertanyaan sudah disamarkan, tanpa identitas pengunjung). */
export type AiLog = {
  id: number
  question: string
  answer: string | null
  status: 'dijawab' | 'ditolak' | 'gagal'
  topic: string
  tools: string[]
  piiMasked: number
  injectionFlag: boolean
  linkCount: number
  model: string | null
  rounds: number | null
  tokens: number
  latencyMs: number
  error: string | null
  requestId: string | null
  createdAt: string
}

export const TOPIC_LABEL: Record<string, string> = {
  acara: 'Acara & tiket',
  sewa: 'Sewa gedung',
  komunitas: 'Komunitas',
  layanan: 'Layanan & kontak',
  budaya: 'Edukasi budaya',
  umum: 'Umum / di luar topik',
}

export const TOOL_LABEL: Record<string, string> = {
  cari_acara: 'Cari acara',
  info_fasilitas: 'Info fasilitas',
  cek_jadwal_sewa: 'Cek jadwal sewa',
  cari_komunitas: 'Cari komunitas',
  info_layanan: 'Info layanan',
  materi_budaya: 'Materi budaya',
}

export const STATUS_LABEL: Record<AiLog['status'], string> = { dijawab: 'Dijawab', ditolak: 'Ditolak', gagal: 'Gagal' }

export const seconds = (ms: number) => `${(ms / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} dtk`
