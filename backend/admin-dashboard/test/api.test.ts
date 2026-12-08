import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AddressInfo } from 'node:net';
import { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import pino from 'pino';
import app from '../src/app';
import pool from '../src/config/db';
import { config } from '../src/config/env';
import prisma from '../src/lib/prisma';
import { recreateTestDatabase } from '../src/db/migrate';
import { loggerOptions } from '../src/logger';
import { runSeeders } from '../src/db/seeders/run';
import { authMiddleware } from '../src/middleware/authMiddleware';
import { errorHandler } from '../src/middleware/errorHandler';
import { rateLimit } from '../src/middleware/rateLimiter';
import { createRequestLogger } from '../src/middleware/requestLogger';
import { requireRole } from '../src/middleware/requireRole';

let server: Server;
let base: string;
const uploadsDir = config.uploadsDir;

/** Satu nilai dari query SQL murni (untuk memeriksa isi database langsung). */
const queryOne = async (sql: string, params: (string | number)[]) => ((await pool.execute(sql, params))[0] as any[])[0];

before(async () => {
  await recreateTestDatabase();
  await runSeeders();
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  server.close();
  await pool.end();
  await prisma.$disconnect();
  fs.rmSync(uploadsDir, { recursive: true, force: true });
});

interface CallOptions {
  token?: string;
  method?: string;
  body?: unknown;
  raw?: Buffer;
  type?: string;
}

async function call(path: string, { token, method = 'GET', body, raw, type }: CallOptions = {}): Promise<{ status: number; body: any }> {
  const res = await fetch(base + path, {
    method,
    headers: {
      'content-type': type ?? 'application/json',
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: raw ? new Uint8Array(raw) : body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  return { status: res.status, body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text }
}

const login = async (username: string, password: string): Promise<string> => (await call('/auth/login', { method: 'POST', body: { username, password } })).body.token

describe('auth', () => {
  test('menolak password salah dan input tidak valid', async () => {
    assert.equal((await call('/auth/login', { method: 'POST', body: { username: 'admin', password: 'salah123' } })).status, 401)
    const invalid = await call('/auth/login', { method: 'POST', body: { username: '', password: '1' } })
    assert.equal(invalid.status, 400)
    assert.ok(invalid.body.fields.username && invalid.body.fields.password)
  })

  test('rute data wajib login', async () => {
    assert.equal((await call('/events')).status, 401)
    assert.equal((await call('/events', { token: 'bukan-token' })).status, 401)
  })

  test('login berhasil mengembalikan token dan profil', async () => {
    const res = await call('/auth/login', { method: 'POST', body: { username: 'Admin', password: 'admin123' } })
    assert.equal(res.status, 200)
    assert.equal(res.body.user.roleKey, 'admin')
    const me = await call('/auth/me', { token: res.body.token })
    assert.equal(me.body.user.username, 'admin')
  })
})

describe('registrasi, logout & hashing', () => {
  const form = { name: 'Rizky Maulana', username: 'rizky.m', email: 'rizky.m@email.com', password: 'Rahasia123', confirm: 'Rahasia123' }

  test('validasi registrasi', async () => {
    const bad = await call('/auth/register', { method: 'POST', body: { name: 'A', username: 'Bukan Valid!', email: 'x', password: 'pendek', confirm: '' } })
    assert.equal(bad.status, 400)
    assert.deepEqual(Object.keys(bad.body.fields).sort(), ['email', 'name', 'password', 'username'])
    // Kekuatan password (lib/validatePassword.ts): huruf besar, huruf kecil, dan angka.
    const noDigit = await call('/auth/register', { method: 'POST', body: { ...form, password: 'HanyaHuruf', confirm: 'HanyaHuruf' } })
    assert.match(noDigit.body.fields.password, /angka/)
    const noUpper = await call('/auth/register', { method: 'POST', body: { ...form, password: 'rahasia123', confirm: 'rahasia123' } })
    assert.match(noUpper.body.fields.password, /huruf besar/)
    const noLower = await call('/auth/register', { method: 'POST', body: { ...form, password: 'RAHASIA123', confirm: 'RAHASIA123' } })
    assert.match(noLower.body.fields.password, /huruf kecil/)
    const notString = await call('/auth/register', { method: 'POST', body: { ...form, email: ['a@b.co'], password: 12345678 } })
    assert.ok(notString.body.fields.email && notString.body.fields.password, 'tipe selain string ditolak')
    const mismatch = await call('/auth/register', { method: 'POST', body: { ...form, confirm: 'beda12345' } })
    assert.ok(mismatch.body.fields.confirm)
    const taken = await call('/auth/register', { method: 'POST', body: { ...form, username: 'admin', email: 'admin.pusat@tkbj.jatimprov.go.id' } })
    assert.ok(taken.body.fields.username && taken.body.fields.email)
  })

  test('akun baru menunggu persetujuan, lalu bisa login setelah disetujui', async () => {
    const reg = await call('/auth/register', { method: 'POST', body: form })
    assert.equal(reg.status, 201)
    assert.equal(reg.body.user.status, 'Menunggu persetujuan')
    assert.equal(reg.body.user.roleKey, null)
    assert.equal(reg.body.token, undefined)

    // Password tersimpan sebagai hash bcrypt, bukan teks asli.
    const { password_hash } = await queryOne('SELECT password_hash FROM users WHERE username = ?', ['rizky.m'])
    assert.match(password_hash, /^\$2[aby]\$10\$/)
    assert.ok(!password_hash.includes(form.password))

    const pending = await call('/auth/login', { method: 'POST', body: { username: 'rizky.m', password: form.password } })
    assert.equal(pending.status, 403)
    assert.match(pending.body.error, /menunggu persetujuan/)

    const admin = await login('admin', 'admin123')
    const id = reg.body.user.id
    assert.equal((await call(`/users/${id}/approve`, { token: admin, method: 'POST', body: { roleKey: 'admin' } })).status, 400)
    const approved = await call(`/users/${id}/approve`, { token: admin, method: 'POST', body: { roleKey: 'konten' } })
    assert.equal(approved.body.status, 'Aktif')
    const ok = await call('/auth/login', { method: 'POST', body: { username: 'rizky.m', password: form.password } })
    assert.equal(ok.status, 200)
    assert.equal(ok.body.user.role, 'Admin Konten')
    assert.deepEqual(ok.body.user.access, { events: 'p', rentals: 'n', payments: 'n', info: 'y', admin: 'n' })
  })

  test('pendaftaran yang ditolak tidak bisa login', async () => {
    const reg = await call('/auth/register', { method: 'POST', body: { ...form, username: 'ditolak.x', email: 'ditolak@email.com' } })
    const admin = await login('admin', 'admin123')
    assert.equal((await call(`/users/${reg.body.user.id}/reject`, { token: admin, method: 'POST' })).body.status, 'Ditolak')
    const res = await call('/auth/login', { method: 'POST', body: { username: 'ditolak.x', password: form.password } })
    assert.equal(res.status, 403)
  })

  test('logout mencabut token di server', async () => {
    const token = await login('admin', 'admin123')
    const other = await login('admin', 'admin123')
    assert.equal((await call('/auth/me', { token })).status, 200)
    assert.equal((await call('/auth/logout', { token, method: 'POST' })).status, 204)
    assert.equal((await call('/auth/me', { token })).status, 401)
    assert.equal((await call('/events', { token })).status, 401)
    // Sesi lain milik akun yang sama tetap berlaku.
    assert.equal((await call('/auth/me', { token: other })).status, 200)
  })

  test('hash lama (scrypt) tetap bisa login lalu diganti bcrypt', async () => {
    const { scryptSync, randomBytes } = await import('node:crypto')
    const salt = randomBytes(16)
    const legacy = `scrypt$${salt.toString('hex')}$${scryptSync('tkbj2026', salt, 64).toString('hex')}`
    await pool.execute('UPDATE users SET password_hash = ? WHERE username = ?', [legacy, 'siti.rahma'])
    assert.equal((await call('/auth/login', { method: 'POST', body: { username: 'siti.rahma', password: 'tkbj2026' } })).status, 200)
    assert.match((await queryOne('SELECT password_hash FROM users WHERE username = ?', ['siti.rahma'])).password_hash, /^\$2/)
  })
})

describe('otorisasi (RBAC) per peran', () => {
  test('modul tanpa akses ditolak 403, modul lihat-saja boleh dibaca tapi tidak diubah', async () => {
    const konten = await login('siti.rahma', 'tkbj2026') // pnnyn
    assert.equal((await call('/orders', { token: konten })).status, 403)
    assert.equal((await call('/rentals', { token: konten })).status, 403)
    assert.equal((await call('/finance/monthly', { token: konten })).status, 403)
    assert.equal((await call('/users', { token: konten })).status, 403)
    assert.equal((await call('/settings', { token: konten })).status, 403)
    assert.equal((await call('/contents', { token: konten })).status, 200)
    assert.equal((await call('/events', { token: konten })).status, 200)
    assert.equal((await call('/events/reset', { token: konten, method: 'POST' })).status, 403)

    const keuangan = await login('keuangan', 'keuangan123') // ppynn
    assert.equal((await call('/media', { token: keuangan })).status, 403)
    assert.equal((await call('/profile', { token: keuangan })).status, 403)
    assert.equal((await call('/orders', { token: keuangan })).status, 200)

    // Admin Acara tidak boleh membuka Transaksi, tetapi boleh melihat pesanan tiket di halaman Tiket.
    const acara = await login('nur.aini', 'tkbj2026') // ypnpn
    assert.equal((await call('/orders', { token: acara })).status, 403)
    assert.equal((await call('/orders?type=Tiket', { token: acara })).status, 200)
    assert.equal((await call('/orders/export.csv', { token: acara })).status, 403)
  })

  test('dashboard, pencarian, notifikasi, dan aktivitas disaring per peran', async () => {
    const acara = await login('nur.aini', 'tkbj2026')
    const summary = (await call('/dashboard/summary', { token: acara })).body
    assert.equal(summary.metrics.revenue, null)
    assert.deepEqual(summary.tasks.map((t) => t.key), ['rentals', 'communities'])
    const search = (await call('/search?q=TK-', { token: acara })).body
    assert.ok(!search.results.some((r) => r.type === 'Transaksi'))
    const notifs = (await call('/notifications', { token: acara })).body
    assert.ok(notifs.items.every((n) => !['/transaksi', '/pengguna', '/pengaturan'].includes(n.link)))
    const activity = (await call('/activity?limit=50', { token: acara })).body
    assert.ok(activity.items.every((a) => !['payment', 'user'].includes(a.kind)))

    const admin = await login('admin', 'admin123')
    const full = (await call('/dashboard/summary', { token: admin })).body
    assert.ok(full.metrics.revenue)
    assert.ok(full.tasks.some((t) => t.key === 'staff' && t.count >= 1))
  })
})

describe('acara', () => {
  test('CRUD dan validasi', async () => {
    const token = await login('admin', 'admin123')
    const bad = await call('/events', { token, method: 'POST', body: { name: 'Ab', organizer: '', date: '2026-10-15', start: '20:00', end: '19:00', venue: 'X' } })
    assert.equal(bad.status, 400)
    assert.deepEqual(Object.keys(bad.body.fields).sort(), ['end', 'name', 'organizer', 'venue'])

    const body = { name: 'Uji Coba Gamelan', organizer: 'Tim Uji', date: '2026-10-15', start: '19:00', end: '21:00', venue: 'Teater Terbuka', quota: '120' }
    const created = await call('/events', { token, method: 'POST', body })
    assert.equal(created.status, 201)
    assert.equal(created.body.quota, 120)
    assert.equal(created.body.sold, 0)

    const dup = await call('/events', { token, method: 'POST', body })
    assert.equal(dup.status, 400)
    assert.match(dup.body.fields.name, /sudah ada/)

    assert.equal(created.body.price, 50000, 'harga kosong → harga bawaan')

    // Harga 0 = tiket gratis; tidak boleh berubah menjadi harga bawaan (dulu `price || 50000`).
    const free = await call('/events', { token, method: 'POST', body: { ...body, name: 'Uji Tiket Gratis', quota: '40', price: '0' } })
    assert.equal(free.status, 201)
    assert.equal(free.body.price, 0)
    const edited = await call(`/events/${free.body.id}`, { token, method: 'PUT', body: { ...body, name: 'Uji Tiket Gratis', quota: '40', price: '' } })
    assert.equal(edited.body.price, 0, 'harga kosong saat edit → harga lama dipertahankan')
    assert.equal((await call(`/events/${free.body.id}`, { token, method: 'DELETE' })).status, 204)

    const published = await call(`/events/${created.body.id}`, { token, method: 'PATCH', body: { status: 'Terpublikasi' } })
    assert.equal(published.body.status, 'Terpublikasi')

    assert.equal((await call(`/events/${created.body.id}`, { token, method: 'DELETE' })).status, 204)
    assert.equal((await call(`/events/${created.body.id}`, { token })).status, 404)
  })

  test('gambar acara: unggah, ganti, validasi, hapus, ikut terhapus bersama acaranya', async () => {
    const token = await login('admin', 'admin123')
    const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
    const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46])
    const body = { name: 'Uji Gambar Acara', organizer: 'Tim Uji', date: '2026-10-20', start: '19:00', end: '21:00', venue: 'Pendopo Taman Krida Budaya' }
    const id = (await call('/events', { token, method: 'POST', body })).body.id
    const files = () => fs.readdirSync(uploadsDir)

    const pdf = await call(`/events/${id}/image`, { token, method: 'POST', raw: Buffer.from('%PDF-1.4'), type: 'application/pdf' })
    assert.equal(pdf.status, 415)
    const fake = await call(`/events/${id}/image`, { token, method: 'POST', raw: Buffer.from('bukan gambar'), type: 'image/png' })
    assert.equal(fake.status, 400, 'isi berkas dicek, bukan hanya Content-Type')
    assert.equal((await call(`/events/${id}/image`, { token: await login('keuangan', 'keuangan123'), method: 'POST', raw: PNG, type: 'image/png' })).status, 403)

    const up = await call(`/events/${id}/image?name=poster.png`, { token, method: 'POST', raw: PNG, type: 'image/png' })
    assert.equal(up.status, 200)
    assert.match(up.body.imageUrl, /^\/uploads\/.+poster\.png$/)
    assert.equal(files().length, 1)

    // Ganti gambar: berkas lama dihapus.
    const replaced = await call(`/events/${id}/image?name=poster-baru.jpg`, { token, method: 'POST', raw: JPG, type: 'image/jpeg' })
    assert.match(replaced.body.imageUrl, /poster-baru\.jpg$/)
    assert.deepEqual(files(), [replaced.body.imageUrl.split('/').pop()])
    assert.equal((await call(`/events/${id}`, { token })).body.imageUrl, replaced.body.imageUrl)

    const removed = await call(`/events/${id}/image`, { token, method: 'DELETE' })
    assert.equal(removed.body.imageUrl, undefined)
    assert.equal(files().length, 0)

    await call(`/events/${id}/image?name=poster.png`, { token, method: 'POST', raw: PNG, type: 'image/png' })
    assert.equal((await call(`/events/${id}`, { token, method: 'DELETE' })).status, 204)
    assert.equal(files().length, 0, 'gambar ikut terhapus bersama acaranya')
  })

  test('kuota tidak boleh di bawah tiket terjual; acara berpesanan tidak bisa dihapus', async () => {
    const token = await login('admin', 'admin123')
    const res = await call('/events/wayang', { token, method: 'PATCH', body: { quota: 100 } })
    assert.equal(res.status, 400)
    assert.match(res.body.fields.quota, /210/)
    assert.equal((await call('/events/wayang', { token, method: 'DELETE' })).status, 409)
  })

  test('admin keuangan tidak boleh mengubah acara', async () => {
    const token = await login('keuangan', 'keuangan123')
    const res = await call('/events/festival', { token, method: 'PATCH', body: { status: 'Terpublikasi' } })
    assert.equal(res.status, 403)
  })
})

describe('pembayaran', () => {
  test('verifikasi menambah tiket terjual, rekap keuangan, dan log aktivitas', async () => {
    const token = await login('keuangan', 'keuangan123')
    const before = (await call('/events/topeng', { token })).body.sold
    const financeBefore = (await call('/finance/monthly', { token })).body.months.at(-1).sales.tiket

    const res = await call('/orders/TK-1026-0127/verify', { token, method: 'POST', body: { note: 'Sesuai' } })
    assert.equal(res.status, 200)
    assert.equal(res.body.payment, 'Lunas')
    assert.deepEqual(res.body.ticket.codes, ['TK-0127-A', 'TK-0127-B', 'TK-0127-C', 'TK-0127-D'])

    assert.equal((await call('/events/topeng', { token })).body.sold, before + 4)
    assert.equal((await call('/finance/monthly', { token })).body.months.at(-1).sales.tiket, Math.round((financeBefore + 0.2) * 10) / 10)
    const activity = await call('/activity?limit=1', { token })
    assert.equal(activity.body.items[0].title, 'Pembayaran tiket dikonfirmasi')

    assert.equal((await call('/orders/TK-1026-0127/verify', { token, method: 'POST' })).status, 409)
  })

  test('catat pembayaran manual memvalidasi nominal', async () => {
    const token = await login('admin', 'admin123')
    const wrong = await call('/orders/TK-1026-0124/payment', { token, method: 'POST', body: { amount: 5000, method: 'QRIS' } })
    assert.equal(wrong.status, 400)
    assert.ok(wrong.body.fields.nominal)
    const missing = await call('/orders/TK-9999/payment', { token, method: 'POST', body: { amount: 5000 } })
    assert.ok(missing.body.fields.nomor)
    const ok = await call('/orders/TK-1026-0124/payment', { token, method: 'POST', body: { amount: 100000, method: 'Tunai di loket' } })
    assert.equal(ok.body.payment, 'Lunas')
    assert.equal(ok.body.method, 'Tunai di loket')
  })
})

describe('sewa gedung', () => {
  test('menyetujui permintaan membuat tagihan; jadwal bentrok ditolak', async () => {
    const token = await login('admin', 'admin123')
    const approved = await call('/rentals/SG-1026-0016/approve', { token, method: 'POST' })
    assert.equal(approved.body.approval, 'Disetujui')
    assert.equal(approved.body.payment, 'Menunggu bayar')

    const clash = await call('/rentals', {
      token,
      method: 'POST',
      body: { applicant: 'Sanggar Uji', venue: 'Pendopo Taman Krida Budaya', date: '2026-10-02', start: '20:00', end: '22:00' },
    })
    assert.equal(clash.status, 409)
    assert.match(clash.body.fields.date, /Wayang Kulit/)

    const created = await call('/rentals', {
      token,
      method: 'POST',
      body: { applicant: 'Sanggar Uji', venue: 'Pendopo Taman Krida Budaya', date: '2026-10-20', start: '09:00', end: '12:00' },
    })
    assert.equal(created.status, 201)
    assert.match(created.body.id, /^SG-1026-\d{4}$/)
  })
})

describe('profil & fasilitas', () => {
  test('validasi, simpan, dan hak akses', async () => {
    const token = await login('admin', 'admin123')
    const { profile } = (await call('/profile', { token })).body
    const bad = await call('/profile', { token, method: 'PUT', body: { ...profile, phone: 'abc', about: 'pendek' } })
    assert.equal(bad.status, 400)
    assert.ok(bad.body.fields.phone && bad.body.fields.about)
    const ok = await call('/profile', { token, method: 'PUT', body: { ...profile, hours: 'Senin–Minggu · 08.00–21.00 WIB' } })
    assert.equal(ok.body.profile.hours, 'Senin–Minggu · 08.00–21.00 WIB')
    assert.equal(ok.body.updatedBy, 'Admin Pusat')

    const finance = await login('keuangan', 'keuangan123')
    assert.equal((await call('/profile', { token: finance, method: 'PUT', body: profile })).status, 403)
  })

  test('nama fasilitas yang dipakai acara dikunci; area baru bisa ditambah', async () => {
    const token = await login('admin', 'admin123')
    const rename = await call('/facilities/pendopo', { token, method: 'PUT', body: { name: 'Pendopo Baru', capacity: 300, purpose: 'Pertunjukan' } })
    assert.match(rename.body.fields.name, /tidak dapat diubah/)
    const capacity = await call('/facilities/pendopo', { token, method: 'PUT', body: { name: 'Pendopo Taman Krida Budaya', capacity: 350, purpose: 'Pertunjukan tradisi' } })
    assert.equal(capacity.body.capacity, 350)
    const created = await call('/facilities', { token, method: 'POST', body: { name: 'Ruang Latihan Tari', capacity: '40', purpose: 'Latihan sanggar' } })
    assert.equal(created.status, 201)
    assert.equal(created.body.bookable, false)
  })

  test('nama area mengikuti tempat asli TKBJ; foto asli area bisa diunggah, diganti, dan dihapus', async () => {
    const token = await login('admin', 'admin123')
    const names = (await call('/facilities', { token })).body.map((f) => f.name)
    assert.deepEqual(names.slice(0, 4), ['Pendopo Taman Krida Budaya', 'Teater Terbuka', 'Ruang Pameran', 'Area Parkir'])

    const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
    const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46])
    const before = new Set(fs.readdirSync(uploadsDir))
    const added = () => fs.readdirSync(uploadsDir).filter((f) => !before.has(f))

    assert.equal((await call('/facilities/galeri/image', { token, method: 'POST', raw: Buffer.from('bukan gambar'), type: 'image/png' })).status, 400)
    assert.equal((await call('/facilities/galeri/image', { token: await login('keuangan', 'keuangan123'), method: 'POST', raw: PNG, type: 'image/png' })).status, 403)
    assert.equal((await call('/facilities/tidak-ada/image', { token, method: 'POST', raw: PNG, type: 'image/png' })).status, 404)

    const up = await call('/facilities/galeri/image?name=ruang-pameran.png', { token, method: 'POST', raw: PNG, type: 'image/png' })
    assert.equal(up.status, 200)
    assert.match(up.body.imageUrl, /^\/uploads\/.+ruang-pameran\.png$/)
    const replaced = await call('/facilities/galeri/image?name=ruang-pameran-2.jpg', { token, method: 'POST', raw: JPG, type: 'image/jpeg' })
    assert.deepEqual(added(), [replaced.body.imageUrl.split('/').pop()], 'foto lama dihapus saat diganti')
    assert.equal((await call('/facilities', { token })).body.find((f) => f.id === 'galeri').imageUrl, replaced.body.imageUrl)

    const removed = await call('/facilities/galeri/image', { token, method: 'DELETE' })
    assert.equal(removed.body.imageUrl, undefined)
    assert.deepEqual(added(), [])
  })

  test('tarif sewa diatur di fasilitas dan dipakai saat sewa disetujui', async () => {
    const token = await login('admin', 'admin123')
    const panggung = (await call('/facilities', { token })).body.find((f) => f.id === 'panggung')
    assert.equal(panggung.rentalRate, 2000000, 'tarif awal dari migration/seeder')
    const bad = await call('/facilities/panggung', { token, method: 'PUT', body: { ...panggung, rentalRate: -5 } })
    assert.ok(bad.body.fields.rentalRate)
    const ok = await call('/facilities/panggung', { token, method: 'PUT', body: { ...panggung, rentalRate: '2250000' } })
    assert.equal(ok.body.rentalRate, 2250000)

    const rental = await call('/rentals', {
      token,
      method: 'POST',
      body: { applicant: 'Uji Tarif', venue: 'Teater Terbuka', date: '2026-12-28', start: '08:00', end: '12:00', activity: 'Uji tarif sewa' },
    })
    assert.equal(rental.status, 201)
    assert.equal(rental.body.amount, 2250000, 'perkiraan tagihan mengikuti tarif baru')
    await call(`/rentals/${rental.body.id}/approve`, { token, method: 'POST' })
    const invoice = await queryOne('SELECT amount FROM orders WHERE rental_id = ?', [rental.body.id])
    assert.equal(Number(invoice.amount), 2250000)
    await call('/facilities/panggung', { token, method: 'PUT', body: { ...panggung } })
  })
})

