import { RowDataPacket } from 'mysql2';
import pool from '../config/db';
import { iso } from '../lib/format';
import type { SqlValue } from '../lib/http';

/*
 * Hasil analisis AI Tanya Krida (tabel ai_chat_logs). Baris ditulis oleh API mobile
 * (backend/mobile-app/src/models/aiLogModel.ts) setiap pengunjung bertanya; dashboard hanya membaca.
 */

export const AI_STATUSES = ['dijawab', 'ditolak', 'gagal'] as const;
export const AI_TOPICS = ['acara', 'sewa', 'komunitas', 'layanan', 'budaya', 'umum'] as const;

interface AiLogRow extends RowDataPacket {
  id: number;
  question: string;
  answer: string | null;
  status: string;
  topic: string;
  tools: string | null;
  pii_masked: number;
  injection_flag: number;
  link_count: number;
  model: string | null;
  rounds: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  latency_ms: number;
  error: string | null;
  request_id: string | null;
  created_at: string;
}

export const toAiLog = (r: AiLogRow) => ({
  id: Number(r.id),
  question: r.question,
  answer: r.answer,
  status: r.status,
  topic: r.topic,
  tools: r.tools ? r.tools.split(',') : [],
  piiMasked: Number(r.pii_masked),
  injectionFlag: Boolean(r.injection_flag),
  linkCount: Number(r.link_count),
  model: r.model,
  rounds: r.rounds,
  tokens: (r.input_tokens ?? 0) + (r.output_tokens ?? 0),
  latencyMs: r.latency_ms,
  error: r.error,
  requestId: r.request_id,
  createdAt: iso(r.created_at),
});

export const listAiLogs = async (filter: { sql: string; params: SqlValue[] }, limit: number, offset: number) => {
  const [rows] = await pool.execute<AiLogRow[]>(
    `SELECT * FROM ai_chat_logs ${filter.sql} ORDER BY created_at DESC, id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    filter.params,
  );
  const [[{ total }]] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM ai_chat_logs ${filter.sql}`, filter.params);
  return { rows: rows.map(toAiLog), total: Number(total) };
};

/**
 * Ringkasan analitik `days` hari terakhir: jumlah per status, rata-rata waktu proses, data pribadi yang disamarkan,
 * indikasi prompt injection, sebaran topik, dan jumlah pertanyaan per hari (tanggal WIB).
 */
export const aiStats = async (days: number) => {
  const since = new Date(Date.now() - days * 24 * 3600 * 1000);
  const [[t]] = await pool.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total,
            SUM(status = 'dijawab') AS answered,
            SUM(status = 'ditolak') AS refused,
            SUM(status = 'gagal') AS failed,
            AVG(CASE WHEN status = 'dijawab' THEN latency_ms END) AS avgLatency,
            SUM(pii_masked > 0) AS withPii,
            SUM(injection_flag) AS injections,
            SUM(link_count > 0) AS withLinks,
            SUM(COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0)) AS tokens
     FROM ai_chat_logs WHERE created_at >= ?`,
    [since],
  );
  const [topics] = await pool.execute<RowDataPacket[]>(
    `SELECT topic, COUNT(*) AS count FROM ai_chat_logs WHERE created_at >= ? GROUP BY topic ORDER BY count DESC`,
    [since],
  );
  const [perDay] = await pool.execute<RowDataPacket[]>(
    `SELECT DATE_FORMAT(created_at + INTERVAL 7 HOUR, '%Y-%m-%d') AS day, COUNT(*) AS count
     FROM ai_chat_logs WHERE created_at >= ? GROUP BY day ORDER BY day`,
    [since],
  );
  const counts = new Map(perDay.map((r) => [String(r.day), Number(r.count)]));
  // Isi hari tanpa pertanyaan dengan 0 agar grafik tidak bolong.
  const daily = Array.from({ length: days }, (_, i) => {
    const day = new Date(Date.now() + 7 * 3600 * 1000 - (days - 1 - i) * 24 * 3600 * 1000).toISOString().slice(0, 10);
    return { day, count: counts.get(day) ?? 0 };
  });
  const n = (v: unknown) => Number(v ?? 0);
  return {
    days,
    total: n(t.total),
    answered: n(t.answered),
    refused: n(t.refused),
    failed: n(t.failed),
    avgLatencyMs: Math.round(n(t.avgLatency)),
    withPii: n(t.withPii),
    injections: n(t.injections),
    withLinks: n(t.withLinks),
    tokens: n(t.tokens),
    topics: topics.map((r) => ({ topic: String(r.topic), count: n(r.count) })),
    daily,
  };
};
