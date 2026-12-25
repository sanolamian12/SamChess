/**
 * 리플레이 버전 (2026-10-28, GDD §8.8 단계 5) — 「이 기록을 지금의 엔진으로 다시 두면 그때와 같은 판이 나오는가」.
 *
 * 방어 기록은 판의 사건이 아니라 **시드 · 명단 · 배치 · 공격자의 수**만 적는다(가볍다). 그 수를 지금의 엔진으로 다시 두므로
 * 규칙이 바뀌면 판이 갈린다 — 그래서 기록마다 이 값을 남기고, 지금 값과 다르면 화면은 결과만 보여 준다(기획자 확정).
 *
 * 두 몫이다.
 *  - **데이터 몫(`DATA_HASH`)은 저절로 바뀐다** — 판에 들어가는 JSON(장수 능력 · 기물 · 책략 · 고유기술 · 성장 · 장비 · 아이템 · 도적 · 컬렉션)을
 *    글자(이름 · 설명 · 번역 · 그림)를 빼고 해시한다. 엑셀 수치를 고치면 따라 바뀌고, 설명 문장만 고치면 안 바뀐다.
 *  - **엔진 몫(`ENGINE_REVISION`)은 손으로 올린다** — 코드가 결과를 바꾸는지는 해시로 못 본다. 잊히지 않게 `test/replayVersion.test.ts`의
 *    **황금 재생**(고정 판 몇 개를 끝까지 둔 끝 상태)이 깨지며 「올렸는가」를 묻는다.
 *
 * 시계 · 난수를 안 쓴다(룰 엔진의 규약 그대로).
 */

import {
  CITY_RULES, COLLECTIONS, EQUIPMENT, GROWTH, MARKET_ITEMS, OFFICERS, PIECES, RAID, SEASON_ITEMS, TACTICS, TACTIC_UPGRADES, UNIQUE_SKILLS,
} from '@samchess/data';
import { FORMULA } from './types.ts';

/**
 * **엔진이 같은 수에서 다른 판을 내도록 바뀌면 하나 올린다** — 공식 · AI(`takeTurn`) · 판정 순서 · 효과 해석기 무엇이든.
 * 올리면 그 전 기록은 「이전 규칙의 판」이 된다(다시 보기가 꺼진다). 황금 재생이 깨지면 여기부터 본다.
 */
