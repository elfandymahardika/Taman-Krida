import { Request, Response } from 'express';
import { likePattern, queryText, where } from '../lib/http';
import { paginated, pageRequest } from '../lib/pagination';
import { auditStats, listAuditLogs } from '../models/auditModel';

/*
 * Log audit (dashboard → Log audit, hanya Administrator utama). Baris ditulis middleware auditTrail di kedua API.
 */

const SOURCES = ['dashboard', 'mobile'];
const RESULTS: Record<string, string> = {
  sukses: 'status_code < 400',
  ditolak: 'status_code IN (401, 403)',
  gagal: 'status_code >= 400',
};

/** GET /api/audit-logs?q=&source=&result=&page=&limit= */
export const getAuditLogs = async (req: Request, res: Response) => {
  const q = queryText(req.query.q).trim();
  const source = queryText(req.query.source);
  const result = queryText(req.query.result);
  const filter = where([
    q && ['(actor_label LIKE ? OR path LIKE ? OR ip LIKE ? OR request_id = ?)', likePattern(q), likePattern(q), likePattern(q), q],
    SOURCES.includes(source) && ['source = ?', source],
    Object.hasOwn(RESULTS, result) && [RESULTS[result]],
  ]);
  const page = pageRequest(req.query, { defaultLimit: 15, maxLimit: 100 }) ?? { page: 1, limit: 50, offset: 0 };
  const { rows, total } = await listAuditLogs(filter, page.limit, page.offset);
  res.json(paginated(rows, total, page));
};

export const getAuditStats = async (_req: Request, res: Response) => {
  res.json(await auditStats());
};