describe('galeri', () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')

  test('unggah berkas, sajikan, terbitkan, hapus', async () => {
    const token = await login('admin', 'admin123')
    const wrong = await call('/media?name=x.pdf&collection=Uji', { token, method: 'POST', raw: Buffer.from('%PDF'), type: 'application/pdf' })
    assert.equal(wrong.status, 415)

    const up = await call('/media?name=pentas-ludruk.png&collection=Pertunjukan%20Oktober', { token, method: 'POST', raw: PNG, type: 'image/png' })
    assert.equal(up.status, 201)
    assert.equal(up.body.title, 'pentas ludruk')
    assert.equal(up.body.status, 'Draf')
    assert.equal(up.body.bytes, PNG.length)
    const served = await fetch(base.replace('/api', '') + up.body.url)
    assert.equal(served.status, 200)

    const published = await call(`/media/${up.body.id}`, { token, method: 'PATCH', body: { status: 'Terpublikasi' } })
    assert.equal(published.body.status, 'Terpublikasi')
    const meta = await call(`/media/${up.body.id}`, { token, method: 'PUT', body: { title: 'Ludruk', collection: 'Baru', description: '', credit: 'Tim', date: 'kemarin' } })
    assert.ok(meta.body.fields.date)

    assert.equal((await call(`/media/${up.body.id}`, { token, method: 'DELETE' })).status, 204)
    assert.equal(fs.readdirSync(uploadsDir).length, 0)
  })
})

