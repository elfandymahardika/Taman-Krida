import { createHash, timingSafeEqual } from 'crypto';
import { isIP } from 'net';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config/env';

const KEY_HEADER = 'x-tkbj-proxy-key';
const IP_HEADER = 'x-tkbj-client-ip';

const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * IP pengguna asli saat backend dan dashboard sama-sama di hosting (Vercel). Di sana `X-Forwarded-For` diisi ulang
 * oleh platform dengan IP server Next.js, sehingga semua staf terlihat dari satu IP dan saling memblokir di rate limiter.
 * Dashboard (lib/backend.ts) mengirim IP pengguna di `X-TKBJ-Client-IP` bersama rahasia bersama `X-TKBJ-Proxy-Key`.
 * Header itu hanya dipakai bila rahasianya cocok (PROXY_SECRET), jadi klien luar tidak bisa memalsukan IP.
 * Tanpa PROXY_SECRET middleware ini tidak melakukan apa-apa (lokal tetap memakai TRUST_PROXY=loopback).
 */
export function proxyClientIp(req: Request, _res: Response, next: NextFunction) {
  const key = req.headers[KEY_HEADER];
  const ip = req.headers[IP_HEADER];
  delete req.headers[KEY_HEADER];
  delete req.headers[IP_HEADER];
  if (
    config.proxySecret &&
    typeof key === 'string' &&
    typeof ip === 'string' &&
    isIP(ip) &&
    timingSafeEqual(digest(key), digest(config.proxySecret))
  ) {
    Object.defineProperty(req, 'ip', { value: ip, configurable: true, enumerable: true });
  }
  next();
}
