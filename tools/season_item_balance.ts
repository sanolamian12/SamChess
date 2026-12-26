/**
 * 시즌 아이템의 세기 — 「한 장수가 이것을 들고 나가면 승률이 얼마나 오르나」 (2026-12-26, 수익 모델 ⑥-2).
 *
 *   node --experimental-strip-types tools/season_item_balance.ts [시드 수=150] [아이템 id …]
 *
 * 시드마다 같은 명단 · 같은 판을 「든 판 / 안 든 판」으로 두고(짝지은 차이) 양 진영을 바꿔 두 번 둔다. 드는 사람은 군주(King)와 그 밖의 한 명을
 * 따로 잰다. AI는 아이템을 안 쓰므로 여기서 대신 쓴다 — 적이 세 칸 안에 붙은 뒤 처음 쓸 수 있는 차례에. 다가가서 쓰는 수는
 * 안 두므로 8방향 아이템의 값은 **아래쪽 한계**다. 같은 값의 장터 아이템을 함께 재어 견준다.
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { itemById } from '@samchess/data';
import { advanceTime, aliveUnits, apply, chebyshev, createBattle, isOver, takeTurn, usableItemOf, validate } from '@samchess/rules';
import type { BattleState, Intent, OfficerId, Side } from '@samchess/rules';
import { roster } from './balanceRoster.ts';

/** 세기를 볼 다섯 + 견줄 장터 아이템 */
const ITEMS = ['yellow-card', 'swim-ring', 'santa-sack', 'eulji-poem', 'gentleman-umbrella', 'son-ja-byeong-beop-seo', 'yeong-gi', 'pok-yak', 'mok-u-yu-ma', 'love-letter'];
const [first, ...rest] = process.argv.slice(2);
const seeds = Number(first ?? 150);

/** 여자 장수만 쓰는 것은 드는 사람을 이명으로 바꿔 잰다(안 든 판도 같은 사람) */
const LADY = 'i-myeong' as OfficerId;

/** 이만큼 다가오면 「붙었다」 — 멀리서 쓰면 지속 시간이 싸움 전에 끝나 방어 아이템이 0으로 나온다(첫 측정이 그랬다) */
const CLOSE = 3;

/** 쓸 수 있으면 쓴다 */
function useHeld(s: BattleState, side: Side): BattleState {
  const me = s.units[s.activeUnit!]!;
  if (me.side !== side || me.control || !usableItemOf(me)) return s;
  const foes = aliveUnits(s).filter((u) => u.side !== side).sort((a, b) => chebyshev(me.pos, a.pos) - chebyshev(me.pos, b.pos));
  const friends = aliveUnits(s).filter((u) => u.side === side);
  // 맞붙기 직전에 쓴다 — 판 전체에 걸리는 것은 누구든 붙었을 때, 나머지는 내 둘레(두 칸)의 누가 붙었을 때
  const wide = JSON.stringify(itemById.get(me.held!)?.effects).includes('"all');
  const front = wide ? friends : friends.filter((u) => chebyshev(u.pos, me.pos) <= 2);
  if (!front.some((u) => foes.some((f) => chebyshev(u.pos, f.pos) <= CLOSE))) return s;
  const tries: Intent[] = [{ t: 'useItem' }, ...[...foes, ...friends].map((u): Intent => ({ t: 'useItem', target: u.id }))];
  const pick = tries.find((i) => validate(s, side, i).ok);
  return pick ? apply(s, side, pick).state : s;
}

/** 든 쪽의 점수 — 이김 1 · 비김 0.5 */
function play(seed: number, side: Side, holder: number, item: string | null): { score: number; used: boolean } {
  const opts = { perSide: 5, level: 5, statMode: 'mix' as const };
  const rosters = { P1: roster(opts, seed, 1), P2: roster(opts, seed, 2) };
  const who = rosters[side][holder]!;
  const lady = itemById.get(rest[0]!)?.usableBy === 'female' && !rosters[side].some((r) => r.officer === LADY);
  rosters[side][holder] = { ...who, ...(lady ? { officer: LADY } : {}), ...(item ? { held: item } : {}) };
  let s = createBattle({ matchId: 'item', seed, mode: '5v5', rosters });
  for (const p of ['P1', 'P2'] as const) if (s.phase === 'deploy') s = apply(s, p, { t: 'ready' }).state;
  let used = false;
  for (let n = 0; n < 3000 && !isOver(s); n++) {
    if (s.phase !== 'control') { s = advanceTime(s).state; continue; }
    if (item) { const next = useHeld(s, side); used ||= next !== s; s = next; if (isOver(s) || s.phase !== 'control') continue; }
    s = takeTurn(s).state;
  }
  return { score: s.winner === side ? 1 : s.winner ? 0 : 0.5, used };
}

if (rest.length !== 1) {
  const queue = rest.length > 1 ? [...rest] : [...ITEMS];
  const lines: string[] = [];
  const worker = async (): Promise<void> => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      await new Promise<void>((done) => {
        const c = spawn(process.execPath, ['--experimental-strip-types', process.argv[1]!, String(seeds), id!], { stdio: ['ignore', 'pipe', 'inherit'] });
        let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', () => { lines.push(out.trim()); done(); });
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, Math.max(1, availableParallelism() - 2)) }, worker));
  console.log(`5 대 5 · Lv5 · 시드 ${seeds} × 양 진영 — 승률 차이(%p) ± 표준오차 · 쓴 판\n${lines.sort().join('\n')}`);
} else {
  const id = rest[0]!;
  const cell = (holder: number): string => {
    const d: number[] = []; let used = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      let sum = 0;
      for (const side of ['P1', 'P2'] as const) { const w = play(seed, side, holder, id); used += w.used ? 1 : 0; sum += w.score - play(seed, side, holder, null).score; }
      d.push(sum / 2);
    }
    const m = d.reduce((a, b) => a + b, 0) / d.length;
    const se = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / (d.length - 1) / d.length);
    return `${m >= 0 ? '+' : ''}${(m * 100).toFixed(1)} ± ${(se * 100).toFixed(1)} (${Math.round(used / seeds / 2 * 100)}%)`;
  };
  const x = itemById.get(id)!;
  console.log(`${x.source === 'season' ? '시즌' : '장터'} ${String(x.gold).padStart(2)}금 ${x.name} — 군주 ${cell(0)} · 그 밖 ${cell(1)}`);
}
