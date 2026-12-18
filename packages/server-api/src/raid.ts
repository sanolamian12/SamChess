/**
 * 도적떼 — 서버 쪽 세 행위: 시작 · 결과 · 항복 (GDD §5.11)
 *
 * 모양은 도시 행위와 같다 — 잠근 행 위에서 `@samchess/meta`의 순수 함수를 부르고,
 * 시각과 시드는 **서버가 넣는다.** 클라이언트가 보내는 것은 결과에서 사람이 낸 의도뿐이다.
 *
 * ────────────────────────────────────────────────────────────────
 * 결과는 AI 대전처럼 재생해서 믿는다 (H3c)
 * ────────────────────────────────────────────────────────────────
 *
 * 판은 클라이언트의 `LocalTransport`가 실시간으로 돌린다. 끝나면 사람이 낸 의도만 올라오고,
 * 서버는 **시작할 때 굳혀 둔 것**(`raid.battle` — 시드 · 시각 · 파수꾼)과 출몰 때 굳은
 * 도적 수로 판을 다시 만들어 처음부터 돌린다(`raidBattleConfig` → `replayLocalMatch`).
 * 클라이언트가 고칠 수 있는 값이 판에 들어가지 않는다.
 *
 * **재생이 어긋나면 항복으로 정산한다.** 조작된 기록이 공짜가 되면 안 되고, 싸우는 중으로
 * 남겨 두면 60분 동안 출정이 막힌다. 항복 약탈은 언제나 패배 약탈보다 크거나 같으므로
 * 정직한 패배를 조작으로 바꿔 얻는 것이 없다.
 */

import { randomInt } from 'node:crypto';
import {
  appendRaidIntents, appendToRaid, autoRaid, canAutoRaid, canStartRaid, raidAutoForecast, consumeCarried, guardsOf, raidActive, raidBattleConfig, settleCarried,
  raidIntentsOf, settleRaid, startRaid, startsWithRaidIntents, surrenderRaid,
} from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { BANDIT_SIDE, GUARD_SIDE, countInjuries, replayLocalMatch } from '@samchess/rules';
import type { Intent } from '@samchess/rules';
import { pool } from './db.ts';
import { appendFight } from './fightLog.ts';
import { mutateProfile } from './profileStore.ts';

type RaidFail = { ok: false; status: number; reason: string; code?: string };
export type RaidActionResult = { ok: true; profile: PlayerProfile } | RaidFail;
export type RaidAppendResult = { ok: true; have: number } | RaidFail;

const fail = (status: number, reason: string, code?: string): RaidFail =>
  ({ ok: false, status, reason, ...(code ? { code } : {}) });

/** [지금 전투] — 시드를 내고 그날의 도적떼를 써 버린다 */
export async function startRaidAction(uid: string, wire = false): Promise<RaidActionResult> {
  const now = Date.now();
  const seed = randomInt(0, 2 ** 31);
  return mutateProfile<RaidActionResult>(uid, (profile) => {
    if (!profile) return { next: null, value: fail(404, 'no profile') };
    const check = canStartRaid(profile, now);
    if (!check.ok) return { next: null, value: fail(409, check.reason, check.code) };
    // 파수꾼이 들고 나가는 아이템은 **판이 열리는 순간** 빠진다 (GDD §6.5) —
    // 참가비와 같은 자리다. 도적떼는 참가비가 없지만 「판이 열린다」는 같다.
    // 누가 나가는지는 **서버가 `guardsOf()`로 다시 거른 명단**이 정한다
    // 철조망을 쓴다고 했는데 없으면 막는다 — 몰래 철조망 없이 열면 「샀는데 안 깔렸다」가 된다
    if (wire && (profile.raidWire ?? 0) < 1) return { next: null, value: fail(409, '철조망이 없습니다', 'wire.none') };
    const next = consumeCarried(startRaid(profile, now, seed, wire), guardsOf(profile).map((g) => g.officer), 'raid');
    return { next, value: { ok: true, profile: next } };
  });
}

/** [항복] — 알림에서든 전투 화면에서든 */
export async function surrenderRaidAction(uid: string): Promise<RaidActionResult> {
  const now = Date.now();
  return mutateProfile<RaidActionResult>(uid, (profile) => {
    if (!profile) return { next: null, value: fail(404, 'no profile') };
    if (!raidActive(profile.raid)) return { next: null, value: fail(409, '항복할 도적떼가 없다', 'raid.none') };
    // **항복해도 안 돌아온다** — 돌려주면 「지겠다 싶으면 다 쓰고 항복」이 공짜다(`surrenderRaid`가 내려놓는다)
    const next = surrenderRaid(profile, now);
    return { next, value: { ok: true, profile: next } };
  });
}

/**
 * [자동 전투] — 판 없이 전투력으로 결말을 낸다(`autoRaid`, 2026-11-27). `expectWin`은 화면이 보여 준 예측이다 —
 * 그사이 파수꾼이 바뀌어 예측이 달라졌으면 409(`raid.autoChanged`)로 돌려보내 다시 보게 한다.
 */
