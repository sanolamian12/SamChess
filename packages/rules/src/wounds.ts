/**
 * 부상의 원인과 깎는 양 (2026-12-14 기획자) — **판 안과 계정이 같은 표를 읽는다.**
 *
 * | 원인 | 언제 | 무력 | 지력 | 통솔 |
 * |---|---|---|---|---|
 * | `overkill` | 남은 HP보다 **큰** 피해를 받고 퇴각(딱 0이 되면 안 다친다 — 즉사 기술도 남은 HP만큼이라 안 다친다) | 10 | 10 | 10 |
 * | `duel` | 일기토에 졌다 | 20 | – | – |
 * | `debate` | 설전에 졌다 | – | 20 | – |
 *
 * 원인이 여럿이면 **능력마다 가장 큰 값**이다 — 일기토 + Overkill = 무 20 · 지 10 · 통 10.
 * 그래서 다시 다쳐도 원인이 합쳐질 뿐 끝없이 쌓이지 않는다.
 *
 * 규칙 상수는 코드에 둔다(2026-11-24부터 엑셀을 안 본다 — 옛 `CITY_RULES.injuryPenalty`는 안 읽는다).
 */

export type WoundKind = 'overkill' | 'duel' | 'debate';
export type Wounds = { readonly [K in WoundKind]?: true };

export const WOUND_KINDS: readonly WoundKind[] = ['overkill', 'duel', 'debate'];

export interface StatPenalty { might: number; intellect: number; leadership: number }

export const WOUND_PENALTY: Readonly<Record<WoundKind, Readonly<StatPenalty>>> = {
  overkill: { might: 10, intellect: 10, leadership: 10 },
  duel: { might: 20, intellect: 0, leadership: 0 },
  debate: { might: 0, intellect: 20, leadership: 0 },
};

const ZERO: StatPenalty = { might: 0, intellect: 0, leadership: 0 };

/** 원인 묶음이 깎는 양 — 능력마다 가장 큰 값 */
export function woundPenalty(w: Wounds | undefined): StatPenalty {
  if (!w) return { ...ZERO };
  const out = { ...ZERO };
  for (const k of WOUND_KINDS) {
    if (!w[k]) continue;
    const p = WOUND_PENALTY[k];
    out.might = Math.max(out.might, p.might);
    out.intellect = Math.max(out.intellect, p.intellect);
    out.leadership = Math.max(out.leadership, p.leadership);
  }
  return out;
}

/** 원인이 하나라도 있나 */
export const hasWounds = (w: Wounds | undefined): w is Wounds => !!w && WOUND_KINDS.some((k) => w[k]);

/** 둘을 합친다 — 없으면 `undefined` */
export function mergeWounds(a: Wounds | undefined, b: Wounds | undefined): Wounds | undefined {
  const out: { [K in WoundKind]?: true } = {};
  for (const k of WOUND_KINDS) if (a?.[k] || b?.[k]) out[k] = true;
  return hasWounds(out) ? out : undefined;
}

/** 저장된 값을 믿지 않고 다시 만든다(되접기 · 서버 요청) — 모르는 값은 버린다 */
export function parseWounds(v: unknown): Wounds | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: { [K in WoundKind]?: true } = {};
  for (const k of WOUND_KINDS) if ((v as Record<string, unknown>)[k] === true) out[k] = true;
  return hasWounds(out) ? out : undefined;
}
