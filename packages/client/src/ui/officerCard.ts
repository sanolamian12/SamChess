/**
 * 장수 카드 — pptx 105쪽 (2026-10-09 기획자 확정, 97 · 98쪽의 글자 카드를 갈음한다)
 *
 * ```
 *   (엠블럼)(엠블럼)(엠블럼)(엠블럼)(엠블럼)(엠블럼)   ← 위 테에 박힌 걸린 상태. 6개 넘으면 1 · 6번이 ← · →
 *  ┌──────────────────────────────────────┐
 *  │ ┌────────┐        감녕                │
 *  │ │ 초상    │   [룩] (S)  Lv1            │   ← 기물 · 등급 그림
 *  │ └────────┘                            │
 *  │ (칼)   91   │ HP [■■■■■■■ 10/10]      │   ← 무 · 지 · 통은 그림, HP · MP는 막대
 *  │ (책)   54   │ MP [■■■■■■■  5/5]       │
 *  │ (투구) 84   │ AT            2-4       │   ← 평타-크리티컬 (28쪽 표기, 엔진의 `attackRange`)
 *  │ [ 고유기술 라벨 (네온) ]       SP 6     │   ← 눌러서 고유기술 팝업(영상 없음). SP 색 = 상태
 *  └──────────────────────────────────────┘
 * ```
 *
 * **글자를 그림으로 바꾼 이유** — 다국어에서 낱말 길이가 달라 줄이 넘치고 칸에 세로 스크롤이 생겼다(기획자).
 * 남은 글자는 이름 · 숫자 · HP/MP/AT · Lv · SP뿐이고 모두 언어에 따라 길이가 안 변한다.
 *
 * **하나를 네 곳에서 쓴다** — 적 차례의 왼쪽 판(지금 차례인 적) · 오른쪽 판(지목된 대상) · 내 차례의 오른쪽 판(지금 차례 장수) ·
 * 판의 장수를 누르면 뜨는 장수 팝업. 그래서 넷이 언제나 같은 꼴이다(2026-10-09 「통일」 지정).
 * 능력치는 부상을 반영한 `officerStats`, AT는 `attackRange`, 고유기술 상태는 `skillStatus` — 화면이 다시 계산하지 않는다.
 *
 * 읽기 전용이다 — 여기서는 아무 의도도 만들지 않는다.
 */

import {
  DUEL_CHALLENGER_PIECE, FORMULA, attackRange, challengeTargets, duelExempt, duelRulesOn, duelUsedBy, officerStats, skillStatus, uniqueSkillCost,
} from '@samchess/rules';
import type { BattleState, DuelKind, Side, UnitState } from '@samchess/rules';
import { combatantById, itemById, skillById } from '@samchess/data';
import { itemImage, itemName } from '../screens/itemText.ts';
import { setOfficerArt, skillArtUrl } from './art.ts';
import { gradeBadge } from './grade.ts';
import { collectionBadge } from './collectionBadge.ts';
import { pieceArtUrl } from './pieceIcon.ts';
import { auraKey, statusEntries, type StatusEntry } from './statusChips.ts';
import type { StatusPopup } from './statusPopup.ts';
import type { StatusVeil } from '../battle/poses.ts';
import { currentLang, t } from '../i18n/index.ts';
import { pickOfficerName, pickSkillName } from '../i18n/story.ts';
import { spIcon } from './spIcon.ts';
import { gameIconEl, type GameIconName } from './gameIcon.ts';
import { levelBadgeImg } from './levelBadge.ts';

/** 엠블럼 자리 수 — 넘치면 1 · 6번 자리가 화살표가 되고 가운데 넷이 한 쪽이다 (105쪽) */
const SLOTS = 6;
const PER_PAGE = SLOTS - 2;

/**
 * 카드가 판 밖의 것을 알아야 하는 둘 — 씬이 한 번 정한다.
 *  · `humanSide` — 기물 그림의 아군/적군 색
 *  · `openSkill` — 고유기술 라벨을 누르면 여는 고유기술 팝업(발동 영상 없음, 배치 화면의 라벨과 같은 창)
 * 네 곳의 생성자로 하나씩 실어 나르면 한 곳만 빠져도 조용히 다르게 그린다 — 그래서 여기 한 곳에 둔다.
 */
let viewer: Side | null = 'P1';
let openSkill: ((skillId: string) => void) | null = null;
/**
 * 연출이 아직 안 붙인 배지 · 지금 번쩍이는 배지 (2026-10-09, `poses.ts`의 `RevealCue`).
 * `state`는 판정이 끝난 값이라 그대로 그리면 카메라가 시전자에게 가기도 전에 대상 카드에 배지가 붙어 있었다.
 */
