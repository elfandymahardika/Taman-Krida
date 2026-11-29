import pool from '../config/db';

/*
 * Hasil analisis AI Tanya Krida → tabel ai_chat_logs (migration 7_ai_audit_logs di backend dashboard).
 * Pertanyaan disimpan SETELAH data pribadi disamarkan dan tanpa visitor_id, sehingga log tidak bisa dikaitkan
 * ke akun pengunjung. Dibaca dashboard → Analitik Tanya Krida.
 */

export interface AiLogInput {
  question: string;
  answer: string | null;
  status: 'dijawab' | 'ditolak' | 'gagal';
  topic: string;
  tools: string[];
  piiMasked: number;
  injectionFlag: boolean;
  linkCount: number;
  model: string | null;
  rounds: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
  error: string | null;
  requestId: string | null;
}

const clip = (s: string | null, max: number) => (s == null ? null : s.length > max ? `${s.slice(0, max - 1)}…` : s);

export const insertAiLog = async (a: AiLogInput) => {
  await pool.execute(
    `INSERT INTO ai_chat_logs (question, answer, status, topic, tools, pii_masked, injection_flag, link_count, model, rounds,
                               input_tokens, output_tokens, latency_ms, error, request_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      clip(a.question, 500),
      clip(a.answer, 4000),
      a.status,
      a.topic,
      clip([...new Set(a.tools)].join(',') || null, 255),
      Math.min(a.piiMasked, 32767),
      a.injectionFlag,
      Math.min(a.linkCount, 127),
      clip(a.model, 60),
      a.rounds,
      a.inputTokens,
      a.outputTokens,
      a.latencyMs,
      clip(a.error, 255),
      a.requestId,
      new Date(),
    ],
  );
};
