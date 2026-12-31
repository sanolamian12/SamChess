/**
 * **시즌 표** (2026-12-26, 수익 모델 트랙 ⑥ — `docs/수익모델/로드맵.md` 결정 4 · 6 · 16 · 18 · 34, `Design/시즌패스_기획.html` §2 · §3).
 *
 * 한 해의 자리 일곱(여름 자리는 네 해 주기로 갈린다 — `SUMMER_CYCLE`) → 갈래(의상) · 시대 · 여닫는 시각 · 끝 칸 장수.
 * **시대와 끝 칸은 적지 않고 낸다** — 시대는 해마다 한 칸 밀리고(`eraAt`), 끝 칸은 순환에서 나온다(`finaleOf`).
 * 근거 셈 `Design/시즌패스_기획_셈.mjs`와 같은 표인지는 `test/season.test.ts`가 그 파일을 읽어 맞춘다.
 *
 * **「옷이 있는 사람인가」(`hasOutfit`)도 여기 하나다** — 해금(이 트랙) · 옷장 · 굽기(⑦)가 함께 읽는다.
 *
 * 날의 경계는 UTC. 순수 함수다 — 시각은 밖에서 받는다.
 */
import { OFFICERS, officerById } from '@samchess/data';
import type { SeasonEdition, SkinId } from '@samchess/data';
import type { Grade, OfficerId } from '@samchess/rules';

const DAY_MS = 86_400_000;

/** 시대 — 컬렉션의 `era` 1 ~ 7(8은 열전이라 시즌이 없다) */
export type EraNo = 1 | 2 | 3 | 4 | 5 | 6 | 7;
type RosterGrade = 'S' | 'A' | 'B' | 'C' | 'D';

/** 시대 명단 96명 — 장수 이름(정본은 셈의 `ROSTERS`). 한 장수는 한 시대에만. **S의 차례가 끝 칸의 차례다** */
const ROSTER_NAMES: Readonly<Record<EraNo, Readonly<Record<RosterGrade, readonly string[]>>>> = {
  1: { S: ['조조', '장비', '손견'], A: ['동탁', '화웅', '정보'], B: ['원술', '조홍', '유표', '괴월'], C: ['공손찬'], D: ['서영'] },
  2: { S: ['여포', '태사자', '가후', '순욱', '서황'], A: ['장소', '마등', '주태'], B: ['진궁', '장수', '손건', '공융'], C: ['고순', '학맹'], D: ['미축', '한섬'] },
  3: { S: ['관우', '장료', '곽가', '하후돈'], A: ['안량', '문추', '전풍', '저수'], B: ['심배', '곽도', '순우경'], C: ['원소'], D: ['허유'] },
  4: { S: ['제갈량', '주유', '서서', '노숙', '방통'], A: ['조인', '정욱', '황개', '능통'], B: ['채모', '감택', '서성'], C: ['장윤'], D: ['유기'] },
  5: { S: ['손권', '황충', '마초', '허저', '방덕', '여몽'], A: ['법정', '하후연', '관평', '엄안'], B: ['악진', '양수'], C: ['우금'], D: ['미방'] },
  6: { S: ['유비', '육손', '조운', '감녕'], A: ['관흥', '장포', '마량', '사마가', '오란'], B: ['주연', '황권', '축융'], C: ['조비'], D: ['양임'] },
  7: { S: ['사마의', '강유', '장합'], A: ['위연', '사마사', '사마소', '학소'], B: ['마속', '왕평', '마대', '비위'], C: ['마충'], D: ['유선'] },
};

const idByName = new Map(OFFICERS.map((o) => [o.name, o.id as OfficerId]));
/** 이름 → id. 데이터에서 이름이 바뀌면 여기서 바로 던진다(조용히 명단에서 빠지지 않게) */
const idOf = (name: string): OfficerId => {
  const id = idByName.get(name);
  if (!id) throw new Error(`시즌 명단에 없는 장수 이름이다 — ${name}`);
  return id;
};
const ids = (names: readonly string[]): readonly OfficerId[] => names.map(idOf);

