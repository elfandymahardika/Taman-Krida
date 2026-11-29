'use client'

import { Plus } from 'lucide-react'
import { PageHeader, Period } from '@/components/ui'
import { useOverlay } from '@/components/overlay'
import { mutate } from '@/lib/api'
import { PASSWORD_HINT, PasswordSchema, USERNAME_RE } from '@/lib/validation/auth'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Validasi cepat di form; backend tetap memeriksa ulang (userController.createStaff). */
function validateStaff(d: Record<string, any>) {
  const errors: Record<string, string> = {}
  if (String(d.nama ?? '').trim().length < 3) errors.nama = 'Nama minimal 3 karakter.'
  if (!EMAIL_RE.test(String(d.email ?? '').trim())) errors.email = 'Format email tidak valid.'
  const username = String(d.username ?? '').trim().toLowerCase()
  if (username && (username.length < 3 || !USERNAME_RE.test(username))) errors.username = 'Username 3–30 karakter: huruf kecil, angka, titik, garis bawah.'
  const password = PasswordSchema.safeParse(String(d.password ?? ''))
  if (!password.success) errors.password = password.error.issues[0].message
  else if (d.password !== d.konfirmasi) errors.konfirmasi = 'Konfirmasi password tidak sama.'
  return errors
}

/** Judul halaman + tombol tambah staf admin (peran operasional, akun langsung aktif). */
export default function Hero({ operational }: { operational: any[] }) {
  const overlay = useOverlay()

  const add = () =>
    overlay.showForm({
      title: 'Tambah staf admin',
      subtitle: 'Akun langsung aktif dan bisa dipakai login. Berikan username & password awal kepada staf yang bersangkutan.',
      submitLabel: 'Tambah staf',
      success: 'Staf admin ditambahkan — akun sudah bisa dipakai login',
      validate: validateStaff,
      onSubmit: (d) =>
        mutate('/users', {
          method: 'POST',
          body: {
            name: String(d.nama).trim(),
            email: String(d.email).trim(),
            username: String(d.username ?? '').trim().toLowerCase(),
            roleKey: operational.find((r) => r.label === d.peran)?.key,
            password: d.password,
          },
        }),
      fields: [
        { name: 'nama', label: 'Nama lengkap', required: true, maxLength: 100 },
        { name: 'email', label: 'Alamat email', type: 'email', required: true, placeholder: 'nama@tkbj.jatimprov.go.id' },
        {
          row: [
            { name: 'username', label: 'Username login', placeholder: 'Kosongkan = dari email', maxLength: 30, autoComplete: 'off' },
            { name: 'peran', label: 'Peran', as: 'select', options: operational.map((r) => r.label) },
          ],
        },
        {
          row: [
            { name: 'password', label: 'Password awal', type: 'password', required: true, autoComplete: 'new-password', hint: PASSWORD_HINT },
            { name: 'konfirmasi', label: 'Ulangi password', type: 'password', required: true, autoComplete: 'new-password' },
          ],
        },
      ],
    })

  return (
    <>
      <PageHeader
        title="Pengguna & peran admin"
        subtitle="Atur akun staf, peran, dan hak akses panel administrator TKBJ."
        actions={
          <button className="btn btn--primary" onClick={add} disabled={!operational.length}>
            <Plus strokeWidth={2} /> Tambah staf admin
          </button>
        }
      />
      <Period />
    </>
  )
}