let veil: (unitId: string) => StatusVeil = () => NO_VEIL;
const NO_VEIL: StatusVeil = { hidden: new Set(), flashing: new Set() };
/**
 * 지금 그려야 할 HP — 판의 게이지와 같은 값(`PoseDirector.shownHp`). `unit.hp`는 맞은 뒤 값이라 그대로 그리면 공격 자세가 나오기도 전에
 * 카드의 게이지가 먼저 줄었다(2026-11-10 기획자, 장합 판의 반격). 게이지는 맞는 자세가 뜨는 순간 줄어든다
 */
let hpOf: (unit: UnitState) => number = (u) => u.hp;
/**
 * 카드를 띄울 만큼 판에 아직 서 있는가 — 쓰러졌어도 그 타격의 연출이 끝나기 전(게이지가 아직 남았다)이면 서 있다.
 * `unit.alive`만 보면 마지막 일격(반격으로 쓰러진 장남, 2026-11-10 기획자)이 도는 동안 아래 판이 통째로 비었다
 */
export const cardStanding = (unit: UnitState | undefined): boolean => !!unit && (unit.alive || hpOf(unit) > 0);
export function configureOfficerCard(opts: {
  humanSide: Side | null; openSkill: (skillId: string) => void; veil?: (unitId: string) => StatusVeil;
  shownHp?: (unit: UnitState) => number;
}): void {
  viewer = opts.humanSide;
  openSkill = opts.openSkill;
  veil = opts.veil ?? (() => NO_VEIL);
  hpOf = opts.shownHp ?? ((u) => u.hp);
}

/** 장수마다 보고 있는 엠블럼 쪽 — 카드가 다시 그려져도(HP가 바뀌어도) 넘겨 둔 쪽이 유지된다 */
const pageOf = new Map<string, number>();

/** 카드가 바뀌었는가를 가르는 열쇠 — 판들이 매 프레임 DOM을 갈아엎지 않게 */
export function officerCardKey(state: BattleState, unit: UnitState): string {
  return `${unit.id}|${hpOf(unit)}|${unit.maxHp}|${unit.mp}|${unit.maxMp}|${unit.at}|${unit.alive}`
    + `|${unit.statuses.map((s) => `${s.status}:${s.expiresAt ?? ''}:${s.charges ?? ''}`).join(',')}`
    + `|${unit.control ? `${unit.control.by}:${unit.control.uses}` : ''}`
    + `|${skillStatus(state, unit.id)}|${auraKey(state, unit)}|${currentLang()}`
    + `|${veilKey(veil(unit.id))}`
    + `|${JSON.stringify(unit.duelWound ?? {})}`
    + `|${unit.held ?? ''}:${unit.itemUsed ?? ''}|${JSON.stringify(state.duelUsed?.[unit.side] ?? {})}:${JSON.stringify(unit.duelBenched ?? {})}:${duelReady(state, unit)}`;
}

// 전의 · 정신력 줄은 카드에 없다 — 걸거나 받는 때(신청 확인창 · 받는 팝업 · 합 화면)에만 보인다 (2026-11-07 기획자)

const veilKey = (v: StatusVeil): string => (v.hidden.size + v.flashing.size === 0 ? ''
  : `${[...v.hidden].join(',')}/${[...v.flashing].join(',')}`);