export type EraRoster = Readonly<Record<RosterGrade, readonly OfficerId[]>>;
export const ERA_ROSTERS = Object.fromEntries(Object.entries(ROSTER_NAMES).map(([era, r]) =>
  [era, { S: ids(r.S), A: ids(r.A), B: ids(r.B), C: ids(r.C), D: ids(r.D) }])) as unknown as Readonly<Record<EraNo, EraRoster>>;

const MEMBERS = Object.fromEntries(Object.entries(ERA_ROSTERS).map(([era, r]) =>
  [era, new Set<OfficerId>([...r.S, ...r.A, ...r.B, ...r.C, ...r.D])])) as unknown as Readonly<Record<EraNo, ReadonlySet<OfficerId>>>;

export const inEraRoster = (era: EraNo, officer: OfficerId): boolean => MEMBERS[era].has(officer);

/** 밸런타인의 고정 칸 — 여자 장수 아이템을 쓸 사람을 패스가 준다. 시대가 바뀌어도 그대로 */
export const VALENTINE_FREE_C = idOf('이명');
export const VALENTINE_PAID_B = idOf('축융');
const EMPEROR_ID = idOf('헌제');
/** 끝 칸이 언제나 헌제인 시대 — 이릉 · 남정(헌제 폐위 · 조비 즉위, 결정 34) */
const EMPEROR_ERA: EraNo = 6;

// ── 자리 ─────────────────────────────────────────────────────

/** 한 해의 자리 — 여는 날 · 닫는 날(`[월, 일]`, UTC, **닫는 날도 든다**). 닫는 달이 여는 달보다 앞이면 다음 해 */
interface SlotRow { skin: SkinId; /** 갈래와 다를 때만 — 월드컵 해의 스포츠 */ edition?: SeasonEdition; open: readonly [number, number]; close: readonly [number, number] }
/** 여름 자리(4)는 여기 없다 — 해마다 달라 `SUMMER_CYCLE`이 낸다 */
const SUMMER_SLOT = 4;
const SLOTS: readonly (SlotRow | null)[] = [
  { skin: 'valentine', open: [2, 14], close: [3, 14] },
  { skin: 'samguk', open: [4, 4], close: [5, 1] },
  { skin: 'britain', open: [5, 23], close: [6, 19] },
  null,
  { skin: 'hangawi', open: [9, 5], close: [10, 3] },
  { skin: 'sengoku', open: [10, 18], close: [11, 14] },
  { skin: 'winter', open: [12, 6], close: [1, 2] },
];
export const SEASON_SLOTS = SLOTS.length;
/**
 * **여름 자리의 네 해 주기** — 해 ÷ 4의 나머지가 곧 줄이다(2026-12-31 기획자): 0 하계 올림픽 해 · 1 여름휴가 · 2 월드컵 해 · 3 그리스 · 페르시아.
 * 해를 적지 않으니 표가 끝나는 해가 없다. 대회 날짜가 굳어 4주 안에 안 들면(2032 올림픽 · 2034 월드컵) 그해를 다시 본다.
 */
const SUMMER_CYCLE: readonly [SlotRow, SlotRow, SlotRow, SlotRow] = [
  { skin: 'sports', open: [7, 4], close: [7, 31] },
  { skin: 'summer', open: [7, 11], close: [8, 7] },
  { skin: 'sports', edition: 'sports2', open: [7, 4], close: [7, 31] },
  { skin: 'hellas', open: [7, 11], close: [8, 7] },
];

/** 첫 시즌 — 2027-04-04 ③ 관도 × 한국 삼국 (결정 16) */
export const SEASON_LAUNCH = { year: 2027, slot: 2, era: 3 } as const;

const mod7 = (n: number): number => ((n % 7) + 7) % 7;