describe('konten', () => {
  test('tambah konten dan banner beranda', async () => {
    const token = await login('admin', 'admin123')
    const created = await call('/contents', { token, method: 'POST', body: { title: 'Pentas baru pekan depan', type: 'Berita' } })
    assert.equal(created.body.status, 'Draf')
    assert.equal(created.body.author, 'Admin Pusat')
    const hero = (await call('/contents', { token })).body.find((c) => c.isHero)
    const noCta = await call(`/contents/${hero.id}`, { token, method: 'PUT', body: { cta: '', status: 'Terpublikasi' } })
    assert.ok(noCta.body.fields.cta)
    const badLink = await call(`/contents/${hero.id}`, { token, method: 'PUT', body: { link: 'agenda' } })
    assert.ok(badLink.body.fields.link)
    const ok = await call(`/contents/${hero.id}`, { token, method: 'PUT', body: { title: 'Pekan Ketoprak di TKBJ', status: 'Terjadwal' } })
    assert.equal(ok.body.title, 'Pekan Ketoprak di TKBJ')
    assert.equal(ok.body.status, 'Terjadwal')
  })
})

describe('edukasi budaya', () => {
  const materi = {
    title: 'Tari Remo',
    category: 'Tari',
    status: 'Draf',
    readMinutes: 6,
    summary: 'Tari penyambutan khas Jawa Timur.',
    headline: 'Tari pembuka pertunjukan ludruk yang gagah.',
    history: 'Tari Remo berasal dari Jombang dan menjadi pembuka ludruk.',
    timelineTitle: 'Linimasa',
    videoMinutes: 0,
    timeline: [{ label: '1950', text: 'Mulai dipentaskan sebagai pembuka ludruk.' }],
    philosophy: [{ symbol: '', title: 'Gerak kaki', text: 'Melambangkan keberanian.' }],
  }

  test('materi awal dari migration, validasi, tambah, terbitkan, hak akses', async () => {
    const token = await login('admin', 'admin123')
    const list = (await call('/culture', { token })).body
    assert.deepEqual(
      list.map((c) => c.id),
      ['wayang-kulit', 'tari-topeng-malangan', 'ketoprak', 'gamelan', 'jaranan-reog', 'arsitektur-joglo'],
    )
    assert.deepEqual(list[0].images[0], { key: 'wayang', builtin: 'wayang' })
    assert.match(list[0].timeline.map((p) => p.text).join(' '), /UNESCO/)

    const bad = await call('/culture', {
      token,
      method: 'POST',
      body: { ...materi, title: 'X', readMinutes: 0, timeline: [{ label: '', text: 'a' }], philosophy: 'bukan array' },
    })
    assert.equal(bad.status, 400)
    assert.deepEqual(Object.keys(bad.body.fields).sort(), ['philosophy', 'readMinutes', 'timeline', 'title'])

    const created = await call('/culture', { token, method: 'POST', body: materi })
    assert.equal(created.status, 201)
    assert.equal(created.body.id, 'tari-remo')
    assert.equal(created.body.author, 'Admin Pusat')
    assert.equal(created.body.philosophy[0].symbol, '◆', 'simbol kosong diganti simbol bawaan')
    assert.deepEqual(created.body.images, [])
    // Judul sama → id unik baru.
    assert.equal((await call('/culture', { token, method: 'POST', body: materi })).body.id, 'tari-remo-2')

    const edited = await call('/culture/tari-remo', { token, method: 'PUT', body: { ...materi, title: 'Tari Remo Jombangan' } })
    assert.equal(edited.body.title, 'Tari Remo Jombangan')
    assert.equal(edited.body.id, 'tari-remo', 'id tetap walau judul berubah')
    const published = await call('/culture/tari-remo', { token, method: 'PATCH', body: { status: 'Terpublikasi' } })
    assert.equal(published.body.status, 'Terpublikasi')

    const konten = await login('siti.rahma', 'tkbj2026')
    assert.equal((await call('/culture', { token: konten })).status, 200)
    const keuangan = await login('keuangan', 'keuangan123')
    assert.equal((await call('/culture/tari-remo', { token: keuangan, method: 'PATCH', body: { status: 'Draf' } })).status, 403)
    assert.ok((await call('/search?q=remo', { token })).body.results.some((r) => r.type === 'Edukasi' && r.href === '/edukasi'))

    assert.equal((await call('/culture/tari-remo-2', { token, method: 'DELETE' })).status, 204)
    assert.equal((await call('/culture/tari-remo-2', { token, method: 'PATCH', body: { status: 'Draf' } })).status, 404)
  })

  test('foto: unggah, jadikan sampul, urutan hanya dari foto materi, hapus ikut menghapus berkas', async () => {
    const token = await login('admin', 'admin123')
    const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
    const files = () => (fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : [])
    const before = files().length

    const fake = await call('/culture/gamelan/images', { token, method: 'POST', raw: Buffer.from('bukan gambar'), type: 'image/png' })
    assert.equal(fake.status, 400, 'isi berkas dicek, bukan hanya Content-Type')

    const up = await call('/culture/gamelan/images?name=gamelan-asli.png', { token, method: 'POST', raw: PNG, type: 'image/png' })
    assert.equal(up.status, 200)
    const uploaded = up.body.images.at(-1)
    assert.match(uploaded.url, /^\/uploads\/.+gamelan-asli\.png$/)
    assert.equal(files().length, before + 1)

    const cover = await call('/culture/gamelan/images?name=sampul.png&cover=1', { token, method: 'POST', raw: PNG, type: 'image/png' })
    assert.match(cover.body.images[0].url, /sampul\.png$/, 'cover=1 → foto baru jadi sampul')

    const foreign = await call('/culture/gamelan', { token, method: 'PATCH', body: { images: ['wayang', 'https://contoh.test/a.png'] } })
    assert.equal(foreign.status, 400)

    // Lepas foto bawaan "gedung" dan unggahan pertama; berkasnya ikut terhapus, foto bawaan tidak.
    const keep = cover.body.images.map((i) => i.key).filter((k) => k !== 'gedung' && k !== uploaded.key)
    const reordered = await call('/culture/gamelan', { token, method: 'PATCH', body: { images: keep } })
    assert.deepEqual(reordered.body.images.map((i) => i.key), keep)
    assert.equal(files().length, before + 1)

    for (let i = keep.length; i < 8; i++) await call('/culture/gamelan/images', { token, method: 'POST', raw: PNG, type: 'image/png' })
    const full = await call('/culture/gamelan/images', { token, method: 'POST', raw: PNG, type: 'image/png' })
    assert.equal(full.status, 400, 'maksimal 8 foto')

    const uploadedCount = (await call('/culture', { token })).body.find((c) => c.id === 'gamelan').images.filter((i) => i.url).length
    assert.equal(files().length, before + uploadedCount)
    assert.equal((await call('/culture/gamelan', { token, method: 'DELETE' })).status, 204)
    assert.equal(files().length, before, 'berkas unggahan ikut terhapus bersama materinya')
  })

  test('video: tautan atau berkas (saling menggantikan), validasi, hapus ikut menghapus berkas', async () => {
    const token = await login('admin', 'admin123')
    const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(16)])
    const files = () => (fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : [])
    const before = files().length
    assert.equal((await call('/culture', { token })).body.find((c) => c.id === 'ketoprak').video, null)

    const http = await call('/culture/ketoprak/video', { token, method: 'PUT', body: { link: 'http://contoh.test/a.mp4' } })
    assert.equal(http.status, 400)
    assert.ok(http.body.fields.videoLink)
    const link = await call('/culture/ketoprak/video', { token, method: 'PUT', body: { link: 'https://www.youtube.com/watch?v=abc' } })
    assert.deepEqual(link.body.video, { kind: 'link', url: 'https://www.youtube.com/watch?v=abc' })

    const fake = await call('/culture/ketoprak/video', { token, method: 'POST', raw: Buffer.from('bukan video sama sekali'), type: 'video/mp4' })
    assert.equal(fake.status, 400, 'isi berkas dicek, bukan hanya Content-Type')
    assert.equal((await call('/culture/ketoprak/video', { token, method: 'POST', raw: MP4, type: 'video/x-msvideo' })).status, 415)

    const up = await call('/culture/ketoprak/video?name=ketoprak.mp4', { token, method: 'POST', raw: MP4, type: 'video/mp4' })
    assert.equal(up.status, 200)
    assert.equal(up.body.video.kind, 'file', 'berkas menggantikan tautan')
    assert.match(up.body.video.url, /^\/uploads\/.+ketoprak\.mp4$/)
    assert.equal(files().length, before + 1)

    // Tautan menggantikan berkas: berkas lama dihapus dari penyimpanan.
    await call('/culture/ketoprak/video', { token, method: 'PUT', body: { link: 'https://cdn.contoh.test/ketoprak.webm' } })
    assert.equal(files().length, before)
    await call('/culture/ketoprak/video?name=lagi.mp4', { token, method: 'POST', raw: MP4, type: 'video/mp4' })
    const removed = await call('/culture/ketoprak/video', { token, method: 'DELETE' })
    assert.equal(removed.body.video, null)
    assert.equal(files().length, before)
  })
})

