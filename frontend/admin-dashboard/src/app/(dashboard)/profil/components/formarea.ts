import { useOverlay } from '@/components/overlay'
import { mutate, upload } from '@/lib/api'
import { rupiah } from '@/data/format'
import { pickedImage, validateEventImage } from '@/data/events'

const KEEP_PHOTO = 'Pertahankan foto saat ini'
const REMOVE_PHOTO = 'Hapus foto'

/**
 * Simpan area lalu fotonya: data dikirim sebagai JSON, foto asli diunggah terpisah ke
 * POST /facilities/:id/image (berkas mentah). Bila unggahan gagal, data area tetap tersimpan.
 */
async function saveArea(a: any, data: Record<string, any>) {
  const { gambar, gambarAksi, ...fields } = data
  const saved = a ? await mutate(`/facilities/${a.id}`, { method: 'PUT', body: fields }) : await mutate('/facilities', { method: 'POST', body: fields })
  const file = pickedImage(gambar)
  if (file) await upload(`/facilities/${saved.id}/image?name=${encodeURIComponent(file.name)}`, file).promise
  else if (gambarAksi === REMOVE_PHOTO) await mutate(`/facilities/${saved.id}/image`, { method: 'DELETE' })
  return saved
}

/** Kalimat ringkas kapasitas + fungsi area. */
export const describe = (a) =>
  [a.capacity !== undefined && `Kapasitas ${a.capacity} orang`, a.purpose, a.bookable && (a.rentalRate !== undefined ? `Sewa ${rupiah(a.rentalRate)}` : 'Tarif sewa belum diisi')]
    .filter(Boolean)
    .join(' · ')

/** Modal tambah/edit area fasilitas. Tanpa argumen = tambah area baru. */
export function useFormArea() {
  const overlay = useOverlay()

  return (a?) =>
    overlay.showForm({
      title: a ? 'Edit area' : 'Tambah area',
      subtitle: a ? (a.bookable ? `${a.name} · dipakai acara & sewa, nama dikunci` : a.name) : 'Area baru tampil di daftar fasilitas aplikasi publik.',
      success: a ? 'Data area berhasil diperbarui' : 'Data area berhasil ditambahkan',
      validate: (d) => {
        const image = validateEventImage(d.gambar)
        return image ? { gambar: image } : {}
      },
      fields: [
        {
          name: 'name',
          label: 'Nama area / fasilitas',
          defaultValue: a?.name,
          placeholder: 'Contoh: Ruang Latihan Tari',
          required: true,
          readOnly: a?.bookable,
          hint: a?.bookable ? 'Nama dipakai pada data acara & sewa sehingga tidak dapat diubah.' : undefined,
        },
        { name: 'capacity', label: 'Kapasitas', type: 'number', min: 0, defaultValue: a?.capacity ?? '', placeholder: 'Jumlah orang (opsional)' },
        { name: 'purpose', label: 'Fungsi utama', defaultValue: a?.purpose, placeholder: 'Contoh: Pertunjukan tradisi', required: true },
        { name: 'note', label: 'Catatan', defaultValue: a?.note, placeholder: 'Opsional' },
        ...(a?.bookable
          ? [
              {
                name: 'rentalRate',
                label: 'Tarif sewa per pemakaian (Rp)',
                type: 'number',
                min: 0,
                step: 50000,
                defaultValue: a.rentalRate ?? '',
                required: true,
                hint: 'Ditagihkan ke penyewa saat sewa disetujui dan tampil di menu Sewa Gedung aplikasi.',
              },
            ]
          : []),
        {
          name: 'gambar',
          label: a?.imageUrl ? 'Ganti foto area' : 'Foto asli area',
          type: 'file',
          accept: 'image/jpeg,image/png,image/webp',
          hint: 'Foto tempat yang sebenarnya · JPG, PNG, atau WEBP, maks. 5 MB. Tampil di Profil & Denah aplikasi pengunjung.',
        },
        ...(a?.imageUrl
          ? [{ name: 'gambarAksi', label: 'Foto saat ini', as: 'select' as const, options: [KEEP_PHOTO, REMOVE_PHOTO], defaultValue: KEEP_PHOTO }]
          : []),
      ],
      onSubmit: (d) => saveArea(a, d),
    })
}