export const ENGINE_REVISION = 12;
// 2 (2026-10-31) — 수비군 방침 AI의 걸음을 「칠 수 있으면 공격 먼저」로 바꿨다(`policy.ts`). 수성전 방어 기록이 다른 판이 된다
// (2026-11-05) SP MAX 버프(GDD §3.11 R15)는 상한에 닿은 채 친 판의 피해를 바꾸지만 **안 올렸다** — 대결 수치를 `FORMULA`에 더해
// 데이터 몫(`DATA_HASH`)이 이미 바뀌어 옛 기록은 막혔고, 황금 재생의 네 판은 상한에서 친 적이 없어 지문이 그대로다
// 3 (2026-11-05) — 기본 AI가 SP MAX 버프를 셈에 넣는다(죽일 수 있는가 · 노릴 적) · 자동 대전(`autoBattle`)에 일기토 · 설전이 든다(GDD §3.11 단계 2)
// 4 (2026-11-05) — 사람과 두는 AI 대전에서 AI가 일기토 · 설전을 걸고 답하고 도망한다(재생 `replayLocalMatch` · 방어 기록, GDD §3.11 단계 3a). 황금 재생에 그 길(대본 사람)을 더했다
// (2026-11-09) 불 칸(화계)이 0.9일마다 1 → 1일마다 2 · 불이 꺼지는 시각(`expiresAt`)을 엔진이 정산한다(육손 「화소연영」의 새 불) — **안 올렸다**.
// 같은 날 화소연영 · 세한지송백 데이터를 바꿔 데이터 몫이 이미 바뀌었고(옛 기록은 막혔다), 황금 재생의 판들은 불을 안 써 지문이 그대로다.
// 같은 날 순욱 「구호탄랑」의 「책략까지」 조종(조종당한 적의 명상 · 책략 · 아이템, 효과는 조종하는 쪽의 눈)도 안 올렸다 — 데이터 몫이 같이 바뀌었고 기본 AI는 그 길을 안 쓴다
// (2026-11-10) 「삼고초려로 넘어간 King만 남으면 그 자리에서 진다」(`checkEnd`)도 **안 올렸다** — 황금 재생의 판들은 그 길을 안 지나 지문이
// 그대로다(올리면 시험이 「공연히 막는다」고 떨어진다). 그 길을 지난 옛 기록은 같은 편이 같은 군주 격파로 이기되 더 일찍 끝난다 — 승패는 안 갈린다
// 5 (2026-11-12) — 일기토는 Knight, 설전은 Bishop 장수만 신청한다(GDD §3.11 R25). AI가 걸 수 있는 대결이 줄어 같은 수가 다른 판이 된다
// 6 (2026-11-23) — 대결에 이긴 쪽의 보상이 SP ± · MP ± · SP MAX 버프에서 「일기토 효과 · 설전 효과」(이긴 진영 전원 1일)로 바뀌었다(GDD §3.11 R12 ~ R15).
// `FORMULA`가 바뀌어 데이터 몫도 함께 바뀌었지만, 판정 · 대결 AI의 셈이 같이 바뀌었으므로 엔진 몫도 올린다
// 7 (2026-11-25) — 제갈량 「차동풍」이 되살린 고유기술은 SP 0으로 다시 쓴다(`freeUniqueSkill`). 데이터는 그대로라(SP 6 유지 · 설명 글만) 엔진 몫을 올린다.
// 황금 재생에 차동풍 판(시드 9)을 더했다 — 그 전 판들은 차동풍이 없어 이 규칙을 못 봤다
// (2026-11-28) 대장간 연구 개편 — Active 아이템이 차례를 끝내지 않고, 반감이 겹 수로 계산되고(손자병법서), 아이템 한 대(`strike`) ·
// 갑옷의 최대 HP가 들었다. **안 올렸다** — 아이템 표를 다시 짜 데이터 몫이 이미 바뀌었고(옛 기록은 막혔다), 황금 재생의 판들은 아이템을
// 안 들어 지문이 그대로다
// (2026-11-28) 고유기술 유래(`origin`)를 글자 칸(`TEXT_KEYS`)에 더했다 — 그 전에는 유래 글만 고쳐도 데이터 몫이 바뀌었다(쉬운 말 풀어 쓰기에서 드러났다).
// 해시는 한 번 바뀌었지만 황금 재생의 지문은 그대로다(판은 같다)
// 9 (2026-12-03) — 수비군 방침의 길(L · C · R): 점령 · 진군 · 암살이 7~9번째 줄의 구역(암살 L · R은 옆길)을 지나 간다(`policy.ts` `routeAim`).
// 길이 없는 옛 방침도 C(가운데 12~14번째 칸)를 지나므로 수성전 판이 달라진다
// 10 (2026-12-04) — 수비군 책략 방침: 조건 고르기(`when`)를 걷고 책략마다 대상 두 갈래(`TACTIC_AIMS`) · 발동 확률 하한은 지원책도 · 장수마다 1 · 2 · 3순위만(`MAX_TACTIC_SLOTS`) · 하한은 30 ~ 90%(없으면 30).
//    대상 두 갈래는 (A) · (B) 18가지(2026-12-05 기획자 — 이동+공격 범위 · King · HP 절반 · 군량고 등, `AIMS`)
// 11 (2026-12-05) — 책략 대상 갈래 개편: 지원책 · 환술마다 셋(A ~ C — 「범위 안」 두 갈래를 하나로) · 대회복 · 유인 · 초선 · 화계는 둘, 책략마다 기본 갈래
//    (`defaultAim` — 침묵의 기본이 「MP가 2 이상 줄어든 적군」이 되고, King 갈래 · MP 0 · 제 King을 칠 적군 갈래는 없어졌다) · 같은 책략을 여러 순위에(갈래 · 확률을 달리해)
//    · 수성군은 화계 · 진화를 안 쓴다 · 고유기술 방침의 조건(`when` — SP 충전 즉시 등)을 걷고 기술마다 (A) · (B) · (C) 갈래(`SKILL_AIMS`, 기본 (A))
// 12 (2026-12-14) — 부상 원인 표(`wounds.ts`): 일기토에 지면 무력 −20만 · 설전은 지력 −20만(예전 무 · 지 · 통 −10 + 그 종류 −10 더),
// 안고 들어온 부상은 원인마다 깎는 양을 능력마다 큰 값으로 합친다. `FORMULA.duelWoundExtra`를 걷어 데이터 몫도 함께 바뀌었다
// (2026-12-14) 성채(`TerrainTile.fort`)는 그 진영만 회복한다 — 수성전 · 도적떼 판에서 성채에 든 공격자가 더는 안 찬다. **안 올렸다** —
// 같은 날 12로 올린 부상 원인 표가 아직 배포 전이고, 황금 재생의 판들은 적 성채에 들어서지 않아 지문이 그대로다(올리면 시험이 「공연히 막는다」고 떨어진다)

/** 판에 영향이 없는 글자 칸 — 해시에서 뺀다(번역 · 설명을 고쳐도 옛 기록을 살린다) */
const TEXT_KEYS = new Set([
  'name', 'hanja', 'text', 'nameI18n', 'textI18n', 'lore', 'loreI18n', 'imagePrompt', 'story', 'courtesyName', 'portrait', 'art',
  'faction', 'banditNames', 'origin', 'life', 'title', 'titleI18n', 'desc', 'descI18n', 'detail', 'detailI18n', 'effectText',
]);

/** 키를 정렬해 적는다 — 같은 값이면 언제나 같은 글자 */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    const keys = Object.keys(v as Record<string, unknown>).filter((k) => !TEXT_KEYS.has(k)).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** FNV-1a 32비트 — 암호용이 아니라 「바뀌었나」를 보는 지문이다 */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** 판에 들어가는 데이터의 지문 */
export const DATA_HASH = fnv1a(stable({
  OFFICERS, UNIQUE_SKILLS, PIECES, TACTICS, TACTIC_UPGRADES, GROWTH, CITY_RULES, EQUIPMENT, MARKET_ITEMS, SEASON_ITEMS, RAID, COLLECTIONS, FORMULA,
}));

/** 기록에 남기는 값 — 지금 값과 같아야 다시 볼 수 있다 */
export const REPLAY_VERSION = `${ENGINE_REVISION}.${DATA_HASH}`;

/** 그 기록을 지금 다시 둘 수 있는가 — 버전을 안 적은 옛 기록(`null`)은 못 둔다 */
export const replayable = (version: string | null | undefined): boolean => version === REPLAY_VERSION;
