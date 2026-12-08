// Titik masuk Vercel (serverless): seluruh permintaan diarahkan ke aplikasi Express yang sama dengan server lokal
// (src/app.ts). server.ts (app.listen + graceful shutdown) hanya dipakai saat dijalankan sendiri / Docker.
import app from '../src/app';

export default app;
