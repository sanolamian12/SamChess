/**
 * 옛 전장의 글 — 이름 · 승리 조건 · 패배 조건 (2026-12-28).
 *
 * 조건은 판의 데이터(`ruinsConfig`)에서 읽는다. 목표는 언제나 P1(역사의 주인공)의 것이라 **뒤집어** 적는다 —
 * 주인공이 지는 조건이 내 승리 조건이고, 주인공의 목표가 내 패배 조건이다. 대장(King)의 격파는 어느 판에서나 살아 있다.
 */
import { RUINS, RUINS_SIDE, ruinsConfig, ruinsPiece, tutorialStages } from '@samchess/meta';
import type { TutorialId, TutorialStage } from '@samchess/meta';
import type { OfficerId, UnitId } from '@samchess/rules';
import { t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { pickOfficerNameById } from '../i18n/story.ts';
import { loseLine, winLine } from './tutorialIntro.ts';

export const ruinsStage = (id: string): TutorialStage => tutorialStages(`s-${id}` as TutorialId)[RUINS[id]?.stage ?? 0]!;

/** 이 판에서만 쓰는 이름(채중 → 장간) — 전투가 켜고 끈다(`setOfficerAliases`) */
export function ruinsAliases(id: string): ReadonlyMap<string, () => string> | null {
  const alias = ruinsStage(id).alias;
  return alias ? new Map(Object.entries(alias).map(([who, key]) => [who, () => t(key as StringKey)])) : null;
}
export const ruinsName = (id: string, officer: OfficerId): string => ruinsAliases(id)?.get(officer)?.() ?? pickOfficerNameById(officer, officer);

/** 「190년 · 호로관」을 둘로 */
export function ruinsTitle(id: string): { year: string; place: string } {
  const [year, ...place] = t(`tut.s.${id}.era` as StringKey).split(' · ');
  return { year: year!, place: place.join(' · ') };
}

export interface RuinsText { foes: OfficerId[]; allies: OfficerId[]; win: string[]; lose: string[] }

export function ruinsText(id: string): RuinsText {
  const { rosters, setup } = ruinsConfig(id, null, 0);
  const name = (unit: UnitId): string => {
    const [side, piece] = unit.split('-') as ['P1' | 'P2', string];
    const who = rosters[side].find((e) => e.piece === piece)?.officer;
    return who ? ruinsName(id, who) : t('ruins.mine');
  };
  const goals = setup?.goals;
  const kills = new Set<UnitId>((goals?.lose ?? []).flatMap((g) => (g.kind === 'unitLost' ? [g.unit] : [])));
  if (rosters.P1.some((e) => e.piece === 'King')) kills.add('P1-King' as UnitId);
  const win = [
    ...[...kills].map((unit) => winLine({ kind: 'killTarget', unit }, name).text),
    ...(goals?.lose ?? []).flatMap((g) => (g.kind === 'timeUp' ? [winLine({ kind: 'survive', until: g.at }, name).text] : [])),
  ];
  const lost = new Set<UnitId>();
  const lose: string[] = [];
  for (const g of goals?.win ?? []) {
    if (g.kind === 'killTarget') lost.add(g.unit);
    else if (g.kind === 'killCount') lose.push(t('ruins.lose.count', { n: g.count }));
    else if (g.kind === 'survive') lose.push(loseLine({ kind: 'timeUp', at: g.until }, name).text);
    else lose.push(winLine(g, name).text);
  }
  // 우리 편에 대장이 없는 판에서는 내 장수가 대장을 맡는다 — 내 장수가 쓰러지면 그 자리에서 진다
  if (ruinsPiece(id) === 'King' || rosters.P2.some((e) => e.piece === 'King')) lost.add(`${RUINS_SIDE}-King` as UnitId);
  return {
    foes: rosters.P1.map((e) => e.officer), allies: rosters.P2.map((e) => e.officer),
    win: win.length > 0 ? win : [t('tut.goal.wipe')],
    lose: [...[...lost].map((unit) => loseLine({ kind: 'unitLost', unit }, name).text), ...lose].concat(lost.size + lose.length === 0 ? [t('tut.lose.wipe')] : []),
  };
}
