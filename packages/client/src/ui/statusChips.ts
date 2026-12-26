/**
 * 걸려 있는 버프·디버프의 목록 — 장수 패널이 **엠블럼**으로 그린다 (pptx 22쪽 → 105쪽, 2026-10-09에 글자 배지에서 바꿨다).
 *
 * 하단 제어 패널의 넷째 줄과 기물 정보 팝업이 같은 것을 보여주므로 여기 한 곳에 둔다.
 * 배지에는 이름과 남은 길이만 적고, **누르면** `StatusPopup`이 뜻을 설명한다.
 * 마우스에서는 올리기만 해도 보이도록 `title`도 함께 단다 — 휴대폰에는 호버가 없어
 * 누르는 쪽이 본체이고, 호버는 덤이다.
 *
 * 배지의 출처는 셋이다.
 *  1. `unit.statuses` — 보통의 상태이상
 *  2. `unit.control`  — **조종**. 상태이상 배열이 아니라 별도 필드라 빠뜨리기 딱 좋다
 *  3. **오라** — 아예 이 유닛에 흔적이 없다. 시전자에게만 표식이 있고 거리를 그때그때
 *     재기 때문이다(GDD §12 A1). 엔진의 `aurasOn()`에 물어서 채운다.
 */

import { aurasOn } from '@samchess/rules';
import type { ActiveAura, ActiveStatus, BattleState, UnitState } from '@samchess/rules';
import { combatantById, skillById } from '@samchess/data';
import type { StatusPopup } from './statusPopup.ts';
import { t } from '../i18n/index.ts';
import { statusDesc, statusKind, statusLabel } from '../i18n/engineLabel.ts';
import { pickOfficerName, pickSkillName } from '../i18n/story.ts';

/**
 * 오라가 **영향받는 쪽**에 무엇을 하는지.
 *
 * 상태이상의 설명은 시전자 기준이다("반경 안의 적이 주는 데미지가 절반이 된다").
 * 여기서는 당하는 쪽 기준으로 다시 적는다 — 「내 공격력이 왜 절반이지?」에 답해야 하므로.
 */
function auraText(status: string): string | undefined {
  if (status === 'auraOutgoingHalf') return t('chip.aura.outgoingHalf');
  if (status === 'auraIncomingHalf') return t('chip.aura.incomingHalf');
  return undefined;
}

/**
 * 걸린 것 하나 — 장수 패널 위 테의 엠블럼 한 개 (pptx 105쪽, 2026-10-09).
 * `icon`이 엠블럼 그림 — 책략이 거는 상태는 책략 엠블럼(`icons/emblem-{책략id}.png`), 고유기술이 거는 상태 · 오라 · 영구 조종은
 * 고유기술 엠블럼(`ui/emblems/{상태id}.png`, 2026-10-09 도착). 둘 다 없는 상태(앞으로 엔진에 더해질 것)는 **임시 엠블럼** —
 * 등급 테 안에 건 장수의 초상(`portrait`)으로 물러난다. 새 상태를 더하면 `SKILL_EMBLEMS`와 `tools/build_ui.py`에 함께 적는다.
 */
export interface StatusEntry {
  /** 스모크가 읽는다 — 상태 id · `aura:{상태}` · `control` */
  key: string;
  kind: 'buff' | 'debuff';
  label: string;
  icon?: string | undefined;
  portrait?: string | undefined;
  /** 누르면 말풍선 — 효과 설명과 남은 시간 */
  explain(tip: StatusPopup): void;
}

/**
 * 상태 → 그 상태를 거는 책략의 엠블럼. **상태 단위**로 고른다 — 같은 상태를 고유기술이 걸어도 같은 그림이다
 * (「공포」를 책략이 걸든 고유기술이 걸든 받는 쪽에게는 같은 일이다). 지속 피해는 주기로 탈진(200) · 질병(100)을 가른다.
 */
const EMBLEM: Partial<Record<string, string>> = {
  outgoingDamageHalf: 'gong-po', silence: 'chim-muk',
  critical100: 'jeung-pok', incomingDamageHalf: 'ban-gam', illusionImmune: 'gyeol-gye',
};
export const emblemUrl = (tacticId: string): string => `icons/emblem-${tacticId}.png`;

/** 고유기술 엠블럼이 있는 이름 — `tools/build_ui.py`의 `magic_skill_pos` · `magic_skill_neg` 출력과 같은 목록.
 *  `burn` = 고유기술이 건 지속 피해(최대 HP 비율), `commandeered` = 영구 조종 — 둘은 엔진의 상태 id가 아니라 화면의 이름이다 */