describe('kategori acara & data komunitas untuk aplikasi', () => {
  test('kategori acara dipilih admin (kosong = otomatis)', async () => {
    const token = await login('admin', 'admin123')
    const body = { name: 'Uji Kategori Acara', organizer: 'Tim Uji', date: '2026-12-20', start: '19:00', end: '21:00', venue: 'Pendopo Taman Krida Budaya' }
    const bad = await call('/events', { token, method: 'POST', body: { ...body, category: 'Sulap' } })
    assert.ok(bad.body.fields.category)
    const created = await call('/events', { token, method: 'POST', body: { ...body, category: 'Musik' } })
    assert.equal(created.body.category, 'Musik')
    const cleared = await call(`/events/${created.body.id}`, { token, method: 'PUT', body: { ...body, category: '' } })
    assert.equal(cleared.body.category, undefined)
    await call(`/events/${created.body.id}`, { token, method: 'DELETE' })
  })

  test('edit komunitas: profil, jadwal latihan, jumlah pentas; validasi & hak akses', async () => {
    const token = await login('admin', 'admin123')
    const c = (await call('/communities', { token })).body.find((x) => x.status === 'Aktif')
    const bad = await call(`/communities/${c.id}`, { token, method: 'PUT', body: { ...c, category: 'Sulap', schedule: 'Sabtu jam 3' } })
    assert.equal(bad.status, 400)
    assert.ok(bad.body.fields.category && bad.body.fields.schedule)
    const body = { ...c, description: 'Sanggar tari yang rutin pentas.', address: 'Jl. Contoh No. 1', schedule: 'Sabtu | 15.00–17.00\n\nMinggu | 09.00–11.00', performances: '50+ pentas', members: '30' }
    const ok = await call(`/communities/${c.id}`, { token, method: 'PUT', body })
    assert.equal(ok.status, 200)
    assert.equal(ok.body.schedule, 'Sabtu | 15.00–17.00\nMinggu | 09.00–11.00', 'baris kosong dibuang')
    assert.equal(ok.body.members, 30)
    assert.equal(ok.body.performances, '50+ pentas')
    const keuangan = await login('keuangan', 'keuangan123')
    assert.equal((await call(`/communities/${c.id}`, { token: keuangan, method: 'PUT', body })).status, 403)
  })
})