/** 그 해 그 자리(1 ~ 7)의 시대 — 해마다 한 칸 민다. 첫 시즌 전이면 `null` */
export function eraAt(year: number, slot: number): EraNo | null {
  if (year < SEASON_LAUNCH.year || (year === SEASON_LAUNCH.year && slot < SEASON_LAUNCH.slot)) return null;
  return (mod7(slot + (year - SEASON_LAUNCH.year) + (SEASON_LAUNCH.era - 1 - SEASON_LAUNCH.slot)) + 1) as EraNo;
}

/** 이 시즌 앞에 같은 시대가 몇 번 섰나 — 패스의 장수들이 이만큼씩 명단을 돈다 */
export function eraTurn({ year, slot, era }: Pick<Season, 'year' | 'slot' | 'era'>): number {
  let before = 0;
  for (let y = SEASON_LAUNCH.year; y <= year; y++) {
    for (let s = 1; s <= SEASON_SLOTS; s++) {
      if (y === year && s >= slot) break;
      if (eraAt(y, s) === era) before += 1;
    }
  }
  return before;
}

/**
 * **끝 칸(유료 20)의 장수** — 무작위 없이 시즌마다 정해져 있다(결정 34). 이릉 · 남정은 언제나 헌제, 그 밖은 그 시대 명단의 S를
 * **그 시대가 다시 설 때마다** 명단 차례로 하나씩.
 */
function finaleOf(year: number, slot: number, era: EraNo): OfficerId {
  if (era === EMPEROR_ERA) return EMPEROR_ID;
  const s = ERA_ROSTERS[era].S;
  return s[eraTurn({ year, slot, era }) % s.length]!;
}

export interface Season {
  /** `{여는 해}-{갈래}` — 계정 · 장부에 남는 이름. 바꾸지 않는다 */
  id: string;
  year: number;
  slot: number;
  skin: SkinId;
  /** 시즌 아이템 넷 · 이벤트 창의 소개를 고르는 판 — 월드컵 해의 스포츠만 갈래와 다르다(`sports2`) */
  edition: SeasonEdition;
  era: EraNo;
  openAt: number;
  /** 닫히는 시각 — **이 순간부터는 닫혔다**(닫는 날의 다음 날 0시 UTC) */
  closeAt: number;
  days: number;
  /** 끝 칸(유료 20)의 장수 */
  finale: OfficerId;
}

/** 그 해 그 자리의 시즌 — 첫 시즌 전이면 `null` */
export function seasonOf(year: number, slot: number): Season | null {
  const era = eraAt(year, slot);
  const row = slot === SUMMER_SLOT ? SUMMER_CYCLE[year % 4] : SLOTS[slot - 1];
  if (era === null || !row) return null;
  const openAt = Date.UTC(year, row.open[0] - 1, row.open[1]);
  const closeAt = Date.UTC(row.close[0] < row.open[0] ? year + 1 : year, row.close[0] - 1, row.close[1]) + DAY_MS;
  return {
    id: `${year}-${row.skin}`, year, slot, skin: row.skin, edition: row.edition ?? row.skin, era, openAt, closeAt,
    days: (closeAt - openAt) / DAY_MS, finale: finaleOf(year, slot, era),
  };
}

/** 한 해의 시즌 — 여는 차례 */
export const seasonsOfYear = (year: number): Season[] =>
  SLOTS.map((_, i) => seasonOf(year, i + 1)).filter((s): s is Season => s !== null);

// ── 시험용 — 그 프로세스 안에서만 ────────────────────────────

/**
 * **시험용 시즌 옮기기** — 첫 시즌이 2027-04-04라 그 전에는 열린 시즌이 없다. 개발 서버(`SAMCHESS_DEV_SEASON`) · 스모크 · 개발 화면이
 * 그 시즌을 `openAt`부터 연 것으로 친다(길이는 그대로). `POLICY_TUNING`처럼 그 프로세스 안에서만 덮고, **운영 서버는 이 값이 있으면 뜨지 않는다**
 * (`server-api/src/environment.ts`). 게임 규칙이 이 값을 쓰는 일은 없다.
 */
export const SEASON_TUNING: { test: { id: string; openAt: number } | null } = { test: null };

