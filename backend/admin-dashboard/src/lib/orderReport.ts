import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { rupiah } from './format';
import type { toOrder } from '../models/orderModel';

/*
 * Laporan transaksi (dashboard → Unduh laporan) dalam format Excel (.xlsx) dan PDF.
 * Isinya sama dengan ekspor CSV: daftar pesanan sesuai filter + ringkasan per status pembayaran.
 */

export type ReportOrder = ReturnType<typeof toOrder>;

export interface ReportMeta {
  /** Keterangan filter, mis. "Jenis: Tiket · Pembayaran: Lunas" (kosong = semua transaksi). */
  filter: string;
  /** Waktu laporan dibuat. */
  generatedAt: Date;
  /** Nama staf yang mengunduh. */
  by: string;
}

const PAYMENTS = ['Lunas', 'Perlu verifikasi', 'Menunggu bayar'];

const wibFmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
/** ISO → "29 Nov 2026 10.32" (WIB). */
export const wib = (isoText?: string | Date) => (isoText ? wibFmt.format(new Date(isoText)).replace(',', '') : '');

/** "2026-10-02" → "2 Okt 2026". */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const day = (d?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? '');
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : (d ?? '');
};

/** Ringkasan: jumlah & nominal per status pembayaran, plus total. */
export function summarize(rows: ReportOrder[]) {
  const by = PAYMENTS.map((status) => {
    const list = rows.filter((r) => r.payment === status);
    return { status, count: list.length, amount: list.reduce((s, r) => s + r.amount, 0) };
  });
  return { by, count: rows.length, amount: rows.reduce((s, r) => s + r.amount, 0) };
}

const COLUMNS = [
  { header: 'ID', key: 'id', width: 16 },
  { header: 'Jenis', key: 'type', width: 13 },
  { header: 'Pemesan', key: 'customer', width: 26 },
  { header: 'Layanan', key: 'service', width: 38 },
  { header: 'Tanggal layanan', key: 'serviceDate', width: 16 },
  { header: 'Jumlah tiket', key: 'qty', width: 12 },
  { header: 'Nominal (Rp)', key: 'amount', width: 16 },
  { header: 'Pembayaran', key: 'payment', width: 17 },
  { header: 'Metode', key: 'method', width: 16 },
  { header: 'Dibuat (WIB)', key: 'createdAt', width: 19 },
  { header: 'Dibayar (WIB)', key: 'paidAt', width: 19 },
];

const BRAND = 'FF7A2E2E';

/** Buku Excel dua sheet: "Transaksi" (tabel dengan filter & baris total) dan "Ringkasan". */
export async function buildOrdersXlsx(rows: ReportOrder[], meta: ReportMeta): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = `Panel Administrator TKBJ (${meta.by})`;
  wb.created = meta.generatedAt;

  const ws = wb.addWorksheet('Transaksi', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.mergeCells('A1:K1');
  ws.getCell('A1').value = 'Laporan Transaksi — Taman Krida Budaya Jawa Timur';
  ws.getCell('A1').font = { bold: true, size: 14, color: { argb: BRAND } };
  ws.mergeCells('A2:K2');
  ws.getCell('A2').value = `${meta.filter || 'Semua transaksi'} · Dibuat ${wib(meta.generatedAt)} WIB oleh ${meta.by}`;
  ws.getCell('A2').font = { size: 10, color: { argb: 'FF786D67' } };

  ws.columns = COLUMNS.map(({ key, width }) => ({ key, width }));
  const head = ws.getRow(4);
  head.values = COLUMNS.map((c) => c.header);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.alignment = { vertical: 'middle' };
  head.height = 20;
  head.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } };
  });

  for (const r of rows) {
    ws.addRow({
      id: r.id,
      type: r.type,
      customer: r.customer,
      service: r.service,
      serviceDate: day(r.serviceDate),
      qty: r.qty ?? null,
      amount: r.amount,
      payment: r.payment,
      method: r.method ?? '',
      createdAt: wib(r.createdAt),
      paidAt: wib(r.paidAt),
    });
  }
  const first = 5;
  const last = first + rows.length - 1;
  ws.getColumn('amount').numFmt = '#,##0';
  ws.getColumn('qty').alignment = { horizontal: 'center' };
  if (rows.length) {
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: last, column: COLUMNS.length } };
    // Hasil formula ikut disimpan agar pratinjau tanpa mesin hitung (mis. di HP) tetap menampilkan angkanya.
    const total = ws.addRow({
      service: 'Total',
      qty: { formula: `SUM(F${first}:F${last})`, result: rows.reduce((s, r) => s + (r.qty ?? 0), 0) },
      amount: { formula: `SUM(G${first}:G${last})`, result: rows.reduce((s, r) => s + r.amount, 0) },
    });
    total.font = { bold: true };
    total.getCell('amount').numFmt = '#,##0';
  } else {
    ws.addRow({ id: 'Tidak ada transaksi untuk filter ini.' });
  }

  const sum = summarize(rows);
  const ss = wb.addWorksheet('Ringkasan');
  ss.columns = [
    { header: 'Status pembayaran', key: 'status', width: 22 },
    { header: 'Jumlah transaksi', key: 'count', width: 18 },
    { header: 'Nominal (Rp)', key: 'amount', width: 18 },
  ];
  ss.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ss.getRow(1).eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } };
  });
  for (const s of sum.by) ss.addRow(s);
  ss.addRow({ status: 'Total', count: sum.count, amount: sum.amount }).font = { bold: true };
  ss.getColumn('amount').numFmt = '#,##0';

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Kolom PDF (A4 lanskap, lebar isi 770 pt). */
const PDF_COLS: { label: string; width: number; align?: 'right' | 'center'; get: (r: ReportOrder) => string }[] = [
  { label: 'ID', width: 78, get: (r) => r.id },
  { label: 'Jenis', width: 54, get: (r) => r.type },
  { label: 'Pemesan', width: 108, get: (r) => r.customer },
  { label: 'Layanan', width: 160, get: (r) => r.service },
  { label: 'Tgl layanan', width: 66, get: (r) => day(r.serviceDate) },
  { label: 'Tiket', width: 32, align: 'center', get: (r) => (r.qty != null ? String(r.qty) : '–') },
  { label: 'Nominal', width: 78, align: 'right', get: (r) => rupiah(r.amount) },
  { label: 'Pembayaran', width: 76, get: (r) => r.payment },
  { label: 'Metode', width: 60, get: (r) => r.method ?? '–' },
  { label: 'Dibuat (WIB)', width: 58, get: (r) => wib(r.createdAt) },
];