describe('akun pengunjung aplikasi', () => {
  test('lihat, cari, rincian, nonaktifkan (wajib alasan, sesi dicabut), aktifkan kembali, hak akses', async () => {
    const token = await login('admin', 'admin123')
    const now = new Date()
    await pool.execute(
      "INSERT INTO visitors (name, email, phone, city, password_hash, created_at, updated_at) VALUES ('Rina Uji', 'rina.uji@email.com', '081234567890', 'Malang', 'x', ?, ?)",
      [now, now],
    )
    const { id } = await queryOne('SELECT id FROM visitors WHERE email = ?', ['rina.uji@email.com'])
    const future = new Date(Date.now() + 86400000)
    await pool.execute('INSERT INTO visitor_sessions (id, visitor_id, created_at, expires_at) VALUES (?, ?, ?, ?)', ['00000000-0000-4000-8000-000000000001', id, now, future])

    const list = await call('/visitors?page=1&limit=10&q=rina', { token })
    assert.equal(list.body.pagination.total, 1)
    const v = list.body.data[0]
    assert.equal(v.status, 'Aktif')
    assert.equal(v.activeSessions, 1)
    assert.equal((await call('/visitors/stats', { token })).body.active >= 1, true)
    assert.equal((await call(`/visitors/${id}`, { token })).body.activity.orders.length, 0)
    assert.ok((await call('/search?q=rina', { token })).body.results.some((r) => r.type === 'Pengunjung'))

    const noReason = await call(`/visitors/${id}`, { token, method: 'PATCH', body: { status: 'Nonaktif' } })
    assert.equal(noReason.status, 400)
    assert.ok(noReason.body.fields.note)
    const konten = await login('siti.rahma', 'tkbj2026')
    assert.equal((await call('/visitors', { token: konten })).status, 403, 'hanya Administrator utama')

    const off = await call(`/visitors/${id}`, { token, method: 'PATCH', body: { status: 'Nonaktif', note: 'Bukti transfer palsu berulang.' } })
    assert.equal(off.body.status, 'Nonaktif')
    assert.equal(off.body.disabledNote, 'Bukti transfer palsu berulang.')
    assert.equal(off.body.activeSessions, 0, 'semua sesi dicabut')
    assert.equal((await call('/visitors?page=1&status=Nonaktif', { token })).body.data.length, 1)

    const on = await call(`/visitors/${id}`, { token, method: 'PATCH', body: { status: 'Aktif' } })
    assert.equal(on.body.status, 'Aktif')
    assert.equal(on.body.disabledNote, undefined)
    assert.equal((await call('/visitors/abc', { token })).status, 404)
  })
})

describe('pengguna & peran', () => {
  test('peran menentukan hak akses; akun nonaktif langsung ditolak', async () => {
    const admin = await login('admin', 'admin123')
    const staff = (await call('/users', { token: admin })).body
    const bayu = staff.find((s) => s.username === 'bayu.k')
    const nur = staff.find((s) => s.username === 'nur.aini')

    // Admin Acara belum boleh mengubah profil; setelah jadi Admin Konten boleh.
    const bayuToken = await login('bayu.k', 'tkbj2026')
    const { profile } = (await call('/profile', { token: bayuToken })).body
    assert.equal((await call('/profile', { token: bayuToken, method: 'PUT', body: profile })).status, 403)
    await call(`/users/${bayu.id}`, { token: admin, method: 'PATCH', body: { roleKey: 'konten' } })
    assert.equal((await call('/profile', { token: bayuToken, method: 'PUT', body: profile })).status, 200)

    const nurToken = await login('nur.aini', 'tkbj2026')
    await call(`/users/${nur.id}`, { token: admin, method: 'PATCH', body: { status: 'Nonaktif' } })
    assert.equal((await call('/events', { token: nurToken })).status, 401)
    assert.equal((await call('/auth/login', { method: 'POST', body: { username: 'nur.aini', password: 'tkbj2026' } })).status, 403)

    const self = staff.find((s) => s.username === 'admin')
    assert.equal((await call(`/users/${self.id}`, { token: admin, method: 'PATCH', body: { status: 'Nonaktif' } })).status, 409)
  })

  test('tambah staf: akun langsung aktif dengan password awal dan bisa login', async () => {
    const admin = await login('admin', 'admin123')
    const bad = await call('/users', {
      token: admin,
      method: 'POST',
      body: { name: 'Si', email: 'siti.rahma@tkbj.jatimprov.go.id', username: 'nur.aini', roleKey: 'admin', password: 'lemah' },
    })
    assert.equal(bad.status, 400)
    for (const field of ['nama', 'email', 'username', 'peran', 'password']) assert.ok(bad.body.fields[field], field)

    const created = await call('/users', {
      token: admin,
      method: 'POST',
      body: { name: 'Dian Puspita', email: 'dian.p@tkbj.jatimprov.go.id', roleKey: 'sewa', password: 'Rahasia123' },
    })
    assert.equal(created.status, 201)
    assert.equal(created.body.status, 'Aktif')
    assert.equal(created.body.username, 'dian.p', 'username dari email bila dikosongkan')
    assert.equal(created.body.initials, 'DP')
    assert.equal((await prisma.user.findUnique({ where: { username: 'dian.p' } }))!.password_hash.startsWith('$2'), true, 'password di-hash bcrypt')
    const dian = await login('dian.p', 'Rahasia123')
    assert.equal((await call('/rentals', { token: dian })).status, 200)
    const roles = (await call('/users/roles', { token: admin })).body
    assert.equal(roles.roles.find((r) => r.key === 'sewa').staff, 3) // wahyu.h, rina.s, + staf baru

    const custom = await call('/users', {
      token: admin,
      method: 'POST',
      body: { name: 'Eko Wibowo', email: 'eko@tkbj.jatimprov.go.id', username: 'eko.w', roleKey: 'konten', password: 'Rahasia123' },
    })
    assert.equal(custom.body.username, 'eko.w')
    assert.equal((await call('/users', { token: dian, method: 'POST', body: {} })).status, 403, 'hanya Administrator utama')
  })

  test('atur kata sandi staf: sesi lama dicabut, akun Undangan menjadi Aktif', async () => {
    const admin = await login('admin', 'admin123')
    const staff = (await call('/users', { token: admin })).body
    const eko = staff.find((s) => s.username === 'eko.w')
    const ekoToken = await login('eko.w', 'Rahasia123')
    assert.equal((await call(`/users/${eko.id}/password`, { token: admin, method: 'PUT', body: { password: 'pendek' } })).status, 400)
    assert.equal((await call(`/users/${eko.id}/password`, { token: admin, method: 'PUT', body: { password: 'BaruSekali9' } })).status, 200)
    assert.equal((await call('/contents', { token: ekoToken })).status, 401, 'token lama tidak berlaku')
    assert.equal((await call('/auth/login', { method: 'POST', body: { username: 'eko.w', password: 'Rahasia123' } })).status, 401)
    await login('eko.w', 'BaruSekali9')

    await prisma.user.update({ where: { id: BigInt(eko.id) }, data: { status: 'Undangan', password_hash: '!' } })
    const activated = await call(`/users/${eko.id}/password`, { token: admin, method: 'PUT', body: { password: 'Aktivasi123' } })
    assert.equal(activated.body.status, 'Aktif')
    await login('eko.w', 'Aktivasi123')

    const self = staff.find((s) => s.username === 'admin')
    assert.equal((await call(`/users/${self.id}/password`, { token: admin, method: 'PUT', body: { password: 'BaruSekali9' } })).status, 409)
  })

  test('hapus staf: akun, sesi, catatan & dokumen hilang; admin utama dan akun sendiri dilindungi', async () => {
    const admin = await login('admin', 'admin123')
    const staff = (await call('/users', { token: admin })).body
    const eko = staff.find((s) => s.username === 'eko.w')
    const ekoToken = await login('eko.w', 'Aktivasi123')
    assert.equal((await call('/notes', { token: ekoToken, method: 'POST', body: { title: 'Catatan Eko', content: 'Isi catatan yang cukup panjang.' } })).status, 201)

    const removed = await call(`/users/${eko.id}`, { token: admin, method: 'DELETE' })
    assert.equal(removed.status, 204)
    assert.equal(await prisma.user.findUnique({ where: { id: BigInt(eko.id) } }), null)
    assert.equal(await prisma.note.count({ where: { user_id: BigInt(eko.id) } }), 0)
    assert.equal(await prisma.session.count({ where: { user_id: BigInt(eko.id) } }), 0)
    assert.equal((await call('/contents', { token: ekoToken })).status, 401)
    assert.equal((await call(`/users/${eko.id}`, { token: admin, method: 'DELETE' })).status, 404)
    assert.equal((await call('/users/abc', { token: admin, method: 'DELETE' })).status, 404)

    const self = staff.find((s) => s.username === 'admin')
    assert.equal((await call(`/users/${self.id}`, { token: admin, method: 'DELETE' })).status, 409)
    const konten = await login('siti.rahma', 'tkbj2026')
    assert.equal((await call(`/users/${staff.find((s) => s.username === 'dian.p').id}`, { token: konten, method: 'DELETE' })).status, 403)
  })
})

