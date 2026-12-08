import { Request, Response } from 'express';
import { assistantSettings } from '../config/env';
import { askGemini } from '../lib/ai/gemini';
import { looksLikeInjection, maskPersonalData, topicOf } from '../lib/aiSafety';
import { ChatTurn, REFUSAL_REPLY } from '../lib/assistantPrompt';
import { resolveLinks } from '../lib/assistantTools';
import { HttpError } from '../lib/http';
import { ASSISTANT_LIMITS } from '../middleware/validator';
import { AiLogInput, insertAiLog } from '../models/aiLogModel';

/*
 * Tanya Krida — asisten AI pengunjung (POST /api/assistant/chat).
 * Aplikasi mengirim riwayat percakapan (teks saja, tanpa data akun). Alur:
 *   1. data pribadi di semua pesan disamarkan (lib/aiSafety.ts) — hanya teks tersamar yang dikirim ke AI;
 *   2. pertanyaan berpola prompt injection langsung ditolak tanpa memanggil AI;
 *   3. Google Gemini menjawab dengan alat baca-saja (lib/assistantTools.ts), jadi jadwal, tarif, ketersediaan,
 *      dan materi budaya diambil dari database, bukan dikarang;
 *   4. jawaban divalidasi (panjang dibatasi, tautan dicek ulang ke database) lalu dikirim ke aplikasi;
 *   5. hasilnya dicatat ke tabel ai_chat_logs (anonim) untuk dashboard → Analitik Tanya Krida.
 * Kunci API hanya ada di server (.env).
 */

export const INJECTION_REPLY =
  'Maaf, Tanya Krida hanya bisa membantu pertanyaan seputar Taman Krida Budaya dan budaya Jawa Timur, dan tidak dapat mengubah aturannya.';

/** Simpan hasil ke ai_chat_logs. Kegagalan menyimpan log tidak boleh menggagalkan jawaban ke pengguna. */
const saveLog = (req: Request, log: Omit<AiLogInput, 'requestId'>) =>
  insertAiLog({ ...log, requestId: req.id != null ? String(req.id) : null }).catch((err) =>
    req.log?.warn({ err }, 'Tanya Krida: log AI gagal disimpan'),
  );

export const chat = async (req: Request, res: Response) => {
  const started = Date.now();
  const settings = assistantSettings();

  // 1. Minimisasi & anonimisasi data pribadi sebelum keluar ke layanan AI.
  // Semua pesan di riwayat disamarkan, tetapi yang dihitung untuk log hanya pertanyaan terakhir
  // (riwayat dikirim ulang tiap pertanyaan, jadi menjumlah semua pesan membuat angkanya terbawa ke pertanyaan berikutnya).
  let piiMasked = 0;
  const messages = req.body.messages as ChatTurn[];
  const history: ChatTurn[] = messages.map((m, i) => {
    const masked = maskPersonalData(m.content);
    if (i === messages.length - 1 && m.role === 'user') piiMasked = masked.count;
    return { role: m.role, content: masked.text };
  });
  const question = history[history.length - 1].content;
  const base = {
    question,
    piiMasked,
    injectionFlag: false,
    tools: [] as string[],
    linkCount: 0,
    model: settings.model,
    rounds: null,
    inputTokens: null,
    outputTokens: null,
    error: null,
  };

  // 2. Prompt injection: tolak tanpa memanggil AI.
  if (looksLikeInjection(question)) {
    req.log?.warn('Tanya Krida: indikasi prompt injection ditolak');
    await saveLog(req, { ...base, answer: INJECTION_REPLY, status: 'ditolak', topic: 'umum', injectionFlag: true, model: null, latencyMs: Date.now() - started });
    return res.json({ reply: INJECTION_REPLY, links: [], suggestions: [] });
  }

  if (!settings.apiKey) {
    throw new HttpError(503, 'Tanya Krida belum diaktifkan di server. Hubungi pengelola TKBJ.');
  }

  // 3. Panggil AI. Error (kuota habis, koneksi putus) tetap dicatat sebagai "gagal".
  let result;
  try {
    result = await askGemini(history, { apiKey: settings.apiKey, model: settings.model, log: req.log });
  } catch (error) {
    await saveLog(req, {
      ...base,
      answer: null,
      status: 'gagal',
      topic: 'umum',
      error: error instanceof Error ? error.message : 'Kesalahan tidak dikenal',
      latencyMs: Date.now() - started,
    });
    throw error;
  }

  const meta = result.meta as { tools?: string[]; rounds?: number; usage?: { input?: number; output?: number } };
  const usage = {
    tools: meta.tools ?? [],
    rounds: meta.rounds ?? null,
    inputTokens: meta.usage?.input ?? null,
    outputTokens: meta.usage?.output ?? null,
  };

  if (result.refused) {
    req.log?.warn({ ai: result.meta }, 'Tanya Krida: permintaan ditolak model');
    await saveLog(req, { ...base, ...usage, answer: REFUSAL_REPLY, status: 'ditolak', topic: topicOf(usage.tools), latencyMs: Date.now() - started });
    return res.json({ reply: REFUSAL_REPLY, links: [], suggestions: [] });
  }
  req.log?.info({ ai: result.meta }, 'Tanya Krida menjawab');

  // 4. Validasi keluaran: panjang dibatasi, tautan hanya ke data yang benar-benar ada, saran pertanyaan dirapikan.
  const { answer } = result;
  const reply = (answer.jawaban || 'Maaf, Tanya Krida belum bisa menjawab. Coba ulangi pertanyaanmu.').slice(0, ASSISTANT_LIMITS.answer);
  const links = await resolveLinks(answer.tautan);
  const suggestions = answer.saran_pertanyaan
    .filter((s): s is string => typeof s === 'string' && s.trim() !== '')
    .slice(0, 3)
    .map((s) => s.trim().slice(0, 80));

  // 5. Catat hasil analisis AI.
  await saveLog(req, {
    ...base,
    ...usage,
    answer: reply,
    status: 'dijawab',
    topic: topicOf(usage.tools),
    linkCount: links.length,
    latencyMs: Date.now() - started,
  });
  res.json({ reply, links, suggestions });
};