export function renderOfficerCard(state: BattleState, unit: UnitState, tip: StatusPopup): HTMLElement {
  const officer = combatantById.get(unit.officer)!;
  const card = el('div', 'oc');
  card.dataset.unit = unit.id;      // 스모크가 이것으로 「누구의 카드인가」를 본다
  card.dataset.side = unit.side;

  // ── 위 테의 엠블럼 ──
  const emblems = el('div', 'oc-emblems');
  const v = veil(unit.id);
  paintEmblems(emblems, unit.id, statusEntries(state, unit).filter((e) => !v.hidden.has(e.key)), tip, v.flashing);

  // ── 초상(금빛 밧줄 액자) + 이름 · [기물] [등급] Lv ──
  const top = el('div', 'oc-top');
  const frame = el('div', 'oc-frame');
  const img = document.createElement('img');
  img.className = 'oc-portrait';
  img.alt = pickOfficerName(officer);
  setOfficerArt(img, unit.officer);
  frame.append(img);
  // 컬렉션 효과 인장 — 초상 왼쪽 아래 모서리. 상태 엠블럼(위 테)과 자리를 나눈다 (`collectionBadge.ts`)
  const fx = collectionBadge(unit, tip);
  if (fx) frame.append(fx);
  const id = el('div', 'oc-id');
  const head = el('div', 'oc-head');
  const piece = document.createElement('img');
  piece.className = 'oc-piece';
  piece.dataset.piece = unit.piece;
  piece.alt = unit.piece;
  piece.title = unit.piece;
  piece.src = pieceArtUrl(unit.piece, viewer === null ? unit.side === 'P1' : unit.side === viewer);
  // 레벨은 배지 그림(2026-11-18 기획자) — 메타 화면의 장수 상세와 같은 그림
  head.append(piece, gradeBadge(officer.grade), levelBadgeImg(unit.level, 'oc-lv'));
  id.append(text('div', 'oc-name', pickOfficerName(officer)), head);
  top.append(frame, id);

  // ── 무 · 지 · 통(그림) | HP · MP 막대 · AT ──
  const s = officerStats(unit);
  const base = el('div', 'oc-base');
  base.append(
    icon('might', t('oc.might'), s.might), icon('intellect', t('oc.intellect'), s.intellect),
    icon('leadership', t('oc.leadership'), s.leadership),
  );
  card.style.setProperty('--ld', String(String(s.leadership).length));   // 고유기술 자리(아래 칸 카드)가 통솔력 숫자의 길이를 본다
  const at = attackRange(state, unit.id);
  const vitals = el('div', 'oc-vitals');
  vitals.append(
    bar('hp', 'HP', hpOf(unit), unit.maxHp),
    bar('mp', 'MP', unit.mp, unit.maxMp),
    stat('at', 'AT', `${at.min}-${at.max}`),
  );
  const mid = el('div', 'oc-mid');
  mid.append(base, vitals);

  // 속 상자 — 여백 · 간격을 카드 폭(`cqw`)으로 잡으려면 카드(크기 기준 상자) **안쪽**에 있어야 한다(자기 여백의 cqw는 바깥 기준을 본다)
  const inner = el('div', 'oc-in');
  inner.append(top, mid);
  inner.append(skillRow(state, unit), heldCell(unit), duelCell(state, unit));
  card.append(emblems, inner);
  return card;
}

/**
 * 엠블럼 줄 — 여섯 자리. 넘치면 1번 · 6번이 ← · →(`btn-backarrow.png`, →는 뒤집은 것)이고 가운데 넷이 한 쪽이다.
 * 끝 쪽에서는 그쪽 화살표가 흐려진다. 누르면 줄만 다시 그린다 — 카드 전체를 다시 그리면 말풍선이 닫힌다.
 */
function paintEmblems(
  host: HTMLElement, unitId: string, entries: StatusEntry[], tip: StatusPopup, flashing: ReadonlySet<string> = new Set(),
): void {
  const pages = entries.length > SLOTS ? Math.ceil(entries.length / PER_PAGE) : 1;
  const page = Math.min(pageOf.get(unitId) ?? 0, pages - 1);
  const shown = pages === 1 ? entries : entries.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE);
  host.dataset.count = String(entries.length);
  host.dataset.page = `${page + 1}/${pages}`;
  const arrow = (dir: -1 | 1): HTMLElement => {
    const b = document.createElement('button');
    b.className = `em-arrow ${dir < 0 ? 'prev' : 'next'}`;
    b.dataset.action = dir < 0 ? 'emblemPrev' : 'emblemNext';
    b.disabled = dir < 0 ? page === 0 : page === pages - 1;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      pageOf.set(unitId, page + dir);
      paintEmblems(host, unitId, entries, tip);
    });
    return b;
  };
  const items = shown.map((entry) => {
    const b = document.createElement('button');
    b.className = `em ${entry.kind}`;
    b.dataset.status = entry.key;
    b.dataset.kind = entry.kind;
    b.title = entry.label;
    // 방금 붙은 배지 — 그 자리가 번쩍인다(나쁜 것 검정 · 좋은 것 흰색). 한 번 돌고 끝나는 CSS 애니메이션이다
    if (flashing.has(entry.key)) b.classList.add('em-reveal');
    if (entry.icon) {
      b.style.backgroundImage = `url(${entry.icon})`;
    } else {
      // 임시 엠블럼 — 버프 금테 · 디버프 보라테 안에 건 장수의 초상 (그림을 받으면 `EMBLEM`에 더한다)
      b.classList.add('em-temp');
      if (entry.portrait) {
        const face = document.createElement('img');
        face.alt = '';
        setOfficerArt(face, entry.portrait as never);
        b.append(face);
      }
    }
    b.addEventListener('click', (e) => { e.stopPropagation(); entry.explain(tip); });
    return b;
  });
  host.replaceChildren(...(pages === 1 ? items : [arrow(-1), ...items, arrow(1)]));
}

