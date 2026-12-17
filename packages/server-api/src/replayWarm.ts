/**
 * 재생 기억 — 켜기 · 데우기 (2026-12-18, 부하 시험 `history/2026-12-18_부하시험.md`).
 *
 * 싸우는 판(AI 대전 · 공성전 · 도적떼)에 수를 덧붙일 때마다 서버는 판을 재생해 그 수가 맞는지 본다. 엔진(`@samchess/rules`의
 * `replay.ts`)이 멈춘 자리를 기억해 두고 이어 두므로 한 수가 평균 10ms → 0.4ms다. 기억은 이 프로세스의 메모리에만 있다 —
 *
 *  · **서버를 새로 띄우면 비어 있다.** 그러면 켜기 전에 하던 판은 다음 수 한 번을 처음부터 재생한다(지금까지와 같은 값). 그래서
 *    ① 부팅하자마자 진행 중인 판을 전부 미리 재생하고(`warmAll`), ② 끊긴 판에 다시 들어가는 화면이 「다시 진입 중」 로딩 동안
 *    `POST /battle/warm`(`warmUser`)을 기다린다.
 *  · 서버가 여러 대가 되어 다른 서버로 요청이 가도 같다 — 그 서버에서 처음 한 번 재생할 뿐 결과는 같다.
 *  · 데우기는 **아무것도 쓰지 않는다** — 실패해도 다음 수가 처음부터 재생될 뿐이다.
 *
 * 크기: 판 하나가 로그까지 끝날 무렵 약 0.19MB다(2026-12-18 `tools/load/replay_cost.ts`, 20판). `SAMCHESS_REPLAY_MEMO`(판 수, 기본 2,000 ≈ 0.4GB,
 * `0`이면 끈다)가 곧 메모리 상한이다. 넘치면 가장 오래 안 쓴 판부터 잊는다 — 잊은 판은 다음 수 한 번을 처음부터 재생할 뿐이다.
 */
import { AI_ABANDON_MS, RAID_ABANDON_MS, aiBattleState, resumeRaidConfig } from '@samchess/meta';
import { replayMemo, setReplayMemo } from '@samchess/rules';
import type { Fight, FightDb } from './fightLog.ts';

const ABANDON_MS: Record<Fight['kind'], number> = { ai: AI_ABANDON_MS, raid: RAID_ABANDON_MS };

/** 부팅 때 한 번 — 기억을 켠다. 켠 판 수를 돌려준다(꺼졌으면 0) */
export function installReplayMemo(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env['SAMCHESS_REPLAY_MEMO'];
  const limit = raw === undefined || raw === '' ? 2_000 : Number(raw);
  if (!Number.isFinite(limit) || limit <= 0) { setReplayMemo(null); return 0; }
  setReplayMemo(replayMemo(Math.floor(limit)));
  return Math.floor(limit);
}

/** 판 하나를 재생해 기억에 넣는다 — 재생이 되는지만 돌려준다 */
export function warmFight(f: Fight, nowMs: number): boolean {
  if (nowMs >= (f.setup.startedAt ?? 0) + ABANDON_MS[f.kind]) return false;
  if (f.intents.length === 0) return false; // 둔 수가 없으면 기억할 것도, 처음부터 재생할 무게도 없다
  const r = f.kind === 'ai' ? aiBattleState({ ...f.setup, intents: f.intents }) : resumeRaidConfig(f.setup.config, f.intents);
  return r.ok;
}

const SELECT = 'select kind, key, setup, intents from fight_log';

/** 이 계정의 싸우는 판을 데운다 — 데운 판 수 */
export async function warmUser(uid: string, db?: FightDb): Promise<number> {
  const conn = db ?? (await import('./db.ts')).pool;
  const rows = (await conn.query(`${SELECT} where uid = $1`, [uid])).rows as Fight[];
  const now = Date.now();
  return rows.filter((f) => warmFight(f, now)).length;
}

/**
 * 부팅 직후 — 진행 중인 판을 전부 데운다. 판마다 이벤트 루프에 한 번씩 비켜 주므로 그동안 들어온 요청도 돈다.
 * 판 수천 개면 1 ~ 2분이다(한 판 평균 수십 ms).
 */
export async function warmAll(db?: FightDb): Promise<{ fights: number; warmed: number; ms: number }> {
  const t0 = performance.now();
  const conn = db ?? (await import('./db.ts')).pool;
  const rows = (await conn.query(`${SELECT} where jsonb_array_length(intents) > 0`, [])).rows as Fight[];
  let warmed = 0;
  for (const f of rows) {
    try {
      if (warmFight(f, Date.now())) warmed++;
    } catch (e) {
      console.warn('[replay-warm] 판 하나를 못 데웠다', e);
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return { fights: rows.length, warmed, ms: Math.round(performance.now() - t0) };
}
