import { RowDataPacket } from 'mysql2';
import pool from '../config/db';
import { iso } from '../lib/format';
import type { SqlValue } from '../lib/http';

/** Satu baris log audit (tabel audit_logs, dibuat migration 7_ai_audit_logs). */
export interface AuditInput {
  source: 'dashboard' | 'mobile';
  actorType: 'staf' | 'pengunjung' | 'anonim';
  actorId: number | null;
  actorLabel: string | null;
  action: string;
  path: string;
  statusCode: number;
  ip: string | null;
  requestId: string | null;
  durationMs: number;
}

export const insertAuditLog = async (a: AuditInput) => {
  await pool.execute(
    `INSERT INTO audit_logs (source, actor_type, actor_id, actor_label, action, path, status_code, ip, request_id, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [a.source, a.actorType, a.actorId, a.actorLabel, a.action, a.path, a.statusCode, a.ip, a.requestId, a.durationMs, new Date()],
  );
};

interface AuditRow extends RowDataPacket {
  id: number;
  source: string;
  actor_type: string;
  actor_id: number | null;
  actor_label: string | null;
  action: string;
  path: string;
  status_code: number;
  ip: string | null;
  request_id: string | null;
  duration_ms: number;
  created_at: string;
}

export const toAuditLog = (r: AuditRow) => ({
  id: Number(r.id),
  source: r.source,
  actorType: r.actor_type,
  actorId: r.actor_id == null ? null : Number(r.actor_id),
  actor: r.actor_label ?? (r.actor_type === 'anonim' ? 'Tanpa login' : `#${r.actor_id}`),
  action: r.action,
  path: r.path,
  statusCode: r.status_code,
  ip: r.ip,
  requestId: r.request_id,
  durationMs: r.duration_ms,
  createdAt: iso(r.created_at),
});

export const listAuditLogs = async (filter: { sql: string; params: SqlValue[] }, limit: number, offset: number) => {
  const [rows] = await pool.execute<AuditRow[]>(
    `SELECT * FROM audit_logs ${filter.sql} ORDER BY created_at DESC, id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    filter.params,
  );
  const [[{ total }]] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM audit_logs ${filter.sql}`, filter.params);
  return { rows: rows.map(toAuditLog), total: Number(total) };
};

/** Ringkasan 24 jam terakhir untuk kartu metrik. */
export const auditStats = async () => {
  const [[row]] = await pool.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total,
            SUM(source = 'dashboard') AS dashboard,
            SUM(source = 'mobile') AS mobile,
            SUM(status_code IN (401, 403)) AS denied,
            SUM(path LIKE '%/auth/login' AND status_code >= 400) AS failedLogins
     FROM audit_logs WHERE created_at >= ?`,
    [new Date(Date.now() - 24 * 3600 * 1000)],
  );
  return {
    total: Number(row.total ?? 0),
    dashboard: Number(row.dashboard ?? 0),
    mobile: Number(row.mobile ?? 0),
    denied: Number(row.denied ?? 0),
    failedLogins: Number(row.failedLogins ?? 0),
  };
};