/** 고유기술 라벨 + SP — 상태 = 엔진의 `skillStatus`. 라벨의 네온은 순서 판과 같은 규칙, SP 글자색은 105쪽 */
function skillRow(state: BattleState, unit: UnitState): HTMLElement {
  const officer = combatantById.get(unit.officer)!;
  const skill = officer.uniqueSkill ? skillById.get(officer.uniqueSkill) : undefined;
  if (!skill) {
    // 고유기술이 없는 장수(C · D급 · 도적) — 자리는 남겨 카드 높이가 장수마다 흔들리지 않게 한다
    // 아래 칸 카드는 고유기술 아이콘을 꺼진(회색) 채로 세운다(5차, 2026-12-03 기획자) — 장수 팝업은 「—」 그대로. 둘 다 싣고 CSS가 고른다
    const none = el('div', 'oc-skill oc-noskill');
    none.dataset.state = 'none';
    const ic = gameIconEl('cmd-unique', '');
    ic.classList.add('oc-skill-ic');
    none.append(text('span', 'oc-noskill-text', '—'), ic);
    return none;
  }
  const status = skillStatus(state, unit.id);
  const row = el('div', 'oc-skill');
  row.dataset.state = status;
  row.dataset.skill = skill.id;
  row.dataset.tier = skill.tier;
  const label = document.createElement('button');
  label.className = 'oc-label';
  label.title = `「${pickSkillName(skill)}」`;
  const art = document.createElement('img');
  art.className = 'oc-label-art';
  art.alt = pickSkillName(skill);
  art.src = skillArtUrl(skill.id);
  // 라벨 그림이 없으면 기술 이름 글자로 물러난다(배치 화면의 고유기술 패널과 같은 규약)
  art.addEventListener('error', () => {
    label.dataset.noart = '';
    art.replaceWith(text('span', 'oc-label-text', `「${pickSkillName(skill)}」`));
  });
  // 아래 칸 장수 카드는 라벨 대신 고유기술 아이콘(돌림판과 같은 그림)을 세운다 — 누르면 그 장수의 고유기술 소개 (4차, 2026-12-02 기획자).
  // 둘 다 싣고 CSS가 고른다 — 장수 팝업은 라벨 그대로
  const ic = gameIconEl('cmd-unique', pickSkillName(skill));
  ic.classList.add('oc-skill-ic');
  label.append(art, ic);
  label.addEventListener('click', (e) => { e.stopPropagation(); openSkill?.(skill.id); });
  row.append(label, spCell(unit, skill.spCost));
  return row;
}

/**
 * 아이템 칸(아래 칸 카드 셋째 줄 가운데, 5차 2026-12-03 기획자) — 들고 온 것의 그림, 빈손이면 회색 빈손 그림에 금테 원.
 * 액티브를 이미 썼으면 회색이다(`itemUsed` — 들고 온 것은 판 안에서 안 바뀐다). 장수 팝업에는 안 선다(CSS)
 */
function heldCell(unit: UnitState): HTMLElement {
  const cell = el('div', 'oc-held');
  const item = unit.held ? itemById.get(unit.held) : undefined;
  if (!item) {
    cell.dataset.empty = '';
    // 빈손 그림(`assets/icons/ui/facility/빈손.png` → `icons/facility/empty-hand.png`, `build_icons_composed.py`) — 회색은 CSS
    const hand = document.createElement('img');
    hand.src = 'icons/facility/empty-hand.png';
    hand.alt = '';
    hand.draggable = false;
    hand.addEventListener('error', () => hand.replaceWith(gameIconEl('equip-revoke', '')));
    cell.append(hand);
    return cell;
  }
  cell.dataset.item = item.id;
  cell.title = itemName(item);
  if (unit.itemUsed) cell.dataset.used = '';
  const img = document.createElement('img');
  img.src = itemImage(item);
  img.alt = itemName(item);
  img.addEventListener('error', () => img.remove());
  cell.append(img);
  return cell;
}

