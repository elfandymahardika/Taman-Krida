import type { NextFunction, Request, Response } from 'express';
import pool from '../config/db';

/*
 * Log audit (tabel audit_logs, satu tabel dengan API dashboard; kolom source = 'mobile').
 * Dicatat setelah respons selesai: semua perubahan data dari aplikasi (pesan tiket, unggah bukti bayar,
 * ajukan sewa, daftar komunitas, ubah profil/kata sandi), login/logout/registrasi, dan unduhan berkas pribadi.
 * Body permintaan TIDAK disimpan (berisi kata sandi/data pribadi). Percakapan Tanya Krida tidak masuk sini
 * karena sudah dicatat terpisah (anonim) di ai_chat_logs. Dibaca dashboard → Log audit.
 */

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SKIP = new Set(['/api/assistant/chat']);

const pathOf = (url: string) => url.split('?')[0].slice(0, 191);

export const shouldAudit = (method: string, path: string) =>
  path.startsWith('/api/') && !SKIP.has(path) && (MUTATING.has(method) || (method === 'GET' && path.startsWith('/api/files/')));

export function auditTrail(req: Request, res: Response, next: NextFunction) {
  const path = pathOf(req.originalUrl);
  if (!shouldAudit(req.method, path)) return next();
  const started = Date.now();

  res.on('finish', () => {
    // req.user diisi authMiddleware; pada login/registrasi belum ada, jadi pakai email yang dikirim (tanpa kata sandi).
    const user = req.user;
    const isAuthForm = path === '/api/auth/login' || path === '/api/auth/register';
    const label = user ? user.email : isAuthForm ? String(req.body?.email ?? '').slice(0, 120) || null : null;
    pool
      .execute(
        `INSERT INTO audit_logs (source, actor_type, actor_id, actor_label, action, path, status_code, ip, request_id, duration_ms, created_at)
         VALUES ('mobile', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          user ? 'pengunjung' : 'anonim',
          user?.id ?? null,
          label,
          req.method,
          path,
          res.statusCode,
          req.ip ?? null,
          req.id != null ? String(req.id) : null,
          Date.now() - started,
          new Date(),
        ],
      )
      .catch((err) => req.log?.warn({ err }, 'Log audit gagal disimpan'));
  });
  next();
}