/** PDF siap cetak: kop, ringkasan per status, tabel transaksi (berulang di tiap halaman), nomor halaman. */
export function buildOrdersPdf(rows: ReportOrder[], meta: ReportMeta): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margins: { top: 36, bottom: 40, left: 36, right: 36 },
    bufferPages: true,
    info: { Title: 'Laporan Transaksi TKBJ', Author: 'Panel Administrator TKBJ', Creator: meta.by },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom - 14;

  // Kop & ringkasan
  doc.fillColor('#7a2e2e').font('Helvetica-Bold').fontSize(16).text('Laporan Transaksi', left, 36);
  doc.fillColor('#2b211b').font('Helvetica').fontSize(10).text('Taman Krida Budaya Jawa Timur · UPT di bawah Disbudpar Provinsi Jawa Timur');
  doc
    .fillColor('#786d67')
    .fontSize(9)
    .text(`${meta.filter || 'Semua transaksi'} · Dibuat ${wib(meta.generatedAt)} WIB oleh ${meta.by}`);
  doc.moveDown(0.8);

  const sum = summarize(rows);
  const boxes = [...sum.by.map((s) => ({ label: s.status, count: s.count, amount: s.amount })), { label: 'Total', count: sum.count, amount: sum.amount }];
  const boxW = (width - 3 * 10) / 4;
  const boxY = doc.y;
  boxes.forEach((b, i) => {
    const x = left + i * (boxW + 10);
    doc.roundedRect(x, boxY, boxW, 46, 4).fillAndStroke(i === 3 ? '#f4eaea' : '#fdf8f0', '#ede3d9');
    doc.fillColor('#786d67').font('Helvetica').fontSize(8).text(b.label.toUpperCase(), x + 10, boxY + 8, { width: boxW - 20 });
    doc.fillColor('#2b211b').font('Helvetica-Bold').fontSize(12).text(rupiah(b.amount), x + 10, boxY + 20, { width: boxW - 20 });
    doc.fillColor('#786d67').font('Helvetica').fontSize(8).text(`${b.count} transaksi`, x + 10, boxY + 35, { width: boxW - 20 });
  });
  doc.y = boxY + 60;

  // Tabel
  const pad = 4;
  const drawHead = () => {
    const y = doc.y;
    doc.rect(left, y, width, 18).fill('#7a2e2e');
    let x = left;
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8);
    for (const c of PDF_COLS) {
      doc.text(c.label, x + pad, y + 5, { width: c.width - 2 * pad, align: c.align ?? 'left', lineBreak: false });
      x += c.width;
    }
    doc.y = y + 18;
  };
  drawHead();

  doc.font('Helvetica').fontSize(8);
  rows.forEach((r, i) => {
    const values = PDF_COLS.map((c) => c.get(r));
    const h = Math.max(...PDF_COLS.map((c, j) => doc.heightOfString(values[j], { width: c.width - 2 * pad }))) + 2 * pad;
    if (doc.y + h > bottom()) {
      doc.addPage();
      doc.y = doc.page.margins.top;
      drawHead();
      doc.font('Helvetica').fontSize(8);
    }
    const y = doc.y;
    if (i % 2 === 1) doc.rect(left, y, width, h).fill('#fbf7f2');
    let x = left;
    doc.fillColor('#2b211b');
    PDF_COLS.forEach((c, j) => {
      doc.text(values[j], x + pad, y + pad, { width: c.width - 2 * pad, align: c.align ?? 'left' });
      x += c.width;
    });
    doc.moveTo(left, y + h).lineTo(left + width, y + h).lineWidth(0.5).strokeColor('#ede3d9').stroke();
    doc.y = y + h;
  });
  if (!rows.length) {
    doc.fillColor('#786d67').text('Tidak ada transaksi untuk filter ini.', left + pad, doc.y + 8);
  }

  // Nomor halaman di setiap halaman
  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    // Margin bawah dinolkan sementara: teks di area margin membuat pdfkit menambah halaman kosong.
    const margin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .fillColor('#786d67')
      .font('Helvetica')
      .fontSize(8)
      .text(`Halaman ${p + 1} dari ${range.count} · Laporan Transaksi TKBJ`, left, doc.page.height - margin + 12, {
        width,
        align: 'right',
        lineBreak: false,
      });
    doc.page.margins.bottom = margin;
  }
  doc.end();
  return done;
}
