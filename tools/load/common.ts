/** 부하 시험이 함께 쓰는 것 — 계정 id · 토큰 · 요청과 기록 (2026-12-17) */
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const API = process.env['LOAD_API'] ?? 'http://server:8787';
export const BATTLE = process.env['LOAD_BATTLE'] ?? 'ws://server:2567';
const ISS = `${process.env['SUPABASE_URL']}/auth/v1`;
export const uidOf = (i: number): string => `00000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`;
export const sidOf = (i: number): string => `00000000-0000-4000-9000-${i.toString(16).padStart(12, '0')}`;
const key = () => createPrivateKey({ key: JSON.parse(readFileSync(process.env['LOAD_KEY'] ?? '/keys/key.json', 'utf8')), format: 'jwk' });
let k: ReturnType<typeof key> | null = null;
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
export function tokenOf(i: number): string {
  const head = `${b64({ alg: 'ES256', kid: 'load', typ: 'JWT' })}.${b64({ sub: uidOf(i), session_id: sidOf(i), iss: ISS, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86_400 })}`;
  return `${head}.${sign('sha256', Buffer.from(head), { key: (k ??= key()), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/** 재는 동안의 기록 — 경로마다 걸린 시간 · 상태 */
export class Meter {
  on = false;
  private readonly ms = new Map<string, number[]>();
  private readonly bad = new Map<string, number>();
  bytes = 0;
  add(route: string, ms: number, status: number | string, bytes = 0): void {
    if (!this.on) return;
    const a = this.ms.get(route) ?? [];
    a.push(ms); this.ms.set(route, a); this.bytes += bytes;
    if (typeof status === 'string' || status >= 400) this.bad.set(`${route} ${status}`, (this.bad.get(`${route} ${status}`) ?? 0) + 1);
  }
  report(seconds: number): Record<string, unknown> {
    const q = (a: number[], p: number): number => Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))]! * 10) / 10;
    const row = (a: number[]) => { a.sort((x, y) => x - y); return { n: a.length, p50: q(a, 0.5), p95: q(a, 0.95), p99: q(a, 0.99), max: q(a, 1) }; };
    const all = [...this.ms.values()].flat();
    return {
      perSec: Math.round(all.length / seconds * 10) / 10, kbPerSec: Math.round(this.bytes / seconds / 102.4) / 10, all: all.length ? row(all) : null,
      routes: Object.fromEntries([...this.ms].sort((a, b) => b[1].length - a[1].length).map(([r, a]) => [r, row(a)])),
      bad: Object.fromEntries(this.bad),
    };
  }
}

export function caller(meter: Meter, token: string) {
  return async <T = Record<string, unknown>>(method: string, path: string, body?: unknown, route = path): Promise<{ status: number; body: T | null }> => {
    const t = performance.now();
    try {
      const r = await fetch(`${API}${path}`, {
        method, headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30_000),
      });
      const text = await r.text();
      meter.add(`${method} ${route}`, performance.now() - t, r.status, text.length);
      return { status: r.status, body: text ? JSON.parse(text) as T : null };
    } catch (e) {
      meter.add(`${method} ${route}`, performance.now() - t, e instanceof Error ? e.name : 'error');
      return { status: 0, body: null };
    }
  };
}