describe('pengaturan', () => {
  test('sakelar notifikasi, durasi sesi, dan batas percobaan login berlaku', async () => {
    const admin = await login('admin', 'admin123')
    const { settings } = (await call('/settings', { token: admin })).body
    const bad = await call('/settings', { token: admin, method: 'PUT', body: { ...settings, email: 'bukan-email', maxTickets: '0' } })
    assert.ok(bad.body.fields.email && bad.body.fields.maxTickets)

    await call('/settings', { token: admin, method: 'PUT', body: { ...settings, notifyPayment: false, session: '30 menit', attempts: '3 kali' } })
    const before = (await call('/notifications', { token: admin })).body.items.length
    await call('/orders/TK-1026-0125/verify', { token: admin, method: 'POST' })
    assert.equal((await call('/notifications', { token: admin })).body.items.length, before)

    const fresh = await call('/auth/login', { method: 'POST', body: { username: 'lestari.ayu', password: 'tkbj2026' } })
    assert.equal(fresh.body.expiresIn, '30m')
    for (let i = 0; i < 3; i++) await call('/auth/login', { method: 'POST', body: { username: 'lestari.ayu', password: 'salah-123' } })
    assert.equal((await call('/auth/login', { method: 'POST', body: { username: 'lestari.ayu', password: 'tkbj2026' } })).status, 429)

    const reset = await call('/settings/reset', { token: admin, method: 'POST' })
    assert.equal(reset.body.settings.attempts, '5 kali')
  })
})

describe('dashboard', () => {
  test('ringkasan periode dan pencarian', async () => {
    const token = await login('admin', 'admin123')
    const oct = await call('/dashboard/summary?period=2026-10', { token })
    assert.equal(oct.status, 200)
    assert.equal(oct.body.metrics.events.total, 11) // 10 acara contoh + Sendratari Ramayana (asli, 16/10)
    assert.equal(oct.body.previous.key, '2026-09')
    assert.equal(oct.body.previousMetrics.events.total, 4)
    assert.equal((await call('/dashboard/summary?period=abc', { token })).status, 400)

    const search = await call('/search?q=wayang', { token })
    assert.ok(search.body.results.some((r) => r.type === 'Acara'))

    const page1 = await call('/activity?limit=3', { token })
    const page2 = await call(`/activity?limit=3&before=${page1.body.nextCursor}`, { token })
    assert.ok(page2.body.items.every((a) => a.id < page1.body.items.at(-1).id))
  })
})

// Memakai akun rina.s: rina.aini sudah dinonaktifkan oleh tes "pengguna & peran" di atas.
describe('catatan staf (Modul 02)', () => {
  test('validasi server menolak data tidak valid walau validasi klien dilewati', async () => {
    const token = await login('rina.s', 'tkbj2026')
    const bad = await call('/notes', { token, method: 'POST', body: { title: 'ab', content: 'x'.repeat(501), status: 'Rahasia' } })
    assert.equal(bad.status, 400)
    assert.deepEqual(Object.keys(bad.body.fields).sort(), ['content', 'status', 'title'])
    assert.equal((await call('/notes', { method: 'POST', body: { title: 'Tanpa login' } })).status, 401)
  })

  test('isolasi data: staf hanya melihat & mengubah catatannya sendiri (anti-IDOR)', async () => {
    const rina = await login('rina.s', 'tkbj2026')
    const siti = await login('siti.rahma', 'tkbj2026')
    // userId di body diabaikan: pemilik selalu diambil dari token.
    const created = await call('/notes', { token: rina, method: 'POST', body: { title: 'Catatan rahasia Rina', userId: 1 } })
    assert.equal(created.status, 201)
    const rinaId = (await call('/auth/me', { token: rina })).body.user.id
    assert.equal(created.body.userId, rinaId)
    assert.equal(created.body.status, 'Draf')

    const sitiNotes = (await call('/notes', { token: siti })).body
    assert.ok(sitiNotes.every((n: any) => n.userId !== rinaId))
    assert.equal((await call(`/notes/${created.body.id}`, { token: siti, method: 'PUT', body: { title: 'Dibajak' } })).status, 404)
    assert.equal((await call(`/notes/${created.body.id}`, { token: siti, method: 'DELETE' })).status, 404)

    const edited = await call(`/notes/${created.body.id}`, { token: rina, method: 'PUT', body: { title: 'Catatan Rina (revisi)', status: 'Terpublikasi' } })
    assert.equal(edited.body.title, 'Catatan Rina (revisi)')
    assert.equal((await call(`/notes/${created.body.id}`, { token: rina, method: 'DELETE' })).status, 204)
  })

  test('arsipkan = aksi khusus Administrator utama; admin bisa supervisi semua catatan', async () => {
    const rina = await login('rina.s', 'tkbj2026')
    const admin = await login('admin', 'admin123')
    const note = (await call('/notes', { token: rina, method: 'POST', body: { title: 'Catatan untuk dimoderasi' } })).body
    const forbidden = await call(`/notes/${note.id}/archive`, { token: rina, method: 'PATCH' })
    assert.equal(forbidden.status, 403)
    assert.match(forbidden.body.error, /FORBIDDEN/)

    const all = (await call('/notes?scope=all', { token: admin })).body
    assert.ok(all.some((n: any) => n.id === note.id && n.owner === 'Rina Sari'))
    const archived = await call(`/notes/${note.id}/archive`, { token: admin, method: 'PATCH' })
    assert.equal(archived.body.status, 'Diarsipkan')
  })
})

describe('Pertemuan 11: File Upload & Cloud Storage (Modul 03)', () => {
  const PDF = Buffer.from('%PDF-1.4\n%uji\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')
  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])

  async function uploadFile(token: string | undefined, file: Buffer, name: string, type: string) {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(file)], { type }), name)
    const res = await fetch(`${base}/upload`, { method: 'POST', body: form, headers: token ? { authorization: `Bearer ${token}` } : {} })
    return { status: res.status, body: (await res.json()) as any }
  }

  test('P11-1: menolak upload tanpa autentikasi (401)', async () => {
    assert.equal((await uploadFile(undefined, PDF, 'laporan.pdf', 'application/pdf')).status, 401)
  })

  test('P11-2: berhasil mengunggah PDF & JPG < 5 MB (201) dan file fisik tersimpan', async () => {
    const token = await login('rina.s', 'tkbj2026')
    const pdf = await uploadFile(token, PDF, 'laporan akhir.pdf', 'application/pdf')
    assert.equal(pdf.status, 201)
    assert.equal(pdf.body.data.name, 'laporan akhir.pdf')
    assert.equal(pdf.body.data.fileType, 'application/pdf')
    assert.match(pdf.body.data.url, /^\/uploads\/\d+-[0-9a-f]{8}-laporan_akhir\.pdf$/)
    assert.equal(pdf.body.data.fileKey, undefined)
    const served = await fetch(base.replace('/api', '') + pdf.body.data.url)
    assert.equal(served.status, 200)
    assert.equal(served.headers.get('content-type'), 'application/pdf')
    assert.equal((await uploadFile(token, JPG, 'foto.jpg', 'image/jpeg')).status, 201)
  })

  test('P11-3: menolak tipe file tidak sah (400), termasuk .exe yang mengaku gambar', async () => {
    const token = await login('rina.s', 'tkbj2026')
    const html = await uploadFile(token, Buffer.from('<script>alert(1)</script>'), 'x.html', 'text/html')
    assert.equal(html.status, 400)
    assert.match(html.body.error, /Tipe file tidak diizinkan/)
    const fake = await uploadFile(token, Buffer.from('MZ\x90\x00 bukan gambar'), 'virus.png', 'image/png')
    assert.equal(fake.status, 400)
  })

  test('P11-4: menolak file > 5 MB (400 LIMIT_FILE_SIZE)', async () => {
    const token = await login('rina.s', 'tkbj2026')
    const big = Buffer.concat([PDF, Buffer.alloc(6 * 1024 * 1024)])
    const res = await uploadFile(token, big, 'besar.pdf', 'application/pdf')
    assert.equal(res.status, 400)
    assert.match(res.body.error, /5 MB/)
  })

  test('P11-5 & P11-6: anti-IDOR hapus (404) dan pemilik sah menghapus file fisik (200)', async () => {
    const rina = await login('rina.s', 'tkbj2026')
    const siti = await login('siti.rahma', 'tkbj2026')
    const up = await uploadFile(rina, PDF, 'surat tugas.pdf', 'application/pdf')
    const fileName = up.body.data.url.split('/').pop()
    assert.ok(fs.existsSync(`${uploadsDir}/${fileName}`))

    // Siti tidak melihat dan tidak bisa menghapus dokumen Rina.
    const sitiList = (await call('/upload/list', { token: siti })).body.data
    assert.ok(!sitiList.some((d: any) => d.id === up.body.data.id))
    assert.equal((await call(`/upload/${up.body.data.id}`, { token: siti, method: 'DELETE' })).status, 404)
    assert.ok(fs.existsSync(`${uploadsDir}/${fileName}`))

    const rinaList = (await call('/upload/list', { token: rina })).body
    assert.ok(rinaList.data.some((d: any) => d.id === up.body.data.id))
    assert.equal(rinaList.limits.maxFileSize, 5 * 1024 * 1024)

    assert.equal((await call(`/upload/${up.body.data.id}`, { token: rina, method: 'DELETE' })).status, 200)
    assert.ok(!fs.existsSync(`${uploadsDir}/${fileName}`))
    assert.equal((await fetch(base.replace('/api', '') + up.body.data.url)).status, 404)
    assert.ok(!(await call('/upload/list', { token: rina })).body.data.some((d: any) => d.id === up.body.data.id))
  })

  test('admin boleh melihat & menghapus dokumen staf mana pun (moderasi)', async () => {
    const rina = await login('rina.s', 'tkbj2026')
    const admin = await login('admin', 'admin123')
    const up = await uploadFile(rina, JPG, 'foto panggung.jpg', 'image/jpeg')
    const all = (await call('/upload/list', { token: admin })).body.data
    assert.ok(all.some((d: any) => d.id === up.body.data.id && d.owner === 'Rina Sari'))
    assert.equal((await call(`/upload/${up.body.data.id}`, { token: admin, method: 'DELETE' })).status, 200)
  })
})