const SKILL_EMBLEMS = new Set([
  'incomingDamageZero', 'untargetable', 'illusionAlways', 'freeMove', 'counterattack', 'zeroMpCost', 'damageRedirect',
  'attackAnywhere', 'attackStacking', 'instantKillNext', 'auraIncomingHalf', 'auraOutgoingHalf', 'convertOnHit', 'deathCurse',
  'convertProgress', 'mustTarget', 'skillSealed', 'burn', 'commandeered',
  // 일기토 · 설전에 이긴 쪽의 효과(2026-11-23) — `build_ui.py`의 `emblem_duel_boon` · `emblem_debate_boon`
  'duelBoon', 'debateBoon',
]);
const skillEmblem = (name: string): string | undefined => (SKILL_EMBLEMS.has(name) ? `ui/emblems/${name}.png` : undefined);

function emblemFor(s: ActiveStatus): string | undefined {
  // 유언계책의 표식은 곽가 쪽(`deathCurse`)과 같은 그림이다 — 둘이 짝으로 읽히게
  if (s.status === 'deathMark') return skillEmblem('deathCurse');
  // 고육지책의 두 표식은 옛 고육지책 그림(`damageRedirect`)을 함께 쓴다(2026-11-10)
  if (s.status === 'bitterBond' || s.status === 'bitterPartner') return skillEmblem('damageRedirect');
  if (s.status === 'dot') return s.magnitudePct !== undefined ? skillEmblem('burn') : emblemUrl(s.period === 100 ? 'jil-byeong' : 'tal-jin');
  const tactic = EMBLEM[s.status];
  return tactic ? emblemUrl(tactic) : skillEmblem(s.status);
}

export function statusEntries(state: BattleState, unit: UnitState): StatusEntry[] {
  const out: StatusEntry[] = [];
  const auras = aurasOn(state, unit.id);

  for (const s of unit.statuses) {
    // 제 오라 안에 선 시전자(허저 「단기도강」)는 오라 배지 하나만 — 둘레 아군과 같은 배지다(2026-11-11 기획자, 둘이 겹쳐 보였다).
    // 적에게 거는 오라(여포)는 시전자가 그 안에 안 들어서 시전자 쪽 배지가 그대로 남는다
    if (auras.some((a) => a.source === unit.id && a.status === s.status)) continue;
    const label = statusLabel(s.status);
    const remain = s.expiresAt !== undefined ? Math.max(0, s.expiresAt - state.time) : 0;
    // 탈진·질병은 해제 전까지 영구다 (GDD §3.7) — 남은 시간이 아니라 「풀릴 때까지」로 적는다
    // 남은 시간은 일로(시각 100 = 1일, 2026-10-27 기획자) — 게임 정보의 시계처럼 소수 첫째 자리에서 버린다(299 → 2.9일)
    const detail = s.status === 'deathCurse' || s.status === 'deathMark' ? curseDetail(state, unit, s)
      : s.expiresAt !== undefined ? t('chip.remainTime', { n: daysText(remain) })
      : s.charges !== undefined ? t('chip.remainUses', { n: s.charges })
      : t('chip.untilCleansed');
    const icon = emblemFor(s);
    out.push({
      key: s.status, kind: statusKind(s.status), label,
      icon,
      portrait: icon ? undefined : state.units[s.sourceUnit ?? unit.id]?.officer ?? unit.officer,
      // 고유기술이 건 지속 피해(화소연영 — 최대 HP 비율)는 제 설명을 쓴다(2026-11-09 기획자 — 공용 설명은 탈진 · 질병까지 아울러 길었다)
      explain: (tip) => s.status === 'dot' && s.magnitudePct !== undefined
        ? tip.showRaw(statusKind(s.status), label, t('status.dot.burn.desc', { n: Math.round(s.magnitudePct * 100) }), detail)
        : tip.show(s.status, detail),
    });
  }

  // ── 오라 — 이 유닛에는 흔적이 없다. 엔진에 물어서 채운다. 그림은 오라를 켠 장수 ──
  for (const aura of auras) {
    const info = auraInfo(state, aura);
    // 남은 길이는 시전자에게 걸린 표식의 것 — 「벗어나면 풀린다」 대신 남은 일을 적는다(2026-11-11 기획자)
    const mark = state.units[aura.source]?.statuses.find((x) => x.status === aura.status);
    const detail = mark?.expiresAt !== undefined ? t('chip.remainTime', { n: daysText(Math.max(0, mark.expiresAt - state.time)) }) : t('chip.untilCleansed');
    out.push({
      key: `aura:${aura.status}`, kind: aura.kind, label: info.owner,
      icon: skillEmblem(aura.status),
      portrait: state.units[aura.source]?.officer,
      explain: (tip) => tip.showRaw(aura.kind, t('chip.aura.title', { who: info.owner }), info.text, detail),
    });
  }

  if (unit.control) {
    const control = unit.control;
    const byOfficer = combatantById.get(state.units[control.by]?.officer ?? '');
    const by = byOfficer ? pickOfficerName(byOfficer) : '?';
    const permanent = control.uses === null;
    const moveOnly = control.mode === 'moveOnly';
    const label = t(moveOnly ? 'chip.control.moveOnly' : 'chip.control');
    // 「책략까지」 — 순욱 「구호탄랑」(2026-11-09): 명상 · 책략 · 아이템도 조종하는 쪽이 고른다
    const desc = t(moveOnly ? 'chip.control.desc.moveOnly' : control.mode === 'withTactics' ? 'chip.control.desc.withTactics' : 'chip.control.desc.moveAndAttack');
    out.push({
      key: 'control', kind: 'debuff', label,
      // 「유인」 · 「초선」은 책략 그림, 영구 조종(유비 「삼고초려」)은 고유기술 엠블럼
      icon: permanent || control.mode === 'withTactics' ? skillEmblem('commandeered') : emblemUrl(moveOnly ? 'yu-in' : 'cho-seon'),
      portrait: state.units[control.by]?.officer,
      explain: (tip) => tip.showRaw('debuff', label, desc,
        control.until !== undefined ? t('chip.remainTime', { n: daysText(Math.max(0, control.until - state.time)) })
          : permanent ? t('chip.control.byPermanent', { who: by })
          : t('chip.control.byTurns', { who: by, n: control.uses! })),
    });
  }
  return out;
}

