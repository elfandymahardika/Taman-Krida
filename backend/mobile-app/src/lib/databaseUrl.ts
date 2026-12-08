import fs from 'fs';
import os from 'os';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

/**
 * Sertifikat CA untuk koneksi MySQL ber-SSL (database hosting seperti Aiven), atau undefined bila SSL tidak dipakai.
 * - DB_SSL_CA      : isi sertifikat PEM langsung (cocok untuk environment variable Vercel);
 * - DB_SSL_CA_FILE : path ke berkas ca.pem (cocok untuk .env lokal).
 * Sama dengan API dashboard (backend/admin-dashboard/src/lib/databaseUrl.ts).
 */
export function dbSslCa(): string | undefined {
  if (process.env.DB_SSL_CA) return process.env.DB_SSL_CA.replace(/\\n/g, '\n');
  if (process.env.DB_SSL_CA_FILE) return fs.readFileSync(path.resolve(process.env.DB_SSL_CA_FILE), 'utf8');
  return undefined;
}

/** Kredensial MySQL dari .env (sama dengan pool mysql2 di config/db.ts). */
export const dbCredentials = () => ({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'tkbj_admin',
});

/** Prisma membaca CA dari berkas: tulis sekali ke folder sementara (satu-satunya folder yang bisa ditulis di Vercel). */
function caFileForPrisma(ca: string) {
  const file = path.join(os.tmpdir(), 'tkbj-db-ca.pem');
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== ca) fs.writeFileSync(file, ca);
  return file;
}

/**
 * URL koneksi Prisma ("mysql://user:pass@host:port/db"), disusun dari DB_* agar .env cukup diisi
 * sekali. DATABASE_URL di .env (bila ada) tetap diutamakan, mis. untuk database hosting.
 * Bila CA SSL diisi, koneksi diverifikasi penuh (sslaccept=strict).
 */
export function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const c = dbCredentials();
  const auth = c.password ? `${encodeURIComponent(c.user)}:${encodeURIComponent(c.password)}` : encodeURIComponent(c.user);
  const url = `mysql://${auth}@${c.host}:${c.port}/${encodeURIComponent(c.database)}`;
  const ca = dbSslCa();
  if (!ca) return url;
  return `${url}?sslaccept=strict&sslcert=${encodeURIComponent(caFileForPrisma(ca))}`;
}
