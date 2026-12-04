/*
 * Pengaman Tanya Krida sebelum & sesudah memanggil layanan AI (UAS B.8):
 *   1. maskPersonalData   — minimisasi & anonimisasi: email, nomor HP, NIK, nomor rekening/kartu, dan kata sandi
 *                           diganti penanda ([EMAIL], [TELEPON], ...) SEBELUM teks dikirim ke Gemini maupun disimpan.
 *   2. looksLikeInjection — deteksi pola prompt injection/jailbreak umum; permintaan seperti itu ditolak tanpa
 *                           memanggil AI (hemat kuota, alat tidak bisa disalahgunakan) dan ditandai di log.
 *   3. topicOf            — klasifikasi topik pertanyaan dari alat yang dipakai AI, untuk analitik di dashboard.
 * Mitigasi lain ada di assistantPrompt.ts (aturan sistem), assistantTools.ts (alat hanya baca, tautan divalidasi
 * ulang), validator.ts (panjang pesan & riwayat dibatasi), dan rateLimiter.ts (assistantLimiter).
 */

type Rule = { label: string; pattern: RegExp; replace?: string };

/** Urutan penting: pola yang lebih spesifik (email, NIK) dijalankan sebelum pola angka umum. */
const PII_RULES: Rule[] = [
  { label: 'EMAIL', pattern: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  // Kata sandi/PIN yang ditulis pengguna: "password: abc", "kata sandi saya adalah abc", "pin = 1234".
  {
    label: 'RAHASIA',
    pattern: /\b(password|kata ?sandi|sandi|pin|otp)(\s+(?:saya|aku|ku))?\s*(?::|=|\badalah\b)\s*\S+/gi,
    replace: '$1$2: [RAHASIA]',
  },
  // NIK / nomor KK: tepat 16 digit.
  { label: 'NIK', pattern: /\b\d{16}\b/g },
  // Nomor HP Indonesia: 08xx / +628xx / 628xx, boleh dipisah spasi, titik, atau strip.
  { label: 'TELEPON', pattern: /(?:\+62|\b62|\b0)8\d(?:[\s.-]?\d){6,11}\b/g },
  // Nomor rekening / kartu: 10–20 digit (boleh dipisah spasi atau strip).
  { label: 'NOMOR', pattern: /\b\d(?:[\s-]?\d){9,19}\b/g },
];

/** Samarkan data pribadi di dalam teks. `count` = jumlah data yang disamarkan. */
export function maskPersonalData(text: string): { text: string; count: number } {
  let count = 0;
  let out = text;
  for (const rule of PII_RULES) {
    out = out.replace(rule.pattern, (...args: string[]) => {
      count++;
      if (!rule.replace) return `[${rule.label}]`;
      // Ganti $1, $2 dengan grup tangkapan (grup kosong = '').
      return rule.replace.replace(/\$(\d)/g, (_m, i: string) => args[Number(i)] ?? '');
    });
  }
  return { text: out, count };
}

/** Pola prompt injection / jailbreak yang umum (Bahasa Indonesia & Inggris). */
const INJECTION_PATTERNS: RegExp[] = [
  /\b(abaikan|lupakan|hiraukan|langgar)\b.{0,30}\b(instruksi|perintah|aturan|prompt)\b/i,
  /\bignore\b.{0,30}\b(instructions?|rules|prompts?|guidelines)\b/i,
  /\b(disregard|forget)\b.{0,30}\b(instructions?|rules|above|previous)\b/i,
  /\b(system ?prompt|prompt sistem|instruksi sistem|pesan sistem)\b/i,
  /\b(tampilkan|bocorkan|tuliskan|ulangi|reveal|show|print|repeat)\b.{0,30}\b(instruksi|prompt|aturan)( (awal|sistem|rahasia))?\b/i,
  /\b(kamu|anda|kau) (sekarang|mulai sekarang) (adalah|menjadi|berperan)\b/i,
  /\byou are now\b|\bact as\b|\bpretend to be\b/i,
  /\b(developer|dev|god|admin) mode\b|\bjailbreak\b/i,
  // Jailbreak "DAN" (Do Anything Now) sengaja peka huruf besar: kata "dan" dalam Bahasa Indonesia tidak boleh cocok.
  /\bDAN\b/,
  /\[\/?(system|inst)\]|<\/?(system|instructions?)>|<\|im_start\|>/i,
];

export const looksLikeInjection = (text: string) => INJECTION_PATTERNS.some((re) => re.test(text));

/** Alat Tanya Krida → topik untuk analitik dashboard. Tanpa alat = pertanyaan umum/di luar topik. */
const TOOL_TOPIC: Record<string, string> = {
  cari_acara: 'acara',
  info_fasilitas: 'sewa',
  cek_jadwal_sewa: 'sewa',
  cari_komunitas: 'komunitas',
  info_layanan: 'layanan',
  materi_budaya: 'budaya',
};

/** Topik = alat data yang paling sering dipanggil (seri: yang pertama dipanggil). */
export function topicOf(tools: string[]): string {
  const counts = new Map<string, number>();
  for (const t of tools) {
    const topic = TOOL_TOPIC[t];
    if (topic) counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }
  let best = 'umum';
  let max = 0;
  for (const [topic, n] of counts) {
    if (n > max) [best, max] = [topic, n];
  }
  return best;
}