describe('CHECK POINT 11: middleware auth, peran, dan pembatas', () => {
  /** Server Express kecil untuk menguji satu middleware secara terpisah. */
  const mini = async (setup: (a: express.Express) => void) => {
    const a = express()
    setup(a)
    a.use(errorHandler)
    const s = a.listen(0)
    await new Promise((r) => s.once('listening', r))
    after(() => s.close())
    return `http://localhost:${(s.address() as AddressInfo).port}`
  }

  test('rateLimiter: permintaan ke-(max+1) ditolak 429 + Retry-After', async () => {
    const url = await mini((a) => a.get('/x', rateLimit({ windowMs: 60_000, max: 2, message: 'Terlalu sering.' }), (_q, r) => r.json({ ok: true })))
    assert.equal((await fetch(`${url}/x`)).status, 200)
    assert.equal((await fetch(`${url}/x`)).status, 200)
    const blocked = await fetch(`${url}/x`)
    assert.equal(blocked.status, 429)
    assert.ok(Number(blocked.headers.get('retry-after')) > 0)
    assert.match((await blocked.json()).error, /Terlalu sering/)
  })

  test('rateLimiter skipSuccessful: hanya permintaan gagal yang dihitung (login benar tidak membuat terkunci)', async () => {
    const url = await mini((a) =>
      a.get('/login/:ok', rateLimit({ windowMs: 60_000, max: 2, skipSuccessful: true, message: 'Terlalu sering.' }), (q, r) => {
        r.status(q.params.ok === '1' ? 200 : 401).json({})
      }),
    )
    for (let i = 0; i < 5; i++) assert.equal((await fetch(`${url}/login/1`)).status, 200)
    assert.equal((await fetch(`${url}/login/0`)).status, 401)
    assert.equal((await fetch(`${url}/login/0`)).status, 401)
    assert.equal((await fetch(`${url}/login/0`)).status, 429)
  })

  test('authMiddleware memasang req.user; requireRole membaca peran dari token, bukan dari klien', async () => {
    const url = await mini((a) => a.get('/admin-saja', authMiddleware, requireRole('admin'), (q, r) => r.json(q.user)))
    const asAdmin = await fetch(`${url}/admin-saja?role=admin`, { headers: { authorization: `Bearer ${await login('admin', 'admin123')}` } })
    assert.equal(asAdmin.status, 200)
    const user = await asAdmin.json()
    assert.equal(user.username, 'admin')
    assert.equal(user.role, 'admin')
    assert.ok(user.sessionId)
    const asKonten = await fetch(`${url}/admin-saja?role=admin`, { headers: { authorization: `Bearer ${await login('siti.rahma', 'tkbj2026')}` } })
    assert.equal(asKonten.status, 403)
    assert.equal((await fetch(`${url}/admin-saja`)).status, 401)
  })

  test('route Pengguna & Pengaturan khusus Administrator utama (requireRole)', async () => {
    const keuangan = await login('keuangan', 'keuangan123')
    assert.equal((await call('/users', { token: keuangan })).status, 403)
    assert.equal((await call('/settings', { token: keuangan })).status, 403)
    assert.equal((await call('/users', { token: await login('admin', 'admin123') })).status, 200)
  })

  test('Prisma: skema & migration sudah diterapkan di database test', async () => {
    const migrations = await prisma.$queryRaw<{ migration_name: string }[]>`SELECT migration_name FROM _prisma_migrations ORDER BY migration_name`
    assert.deepEqual(migrations.map((m) => m.migration_name), ['0_init', '1_blob_file_urls', '2_event_image', '3_culture_topics', '4_culture_video', '5_admin_managed_fields', '6_visitor_status', '7_ai_audit_logs', '8_facility_names_photos'])
    assert.equal(await prisma.user.count(), (await call('/users', { token: await login('admin', 'admin123') })).body.length)
  })
})

describe('CHECK POINT 11 bagian 5: keamanan, error & logging', () => {
  /** Permintaan ke API utama dengan Response lengkap (header ikut diperiksa). */
  const send = (path: string, init: RequestInit = {}) => fetch(base + path, init)
  const json = { 'content-type': 'application/json' }

  /** Server Express kecil dengan logger permintaan yang menulis ke memori, untuk memeriksa isi log. */
  const loggedApp = async (setup: (a: express.Express) => void) => {
    const lines: any[] = []
    const memoryLogger = pino({ ...loggerOptions, level: 'info' }, { write: (line: string) => lines.push(JSON.parse(line)) })
    const a = express()
    a.use(createRequestLogger(memoryLogger))
    setup(a)
    a.use(errorHandler)
    const s = a.listen(0)
    await new Promise((r) => s.once('listening', r))
    after(() => s.close())
    return { url: `http://localhost:${(s.address() as AddressInfo).port}`, lines, memoryLogger }
  }

  test('Helmet memasang header keamanan dan X-Powered-By disembunyikan', async () => {
    const res = await send('/auth/me')
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.ok(res.headers.get('x-frame-options'))
    assert.ok(res.headers.get('content-security-policy'))
    assert.equal(res.headers.get('x-powered-by'), null)
  })

  test('input salah → 400 yang jelas (bukan 500), lengkap dengan requestId', async () => {
    const headers = { ...json, 'x-forwarded-for': '198.51.100.1' }
    const bad = await send('/auth/login', { method: 'POST', headers, body: JSON.stringify({ username: '', password: '' }) })
    assert.equal(bad.status, 400)
    const body = await bad.json()
    assert.ok(body.fields.username && body.fields.password)
    assert.equal(body.requestId, bad.headers.get('x-request-id'))

    const broken = await send('/auth/login', { method: 'POST', headers, body: '{rusak' })
    assert.equal(broken.status, 400)
    assert.equal((await broken.json()).error, 'Format JSON tidak valid.')
  })

  test('belum login 401, tidak berhak 403, data tidak ada 404, rute tidak dikenal 404', async () => {
    assert.equal((await call('/events')).status, 401)
    assert.equal((await call('/users', { token: await login('keuangan', 'keuangan123') })).status, 403)
    const admin = await login('admin', 'admin123')
    const missing = await call('/events/999999', { token: admin })
    assert.equal(missing.status, 404)
    assert.match(missing.body.error, /tidak ditemukan/)
    const unknown = await call('/rute-yang-tidak-ada', { token: admin })
    assert.equal(unknown.status, 404)
    assert.equal(unknown.body.error, 'Endpoint tidak ditemukan.')
  })

  test('error tak terduga di handler async → 500 umum tanpa stack trace; detail hanya di log', async () => {
    const { url, lines } = await loggedApp((a) =>
      a.get('/meledak', async () => {
        await Promise.resolve()
        throw new Error('Koneksi DB gagal: password=rahasia123')
      }),
    )
    const res = await fetch(`${url}/meledak?token=abc`, { headers: { authorization: 'Bearer token-rahasia', 'x-request-id': 'uji-500-abc' } })
    assert.equal(res.status, 500)
    const text = await res.text()
    assert.deepEqual(JSON.parse(text), { error: 'Terjadi kesalahan pada server.', requestId: 'uji-500-abc' })
    assert.doesNotMatch(text, /rahasia|stack|\.ts/)

    await new Promise((r) => setImmediate(r))
    const entry = lines.find((l) => l.requestId === 'uji-500-abc')
    assert.ok(entry, 'baris log permintaan memakai request ID yang sama')
    assert.equal(entry.level, 50)
    assert.deepEqual(entry.req, { method: 'GET', path: '/meledak' })
    assert.equal(entry.res.statusCode, 500)
    assert.equal(typeof entry.responseTime, 'number')
    assert.match(entry.err.stack, /Koneksi DB gagal/)
    // Header Authorization dan query string tidak ikut tercatat.
    assert.doesNotMatch(JSON.stringify(lines), /token-rahasia|token=abc/)
  })

  test('log menyensor password, token, dan header Authorization', async () => {
    const { lines, memoryLogger } = await loggedApp(() => {})
    memoryLogger.info({ body: { password: 'Rahasia123', token: 'abc' }, headers: { authorization: 'Bearer xyz' } }, 'uji sensor')
    const entry = lines.find((l) => l.msg === 'uji sensor')
    assert.equal(entry.body.password, '[disensor]')
    assert.equal(entry.body.token, '[disensor]')
    assert.equal(entry.headers.authorization, '[disensor]')
  })

  test('request ID dibuat baru bila tidak ada/tidak valid, dipakai ulang bila valid', async () => {
    const fresh = await send('/auth/me')
    assert.match(fresh.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/)
    const reused = await send('/auth/me', { headers: { 'x-request-id': 'dari-proxy-123' } })
    assert.equal(reused.headers.get('x-request-id'), 'dari-proxy-123')
    assert.equal((await reused.json()).requestId, 'dari-proxy-123')
    const invalid = await send('/auth/me', { headers: { 'x-request-id': '<script> alert(1)' } })
    assert.match(invalid.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/)
  })

  test('rate limit umum di /api; batas login dihitung per IP pengguna di balik proxy (429)', async () => {
    assert.equal((await send('/auth/me')).headers.get('ratelimit-limit'), String(config.rateLimit.max))

    const loginFrom = (ip: string) =>
      send('/auth/login', { method: 'POST', headers: { ...json, 'x-forwarded-for': ip }, body: JSON.stringify({ username: 'uji', password: '1' }) })
    for (let i = 0; i < 20; i++) assert.equal((await loginFrom('203.0.113.10')).status, 400)
    const blocked = await loginFrom('203.0.113.10')
    assert.equal(blocked.status, 429)
    assert.ok(Number(blocked.headers.get('retry-after')) > 0)
    // Pengguna lain (IP berbeda) di balik proxy yang sama tidak ikut terblokir.
    assert.equal((await loginFrom('203.0.113.11')).status, 400)
  })
})

