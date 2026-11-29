import { Request, Response } from 'express';
import { likePattern, queryText, where } from '../lib/http';
import { paginated, pageRequest } from '../lib/pagination';
import { AI_STATUSES, AI_TOPICS, aiStats, listAiLogs } from '../models/aiLogModel';

/*
 * Analitik Tanya Krida (dashboard → Analitik Tanya Krida, modul Informasi & komunitas).
 * Menampilkan hasil pemrosesan AI dari aplikasi mobile: topik pertanyaan, status jawaban, penyamaran data pribadi,
 * dan indikasi prompt injection. Hanya baca; data ditulis API mobile.
 */

/** GET /api/ai/stats?days=30 → ringkasan & grafik. */
export const getAiStats = async (req: Request, res: Response) => {
  const days = Math.min(Math.max(Math.floor(Number(queryText(req.query.days))) || 30, 1), 90);
  res.json(await aiStats(days));
};

/** GET /api/ai/logs?q=&status=&topic=&flag=&page=&limit= → riwayat pertanyaan berhalaman. */
export const getAiLogs = async (req: Request, res: Response) => {
  const q = queryText(req.query.q).trim();
  const status = queryText(req.query.status);
  const topic = queryText(req.query.topic);
  const flag = queryText(req.query.flag);
  const filter = where([
    q && ['question LIKE ?', likePattern(q)],
    (AI_STATUSES as readonly string[]).includes(status) && ['status = ?', status],
    (AI_TOPICS as readonly string[]).includes(topic) && ['topic = ?', topic],
    flag === 'pii' && ['pii_masked > 0'],
    flag === 'injection' && ['injection_flag = 1'],
  ]);
  const page = pageRequest(req.query, { defaultLimit: 10, maxLimit: 100 }) ?? { page: 1, limit: 50, offset: 0 };
  const { rows, total } = await listAiLogs(filter, page.limit, page.offset);
  res.json(paginated(rows, total, page));
};