/**
 * 일기토 · 설전 칸(셋째 줄 오른쪽, 5차) — 신청하는 기물(Knight 일기토 · Bishop 설전, `DUEL_CHALLENGER_PIECE`)만 그린다.
 * 쓸 수 있으면 컬러 + 네온(지금 걸 수 있으면 초록이 깜박이고 아니면 흰빛, 2026-12-15 기획자 — 판정은 엔진의 `challengeTargets`), 이 판에 진영이 이미 썼거나(`duelUsedBy`) 게이지가 비어 빠져 있으면 회색. 해당 없는 장수 · 대결 없는 판은 빈칸
 */
function duelCell(state: BattleState, unit: UnitState): HTMLElement {
  const cell = el('div', 'oc-duel');
  const kind = (Object.keys(DUEL_CHALLENGER_PIECE) as DuelKind[]).find((k) => DUEL_CHALLENGER_PIECE[k] === unit.piece);
  if (!kind || !duelRulesOn(state) || duelExempt(unit)) return cell;
  cell.dataset.kind = kind;
  if (duelUsedBy(state, unit.side, kind) || unit.duelBenched?.[kind]) cell.dataset.used = '';
  else if (duelReady(state, unit)) cell.dataset.ready = '';
  cell.append(gameIconEl(kind === 'duel' ? 'cmd-duel' : 'cmd-debate', ''));
  return cell;
}

/** 이 장수가 지금 일기토 · 설전을 걸 수 있는가 — 제 차례이고 붙은 상대가 있다 */
function duelReady(state: BattleState, unit: UnitState): boolean {
  return state.activeUnit === unit.id
    && (Object.keys(DUEL_CHALLENGER_PIECE) as DuelKind[]).some((k) => challengeTargets(state, unit.side, k).length > 0);
}

/**
 * SP 칸 — 숫자는 엔진의 `uniqueSkillCost`. 컬렉션이 바꿨으면 원래 값에 줄을 긋는다(「SP ~~6~~ 5」) — 어느 컬렉션인지는
 * 초상의 인장이 말한다. 원래 값은 데이터의 `spCost` 그대로다 — 화면이 빼서 내는 것이 아니다.
 */
function spCell(unit: UnitState, base: number): HTMLElement {
  const cost = uniqueSkillCost(unit) ?? base;
  const cell = el('span', 'oc-sp');
  // 「SP」 글자 대신 향로 그림(`spIcon`, 2026-10-16)
  if (cost === base) {
    cell.append(spIcon(), document.createTextNode(String(cost)));
    return cell;
  }
  cell.dataset.altered = '';
  cell.append(spIcon(), text('s', 'oc-sp-was', String(base)), document.createTextNode(` ${cost}`));
  return cell;
}

function el(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

function text(tag: string, className: string, value: string): HTMLElement {
  const node = el(tag, className);
  node.textContent = value;
  return node;
}

/** HP · MP · AT 이름표는 그림이 대신한다(2026-10-26 — 장수 일람 · 랭킹 카드와 같은 하트 · 물방울 · 도끼). 이름은 올리면 */
const VITAL_ICON: Record<string, GameIconName> = { hp: 'stat-hp', mp: 'stat-mp', at: 'stat-at' };

function stat(kind: string, label: string, value: string): HTMLElement {
  const wrap = el('div', `oc-stat ${kind}`);
  const k = el('i', '');
  k.append(VITAL_ICON[kind] ? gameIconEl(VITAL_ICON[kind]!, label) : label);
  wrap.append(k, text('b', '', value));
  return wrap;
}

/** HP · MP — 막대 위에 「지금/최대」. 빈 쪽 색(HP 빨강 · MP 회색)이 깎인 양이다 (105쪽) */
function bar(kind: 'hp' | 'mp', label: string, now: number, max: number): HTMLElement {
  const wrap = stat(kind, label, `${now}/${max}`);
  const track = el('span', 'oc-bar');
  const fill = el('span', 'oc-fill');
  fill.style.width = `${max > 0 ? Math.max(0, Math.min(1, now / max)) * 100 : 0}%`;
  track.append(fill);
  wrap.querySelector('b')!.before(track);
  track.append(wrap.querySelector('b')!);
  return wrap;
}

/** 무 · 지 · 통 — 낱말 대신 그림(`icons/stat-*.png`, 장수 일람과 같은 것). 이름은 툴팁 */
function icon(kind: 'might' | 'intellect' | 'leadership', name: string, value: number): HTMLElement {
  const wrap = el('div', `oc-ab ${kind}`);
  wrap.title = name;
  const img = document.createElement('img');
  img.src = `icons/stat-${kind}.png`;
  img.alt = name;
  wrap.append(img, text('b', '', String(value)));
  return wrap;
}
