'use client'

import { useState } from 'react'
import { KeyRound, Trash2 } from 'lucide-react'
import { Badge, Card, DetailRow, Field, Note } from '@/components/ui'
import { useOverlay } from '@/components/overlay'
import { wibDateTime } from '@/data/format'
import { mutate } from '@/lib/api'
import { PASSWORD_HINT, PasswordSchema } from '@/lib/validation/auth'

type Props = {
  staff: any
  roles: any[]
  operational: any[]
  meId?: number
}

/** Detail satu staf: ubah peran, aktifkan/nonaktifkan, atur ulang password, dan hapus akun. */
export default function DetailStaf({ staff: selected, roles, operational, meId }: Props) {
  const overlay = useOverlay()
  const [draftRole, setDraftRole] = useState<string>(selected.roleKey) // peran belum disimpan
  const [busy, setBusy] = useState(false)
  const locked = selected.roleKey === 'admin' || selected.id === meId

  const run = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true)
    try {
      await action()
      overlay.toast(message)
    } catch (err) {
      overlay.toast(err.fields ? Object.values(err.fields)[0] : err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const saveRole = () =>
    run(
      () => mutate(`/users/${selected.id}`, { method: 'PATCH', body: { roleKey: draftRole } }),
      `Peran ${selected.name} diperbarui — hak akses langsung berlaku`,
    )

  const toggleStatus = () => {
    const next = selected.status === 'Nonaktif' ? 'Aktif' : 'Nonaktif'
    run(
      () => mutate(`/users/${selected.id}`, { method: 'PATCH', body: { status: next } }),
      next === 'Aktif' ? 'Akun diaktifkan kembali' : 'Akun dinonaktifkan — sesi staf langsung berakhir',
    )
  }

  const setPassword = () =>
    overlay.showForm({
      title: selected.status === 'Undangan' ? 'Atur password & aktifkan akun' : 'Atur ulang password',
      subtitle: `${selected.name} · ${selected.username}. Sesi login staf saat ini langsung berakhir; berikan password baru kepada staf.`,
      submitLabel: 'Simpan password',
      success: selected.status === 'Undangan' ? 'Password diatur — akun sekarang aktif' : 'Password staf diperbarui',
      validate: (d) => {
        const parsed = PasswordSchema.safeParse(String(d.password ?? ''))
        if (!parsed.success) return { password: parsed.error.issues[0].message }
        return d.password === d.konfirmasi ? {} : { konfirmasi: 'Konfirmasi password tidak sama.' }
      },
      onSubmit: (d) => mutate(`/users/${selected.id}/password`, { method: 'PUT', body: { password: d.password } }),
      fields: [
        { name: 'password', label: 'Password baru', type: 'password', required: true, autoComplete: 'new-password', hint: PASSWORD_HINT },
        { name: 'konfirmasi', label: 'Ulangi password', type: 'password', required: true, autoComplete: 'new-password' },
      ],
    })

  const confirmDelete = () =>
    overlay.showDetail({
      title: 'Hapus akun staf?',
      subtitle: `${selected.name} · ${selected.email}`,
      rows: [
        ['Username', selected.username],
        ['Peran', selected.role],
        ['Ikut terhapus', 'Sesi login, catatan staf, dan dokumen milik akun ini.'],
        ['Tetap tersimpan', 'Riwayat di log aktivitas dan log audit.'],
        ['Catatan', 'Akun yang dihapus tidak dapat dikembalikan. Pilih "Nonaktifkan akun" bila hanya ingin memblokir sementara.'],
      ],
      primaryLabel: 'Hapus akun',
      success: `Akun ${selected.name} dihapus`,
      onPrimary: () => mutate(`/users/${selected.id}`, { method: 'DELETE' }),
    })

  return (
    <Card title="Detail staf & akses" subtitle={selected.email}>
      <div>
        <Badge>{selected.status}</Badge>
      </div>
      <div>
        <DetailRow label="Nama">{selected.name}</DetailRow>
        <DetailRow label="Username login">{selected.username}</DetailRow>
        <DetailRow label="Terakhir aktif">{selected.lastSeenAt ? wibDateTime(selected.lastSeenAt) : 'Belum masuk'}</DetailRow>
      </div>
      <Field
        label="Peran"
        as="select"
        options={(selected.roleKey === 'admin' ? roles : operational).map((r) => r.label)}
        value={roles.find((r) => r.key === draftRole)?.label ?? ''}
        disabled={locked}
        onChange={(e) => setDraftRole(roles.find((r) => r.label === e.target.value).key)}
      />
      <Note>
        {selected.id === meId
          ? 'Ini akun Anda sendiri. Peran dan status akun sendiri tidak dapat diubah.'
          : selected.roleKey === 'admin'
            ? 'Akun Administrator utama dilindungi dan tidak dapat diubah dari halaman ini.'
            : selected.status === 'Undangan'
              ? 'Akun undangan belum punya password. Atur password untuk mengaktifkannya, atau hapus bila tidak dipakai.'
              : 'Perubahan peran langsung berlaku di backend dan tercatat di log aktivitas. Akun nonaktif langsung keluar dari panel.'}
      </Note>
      <div className="btn-row">
        <button className="btn btn--primary" disabled={locked || busy || draftRole === selected.roleKey} onClick={saveRole}>
          Simpan peran
        </button>
        <button className="btn" disabled={locked || busy || selected.status === 'Undangan'} onClick={toggleStatus}>
          {selected.status === 'Nonaktif' ? 'Aktifkan akun' : 'Nonaktifkan akun'}
        </button>
      </div>
      <div className="btn-row">
        <button className="btn" disabled={locked || busy} onClick={setPassword}>
          <KeyRound strokeWidth={1.75} /> {selected.status === 'Undangan' ? 'Atur password & aktifkan' : 'Atur ulang password'}
        </button>
        <button className="btn btn--danger" disabled={locked || busy} onClick={confirmDelete}>
          <Trash2 strokeWidth={1.75} /> Hapus akun
        </button>
      </div>
    </Card>
  )
}
