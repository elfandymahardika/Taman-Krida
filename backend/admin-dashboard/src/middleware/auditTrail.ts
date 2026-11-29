import type { NextFunction, Request, Response } from 'express';
import { insertAuditLog } from '../models/auditModel';

/*
 * Log audit (tabel audit_logs) untuk API dashboard. Dicatat setelah respons selesai (`finish`), sehingga
 * status HTTP akhirnya ikut tersimpan, termasuk percobaan yang ditolak (401/403/422/429).
 *
 * Yang dicatat: semua perubahan data (POST/PUT/PATCH/DELETE), login/logout, dan pembukaan berkas sensitif
 * (bukti bayar, dokumen sewa, ekspor CSV). Body permintaan TIDAK disimpan karena bisa berisi password atau
 * data pribadi; cukup siapa, apa (method + path), kapan, dari IP mana, hasil, dan request ID untuk menelusuri
 * log server (pino) yang sama.
 */

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** GET yang membuka data sensitif (lampiran pengunjung, ekspor transaksi) juga diaudit. */
const SENSITIVE_READ = [/\/proof$/, /\/documents(\/|$)/, /\/export(\.(csv|xlsx|pdf))?$/];

const pathOf = (url: string) => url.split('?')[0].slice(0, 191);

export const shouldAudit = (method: string, path: string) =>
  path.startsWith('/api/') && (MUTATING.has(method) || (method === 'GET' && SENSITIVE_READ.some((re) => re.test(path))));

export function auditTrail(req: Request, res: Response, next: NextFunction) {
  const path = pathOf(req.originalUrl);
  if (!shouldAudit(req.method, path)) return next();
  const started = Date.now();

  res.on('finish', () => {
    // req.user diisi authMiddleware; pada login belum ada, jadi pakai username yang dikirim (tanpa password).
    const user = req.user;
    const loginName = path === '/api/auth/login' || path === '/api/auth/register' ? String(req.body?.username ?? '').slice(0, 120) : '';
    insertAuditLog({
      source: 'dashboard',
      actorType: user ? 'staf' : 'anonim',
      actorId: user?.id ?? null,
      actorLabel: user ? `${user.username} (${user.role ?? 'tanpa peran'})` : loginName || null,
      action: req.method,
      path,
      statusCode: res.statusCode,
      ip: req.ip ?? null,
      requestId: typeof req.id === 'string' ? req.id : req.id != null ? String(req.id) : null,
      durationMs: Date.now() - started,
    }).catch((err) => req.log?.warn({ err }, 'Log audit gagal disimpan'));
  });
  next();
}