describe('performa: paginasi server & ringkasan transaksi', () => {
  test('GET /orders?page=&limit= memotong data di database dan mengembalikan info halaman', async () => {
    const token = await login('admin', 'admin123')
    const total = (await queryOne('SELECT COUNT(*) AS n FROM orders', [])).n
    const first = await call('/orders?page=1&limit=3', { token })
    assert.equal(first.status, 200)
    assert.equal(first.body.data.length, Math.min(3, total))
    assert.deepEqual(first.body.pagination, { page: 1, limit: 3, total, totalPages: Math.ceil(total / 3) })
    const second = await call('/orders?page=2&limit=3', { token })
    assert.ok(second.body.data.every((o) => !first.body.data.some((p) => p.id === o.id)), 'halaman 2 tidak mengulang baris halaman 1')

    // limit dibatasi maks. 100; nilai tidak valid kembali ke bawaan (halaman 1, 10 baris).
    assert.equal((await call('/orders?page=1&limit=100000', { token })).body.pagination.limit, 100)
    assert.deepEqual((await call('/orders?page=abc&limit=-5', { token })).body.pagination.page, 1)
    assert.equal((await call('/orders?page=abc&limit=-5', { token })).body.pagination.limit, 10)
    // Tanpa ?page → array biasa seperti sebelumnya (widget Beranda).
    assert.ok(Array.isArray((await call('/orders?limit=5', { token })).body))
  })

  test('filter ikut dihitung di total; status tiket & metode bayar', async () => {
    const token = await login('admin', 'admin123')
    const lunas = (await queryOne("SELECT COUNT(*) AS n FROM orders WHERE type = 'Tiket' AND payment = 'Lunas'", [])).n
    const aktif = await call('/orders?page=1&limit=100&type=Tiket&ticket=aktif', { token })
    assert.equal(aktif.body.pagination.total, lunas)
    assert.ok(aktif.body.data.every((o) => o.ticket.status === 'Tiket aktif'))
    const belum = await call('/orders?page=1&limit=100&type=Tiket&ticket=belum', { token })
    assert.ok(belum.body.data.every((o) => o.ticket.status === 'Belum terbit'))

    const transfer = await call('/orders?page=1&limit=100&method=Transfer', { token })
    assert.ok(transfer.body.data.every((o) => o.method?.startsWith('Transfer')))
    // Karakter wildcard LIKE dari pengguna tidak dianggap pola.
    assert.equal((await call('/orders?page=1&method=%25', { token })).body.pagination.total, 0)
  })

  test('GET /orders/stats dihitung dari seluruh data, hanya untuk modul Transaksi', async () => {
    const token = await login('admin', 'admin123')
    const stats = (await call('/orders/stats', { token })).body
    const waiting = (await queryOne("SELECT COUNT(*) AS n FROM orders WHERE payment = 'Menunggu bayar'", [])).n
    const verify = (await queryOne("SELECT COUNT(*) AS n FROM orders WHERE payment = 'Perlu verifikasi'", [])).n
    assert.equal(stats.waiting, waiting)
    assert.equal(stats.verify, verify)
    assert.equal(stats.month.key, config.today.slice(0, 7))
    const konten = await login('siti.rahma', 'tkbj2026') // tanpa akses Transaksi
    assert.equal((await call('/orders/stats', { token: konten })).status, 403)
  })
})

describe('produksi: health check', () => {
  test('GET /health (tanpa /api) mengecek koneksi MySQL', async () => {
    const res = await fetch(base.replace(/\/api$/, '/health'))
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const body = await res.json()
    assert.equal(body.ok, true)
    assert.equal(body.database, 'up')
    assert.equal(typeof body.dbLatencyMs, 'number')
    // /api/health memakai handler yang sama.
    assert.equal((await call('/health')).body.database, 'up')
  })
})

describe('laporan transaksi: PDF & Excel', () => {
  const fetchFile = async (path: string, token: string) => {
    const res = await fetch(base + path, { headers: { authorization: `Bearer ${token}` } })
    return { status: res.status, type: res.headers.get('content-type') ?? '', name: res.headers.get('content-disposition') ?? '', data: Buffer.from(await res.arrayBuffer()) }
  }
  const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length

  test('Excel: sheet Transaksi sesuai filter + baris total, sheet Ringkasan per status', async () => {
    const ExcelJS = (await import('exceljs')).default
    const admin = await login('admin', 'admin123')
    const file = await fetchFile('/orders/export.xlsx?type=Tiket', admin)
    assert.equal(file.status, 200)
    assert.match(file.type, /spreadsheetml/)
    assert.match(file.name, /transaksi-tkbj-\d{4}-\d{2}-\d{2}\.xlsx/)

    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(file.data as any)
    const ws = wb.getWorksheet('Transaksi')!
    assert.match(String(ws.getCell('A2').value), /Jenis: Tiket/)
    assert.equal(ws.getRow(4).getCell(1).value, 'ID')
    const ids: string[] = []
    for (let r = 5; r < ws.rowCount; r++) ids.push(String(ws.getRow(r).getCell(1).value))
    const expected = (await call('/orders?type=Tiket&limit=500', { token: admin })).body
    assert.deepEqual(ids, expected.map((o: any) => o.id))
    const total = ws.getRow(ws.rowCount).getCell(7).value as any
    assert.equal(total.result, expected.reduce((s: number, o: any) => s + o.amount, 0))
    const summary = wb.getWorksheet('Ringkasan')!
    assert.deepEqual(summary.getColumn(1).values.slice(1), ['Status pembayaran', 'Lunas', 'Perlu verifikasi', 'Menunggu bayar', 'Total'])
  })

  test('PDF: berkas valid, tanpa halaman kosong; hak akses sama dengan CSV', async () => {
    const admin = await login('admin', 'admin123')
    const file = await fetchFile('/orders/export.pdf', admin)
    assert.equal(file.status, 200)
    assert.equal(file.type, 'application/pdf')
    assert.equal(file.data.subarray(0, 5).toString(), '%PDF-')
    assert.ok(pageCount(file.data) >= 1)

    const { buildOrdersPdf } = await import('../src/lib/orderReport')
    const meta = { filter: '', generatedAt: new Date(), by: 'Uji' }
    assert.equal(pageCount(await buildOrdersPdf([], meta)), 1)
    const many = Array.from({ length: 60 }, (_, i) => ({
      id: `TK-${i}`, type: 'Tiket', customer: 'Pemesan Uji', service: 'Pagelaran Wayang Kulit', serviceDate: '2026-10-02',
      qty: 1, amount: 50000, payment: 'Lunas', method: 'QRIS', createdAt: new Date().toISOString(),
    })) as any
    const pages = pageCount(await buildOrdersPdf(many, meta))
    assert.ok(pages >= 2 && pages <= 4, `60 baris → ${pages} halaman (nomor halaman tidak boleh menambah halaman kosong)`)

    // URL tanpa ekstensi (dipakai tombol Unduh laporan) → berkas & nama yang sama.
    for (const [format, type] of [['pdf', 'application/pdf'], ['xlsx', 'spreadsheetml'], ['csv', 'text/csv']]) {
      const viaQuery = await fetchFile(`/orders/export?format=${format}`, admin)
      assert.equal(viaQuery.status, 200, format)
      assert.ok(viaQuery.type.includes(type), format)
      assert.ok(viaQuery.name.endsWith(`.${format}`), viaQuery.name)
      assert.ok(viaQuery.data.length > 0)
    }
    assert.equal((await fetchFile('/orders/export?format=exe', admin)).status, 400)

    const konten = await login('siti.rahma', 'tkbj2026') // tanpa akses modul Transaksi
    assert.equal((await fetchFile('/orders/export.pdf', konten)).status, 403)
    assert.equal((await fetchFile('/orders/export.xlsx', konten)).status, 403)
  })
})