/** 시각 → 「2.9일」 — 소수 첫째 자리에서 버린다 */
const daysText = (time: number): string => t('card.wait.days', { days: (Math.floor(time / 10) / 10).toFixed(1) });

/**
 * 곽가 「유언계책」의 길이 (2026-10-28 기획자) — 풀어 주는 수단이 없어 「해제되기 전까지」는 틀린 말이다.
 * 곽가가 살아 있으면 「곽가 사망 시 카운트다운 시작」, 쓰러졌으면 그 예약(`pending`)까지 남은 일.
 */
function curseDetail(state: BattleState, unit: UnitState, s: ActiveStatus): string {
  const gwakId = s.status === 'deathMark' ? s.sourceUnit : unit.id;
  const gwak = gwakId ? state.units[gwakId] : undefined;
  const officer = gwak ? combatantById.get(gwak.officer) : undefined;
  if (gwak?.alive) return t('chip.curse.armed', { who: officer ? pickOfficerName(officer) : '?' });
  const due = state.pending.find((p) => p.kind === 'markedDies' && p.source === gwakId && p.target === unit.id);
  return due ? t('chip.curse.fuse', { n: daysText(Math.max(0, due.at - state.time)) }) : t('chip.untilCleansed');
}

/**
 * 화면 갱신 판단용 지문.
 *
 * 오라는 **다른 유닛이 움직이면** 붙었다 떨어졌다 한다 — 이 유닛의 상태는 하나도 안 바뀌는데
 * 표시는 바뀌어야 한다. 갱신 캐시 키에 이걸 섞지 않으면 배지가 늦게 따라온다.
 */
export const auraKey = (state: BattleState, unit: UnitState): string =>
  aurasOn(state, unit.id).map((a) => `${a.source}:${a.status}`).join(',');

/** 오라를 켠 장수 이름과, 당하는 쪽 기준의 설명문 */
function auraInfo(state: BattleState, aura: ActiveAura): { owner: string; text: string } {
  const source = state.units[aura.source];
  const officer = source ? combatantById.get(source.officer) : undefined;
  const skill = officer?.uniqueSkill ? skillById.get(officer.uniqueSkill) : undefined;
  const owner = officer ? pickOfficerName(officer) : '?';
  const effect = auraText(aura.status) ?? statusDesc(aura.status);
  return {
    owner,
    text: skill ? t('chip.aura.bySkill', { skill: pickSkillName(skill), effect }) : effect,
  };
}