function shifted(s: Season): Season {
  const t = SEASON_TUNING.test;
  return t && t.id === s.id ? { ...s, openAt: t.openAt, closeAt: t.openAt + s.days * DAY_MS } : s;
}

// ── 찾기 ─────────────────────────────────────────────────────

/** 이름으로 — 없는 시즌이면 `null` */
export function seasonById(id: string): Season | null {
  const m = /^(\d{4})-([a-z]+)$/.exec(id);
  const found = m ? seasonsOfYear(Number(m[1])).find((s) => s.skin === m[2]) : undefined;
  return found ? shifted(found) : null;
}

const isOpenAt = (s: Season, ms: number): boolean => ms >= s.openAt && ms < s.closeAt;

/** 그 시각에 열린 시즌 — 쉼이면 `null`. 시즌은 서로 겹치지 않는다(앞 쉼 14일 이상) */
export function seasonAt(ms: number): Season | null {
  if (!Number.isFinite(ms)) return null;
  const t = SEASON_TUNING.test;
  if (t) {
    const s = seasonById(t.id);
    if (s && isOpenAt(s, ms)) return s;
  }
  const year = new Date(ms).getUTCFullYear();
  // 크리스마스 시즌이 해를 넘긴다 — 앞 해도 본다
  for (const y of [year - 1, year]) for (const s of seasonsOfYear(y)) if (s.id !== t?.id && isOpenAt(s, ms)) return s;
  return null;
}

/** 그 시각 뒤에 처음 열리는 시즌 */
export function nextSeason(ms: number): Season {
  const from = Math.max(SEASON_LAUNCH.year, new Date(ms).getUTCFullYear());
  for (let y = from; ; y++) for (const s of seasonsOfYear(y)) if (s.openAt > ms) return s;
}

// ── 이벤트 창 ────────────────────────────────────────────────

/**
 * **이벤트 창의 장** (결정 31) — 정해진 시즌은 시즌 표만 읽으니 서버가 보낼 것이 없다. 앞이 첫 장이다.
 * `now` 이번 시즌 · `next` 쉼 동안의 다음 시즌 · `first` 첫 시즌 전의 예고 · `sports` 대회 해의 스포츠 시즌 알림(그 시즌이 닫힐 때까지, 이미 첫 장이면 안 겹친다)
 */
export interface EventCard { kind: 'now' | 'next' | 'first' | 'sports'; season: Season }
/** 「새 장인가」를 세는 이름 — 예고로 본 시즌도 열리면 새 장이다 */
export const eventCardKey = (c: EventCard): string => `${c.kind}:${c.season.id}`;

export function eventCards(nowMs: number): EventCard[] {
  const open = seasonAt(nowMs);
  const main: EventCard = open ? { kind: 'now', season: open } : (() => {
    const season = nextSeason(nowMs);
    return { kind: season.year === SEASON_LAUNCH.year && season.slot === SEASON_LAUNCH.slot ? 'first' : 'next', season };
  })();
  const sports = seasonById(`${new Date(nowMs).getUTCFullYear()}-sports`);
  return sports && sports.id !== main.season.id && nowMs < sports.closeAt ? [main, { kind: 'sports', season: sports }] : [main];
}

// ── 의상 ─────────────────────────────────────────────────────

/**
 * **이 장수의 이 시즌 옷이 있는가** (결정 18) — E · S · A · B급은 언제나, C · D급은 **그 시즌 시대 명단에 든 사람만**.
 * 그림 파일이 아니라 규칙으로 본다(그림이 늦어도 열린 기록은 남는다). 밸런타인의 고정 칸 손님(이명, C급)도 그 시즌 옷이 있다(기획 문서 §7-5).
 */
export function hasOutfit(season: Pick<Season, 'era' | 'skin'>, officer: OfficerId): boolean {
  const grade = officerById.get(officer)?.grade as Grade | undefined;
  if (!grade) return false;
  if (grade !== 'C' && grade !== 'D') return true;
  return inEraRoster(season.era, officer) || (season.skin === 'valentine' && officer === VALENTINE_FREE_C);
}
