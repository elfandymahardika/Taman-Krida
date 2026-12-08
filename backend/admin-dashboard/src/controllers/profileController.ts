import { Request, Response } from 'express';
import { logActivity } from '../lib/activity';
import { assertValid, badRequest, FieldErrors, HttpError, notFound, queryText } from '../lib/http';
import { matchesSignature, MAX_FILE_SIZE } from '../middleware/upload.middleware';
import {
  createFacility,
  Facility,
  facilityNameTaken,
  findFacilityById,
  listFacilities,
  setFacilityImage,
  toFacility,
  updateFacility,
} from '../models/facilityModel';
import { readKv, writeKv } from '../models/kvModel';
import { storageService } from '../services/storage.service';
import { slug } from './communityController';

const str = (v: unknown) => String(v ?? '').trim();

async function profilePayload() {
  const kv = await readKv('profile');
  return { profile: kv?.value, updatedAt: kv?.updatedAt, updatedBy: kv?.updatedBy };
}

/** Profil lembaga yang tampil di aplikasi publik. */
export const getProfile = async (_req: Request, res: Response) => {
  res.json(await profilePayload());
};

/** Data sudah divalidasi validateProfile → req.body.profile. */
export const saveProfile = async (req: Request, res: Response) => {
  await writeKv('profile', req.body.profile, res.locals.user.name);
  await logActivity('content', 'Profil TKBJ diperbarui', `${res.locals.user.name} · tampil di aplikasi publik`);
  res.json(await profilePayload());
};

/** Validasi area. Nama area yang dipakai acara & sewa dikunci agar data lama tetap cocok. */
async function validateFacility(body: Record<string, any>, current?: Facility) {
  const f = {
    name: str(body.name),
    capacity: body.capacity === '' || body.capacity == null ? null : Number(body.capacity),
    purpose: str(body.purpose),
    note: str(body.note) || null,
    // Tarif sewa hanya untuk area yang dipakai sewa (bookable); dikirim sebagai angka Rp.
    rentalRate: current?.bookable && body.rentalRate !== undefined ? Number(body.rentalRate) : undefined,
  };
  const errors: FieldErrors = {};
  if (current?.bookable && f.name !== current.name) errors.name = 'Nama fasilitas yang dipakai acara & sewa tidak dapat diubah.';
  else if (f.name.length < 3) errors.name = 'Nama area minimal 3 karakter.';
  else if (await facilityNameTaken(f.name, current?.id)) errors.name = 'Area dengan nama ini sudah ada.';
  if (f.capacity !== null && (!Number.isInteger(f.capacity) || f.capacity < 0)) errors.capacity = 'Kapasitas harus bilangan bulat ≥ 0.';
  if (!f.purpose) errors.purpose = 'Fungsi utama wajib diisi.';
  if (f.rentalRate !== undefined && (!Number.isInteger(f.rentalRate) || f.rentalRate < 0 || f.rentalRate > 1_000_000_000))
    errors.rentalRate = 'Tarif sewa harus bilangan bulat Rp0–Rp1.000.000.000.';
  assertValid(errors);
  return f;
}

export const getFacilities = async (_req: Request, res: Response) => {
  res.json((await listFacilities()).map(toFacility));
};

export const addFacility = async (req: Request, res: Response) => {
  const f = await validateFacility(req.body ?? {});
  let id = slug(f.name, 'area');
  while (await findFacilityById(id)) id = `${slug(f.name, 'area')}-${Math.random().toString(36).slice(2, 6)}`;
  await createFacility({ id, ...f });
  await logActivity('content', 'Area baru ditambahkan', `${res.locals.user.name} · ${f.name}`);
  res.status(201).json(toFacility((await findFacilityById(id))!));
};

export const editFacility = async (req: Request<{ id: string }>, res: Response) => {
  const current = await findFacilityById(req.params.id);
  if (!current) throw notFound('Area');
  const f = await validateFacility(req.body ?? {}, current);
  await updateFacility(current.id, f);
  await logActivity('content', 'Data area diperbarui', `${res.locals.user.name} · ${f.name}`);
  res.json(toFacility((await findFacilityById(current.id))!));
};

/** Format foto area yang diterima (isi berkas juga dicek, bukan hanya Content-Type). */
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const IMAGE_ERROR = 'Foto harus berformat JPG, PNG, atau WEBP.';

/** Berkas lama gagal dihapus tidak boleh menggagalkan permintaan (data area sudah benar). */
const removeStoredImage = (key: string) => storageService.deleteFile(key).catch(() => undefined);

/**
 * Unggah/ganti foto asli area: POST /api/facilities/:id/image, isi permintaan = berkas mentah
 * (image/jpeg|png|webp, maks. 5 MB) dibaca express.raw() di routes/api.ts. Disimpan di Vercel Blob
 * folder "fasilitas" atau uploads/; foto lama dihapus. Tampil di dashboard dan aplikasi pengunjung.
 */
export const uploadFacilityImage = async (req: Request<{ id: string }>, res: Response) => {
  const current = await findFacilityById(req.params.id);
  if (!current) throw notFound('Area');
  const mime = String(req.get('content-type') ?? '').split(';')[0].toLowerCase();
  if (!IMAGE_TYPES.includes(mime) || !Buffer.isBuffer(req.body)) throw new HttpError(415, IMAGE_ERROR);
  if (!req.body.length) throw badRequest('Pilih berkas foto.', { gambar: 'Pilih berkas foto.' });
  if (req.body.length > MAX_FILE_SIZE) throw badRequest('Ukuran foto maksimal 5 MB.', { gambar: 'Maksimal 5 MB.' });
  if (!matchesSignature(mime, req.body)) throw badRequest(IMAGE_ERROR, { gambar: 'Isi berkas bukan gambar yang valid.' });

  const stored = await storageService.uploadFile(req.body, queryText(req.query.name) || `fasilitas-${current.id}`, mime, 'fasilitas');
  try {
    await setFacilityImage(current.id, stored.fileKey);
  } catch (error) {
    // Rollback anti-file yatim: berkas baru dihapus bila data gagal disimpan.
    await removeStoredImage(stored.fileKey);
    throw error;
  }
  if (current.image) await removeStoredImage(current.image);
  await logActivity('content', 'Foto area diperbarui', `${res.locals.user.name} · ${current.name}`);
  res.json(toFacility((await findFacilityById(current.id))!));
};

/** Hapus foto unggahan area: aplikasi kembali memakai foto bawaannya. */
export const removeFacilityImage = async (req: Request<{ id: string }>, res: Response) => {
  const current = await findFacilityById(req.params.id);
  if (!current) throw notFound('Area');
  if (current.image) {
    await setFacilityImage(current.id, null);
    await removeStoredImage(current.image);
    await logActivity('content', 'Foto area dihapus', `${res.locals.user.name} · ${current.name}`);
  }
  res.json(toFacility((await findFacilityById(current.id))!));
};