export async function autoRaidAction(uid: string, expectWin: boolean | undefined): Promise<RaidActionResult> {
  const now = Date.now();
  return mutateProfile<RaidActionResult>(uid, (profile) => {
    if (!profile) return { next: null, value: fail(404, 'no profile') };
    const check = canAutoRaid(profile, now);
    if (!check.ok) return { next: null, value: fail(409, check.reason, check.code) };
    const f = raidAutoForecast(profile);
    if (expectWin !== undefined && f && f.win !== expectWin) {
      return { next: null, value: fail(409, '그사이 형세가 바뀌었다', 'raid.autoChanged') };
    }
    const next = autoRaid(profile, now);
    return { next, value: { ok: true, profile: next } };
  });
}

/**
 * 싸우는 동안 낸 의도를 덧붙인다 — 브라우저가 꺼져도 끊긴 자리에서 이어 두기 위해서다 (2026-10-15).
 * 판정은 `appendRaidIntents()`가 한다(덧붙이기만 · 이어지는 자리만 · 재생되는 수만). 60분이 지나 이미
 * 항복으로 정산됐으면(`mutateProfile`이 먼저 민다) 409다. 돌려주는 것은 저장된 길이뿐 — **계정을 안 읽는다**(2026-12-17, `fightLog.ts`).
 */
export async function appendRaidIntentsAction(uid: string, from: number, intents: readonly Intent[]): Promise<RaidAppendResult> {
  const quick = await appendFight<'raid', RaidAppendResult>(pool, uid, 'raid', Date.now(), (f) => {
    const r = appendToRaid(f.setup.config, f.intents, from, intents);
    if (!r.ok) return { value: fail(409, r.reason, r.code), fresh: [] };
    return { value: { ok: true, have: r.intents.length }, fresh: r.intents.slice(f.intents.length) };
  });
  if (quick) return quick;
  return mutateProfile<RaidAppendResult>(uid, (profile) => {
    if (!profile) return { next: null, value: fail(404, 'no profile') };
    const r = appendRaidIntents(profile, from, intents);
    if (!r.ok) return { next: null, value: fail(409, r.reason, r.code) };
    // 더할 것이 없었으면(같은 요청이 다시 왔다) 쓰지 않는다
    return { next: r.profile === profile ? null : r.profile, value: { ok: true, have: raidIntentsOf(r.profile.raid).length } };
  });
}

/**
 * 끝난 판 — 재생해 검증하고 정산한다. 60분을 넘겨 이미 항복으로 정산됐으면
 * (`mutateProfile`이 먼저 민다) 싸우는 중이 아니라 409다.
 */
export async function settleRaidAction(uid: string, humanIntents: readonly Intent[]): Promise<RaidActionResult> {
  const now = Date.now();
  return mutateProfile<RaidActionResult>(uid, (profile) => {
    if (!profile) return { next: null, value: fail(404, 'no profile') };
    if (profile.raid?.status !== 'fighting') {
      return { next: null, value: fail(409, '진행 중인 도적떼 전투가 없다', 'raid.notFighting') };
    }

    // **덧붙여 둔 수로 시작해야 한다** — 다른 수로 처음부터 다시 둔 판(되돌리기)은 받지 않는다.
    // 상태는 안 바꾼다: 정직한 클라이언트는 다시 들어와 이어 두면 된다
    if (!startsWithRaidIntents(profile.raid, humanIntents)) {
      return { next: null, value: fail(409, '저장된 수와 이어지지 않는 기록이다', 'raid.intentsGap') };
    }
    const { humanSide, ...config } = raidBattleConfig(profile);
    const replay = replayLocalMatch({
      matchId: config.matchId, ...(config.mode ? { mode: config.mode } : {}), scenario: 'raid', seed: config.seed,
      humanSide, rosters: config.rosters, deploy: null, humanIntents, ...(config.wire ? { wire: true } : {}),
      ...(config.ai?.P2 ? { aiStyle: config.ai.P2 } : {}),
    });
    if (!replay.ok) {
      console.error(`[raid] 재생 실패 — uid=${uid} reason=${replay.reason}`);
      const next = surrenderRaid(profile, now);
      return { next, value: fail(400, replay.reason, 'raid.replayFailed') };
    }

    const { state } = replay;
    const banditsAlive = Object.values(state.units).filter((u) => u.side === BANDIT_SIDE && u.alive).length;
    const settled = settleRaid(profile, { winner: state.winner, banditsAlive, injuries: countInjuries(state, GUARD_SIDE) }, now);
    // 판이 끝났다 — 참전한 것은 돌아오지 않는다(`settleOutcome`과 같은 규칙)
    const next = settleCarried(settled, true, 'raid');
    return { next, value: { ok: true, profile: next } };
  });
}
