/**
 * 메타(계정·수집·성장) 타입 계약 — GDD §4.2 · §5 · §6 · §7
 *
 * **`packages/rules`와 같은 자리에 선다.** 룰 엔진이 전투의 권위이듯, 여기는 계정의 권위다.
 * 나중에 서버가 이 규칙을 그대로 돌리고 클라이언트는 같은 코드로 화면을 그린다 —
 * "보유하지 않은 장수를 편성했다" 같은 것을 화면이 스스로 판단하지 않게 하려는 것이다.
 *
 * 순수하게 유지한다: I/O 없음, `Date.now()` 없음, `Math.random()` 없음.
 * 저장은 `packages/client/src/meta/storage.ts`가 맡고, 난수는 시드를 받아 쓴다.
 */

import type { BuildingId, SkinId } from '@samchess/data';
import type { GuideProgress } from './guide.ts';
import type { Milestones } from './milestone.ts';
import type { PackId } from './packs.ts';
import type {
  DefensePolicy, DefenseStance, GameAiStyle, Grade, InjuryHit, Intent, OfficerId, PieceType, PolicyRoute, RosterEntry, SkillRule, TacticId, TacticRule, UnitId, Vec2, Wounds,
} from '@samchess/rules';

// ── 전적 (저장 형식 v3, 2026-08-18 · pptx 40쪽) ─────────────────

/**
 * **전적을 세는 갈래** (2026-10-28 기획자 확정, 저장 형식 v7) — 공성전(다른 도시의 수비군을 친 판)과 야전(사람과 실시간으로 둔 판).
 * 예전의 `ai` · `online`을 갈음했다. **순수 AI 대전은 전적 · 이력 · 승점 어디에도 안 센다** — 보상만 준다(`BattleOpponent`의 `ai`).
 * 내 수비군이 막은 판은 여기 없다 — 방어 기록(`defense_log`)이 따로 쌓는다(랭킹에 안 넣는다).
 */
export type OpponentKind = 'siege' | 'field';

/** 정산에 들어오는 판의 상대 — 전적 갈래 둘 + 세지 않는 AI 대전 */
export type BattleOpponent = OpponentKind | 'ai';

/**
 * 아이템을 들고 나간 판의 종류 — `marketInPlay`의 줄이 어느 판의 것인가 (2026-10-21).
 * **전적 갈래와는 다른 것이다** — 공성전도 AI 대전의 길(서버에 굳힌 판)이라 `ai`이고, 방에 붙은 판(대기열 · 선전포고)이 `online`이다.
 * 정산의 상대에서 내는 자리는 `carriedOf()` 하나다.
 */
export type CarriedBattle = 'ai' | 'online' | 'raid';

/** 이 판에 든 아이템은 어느 줄인가 — 야전만 방(`online`), 공성전 · AI 대전은 서버에 굳힌 판(`ai`) */
export const carriedOf = (opponent: BattleOpponent): CarriedBattle => (opponent === 'field' ? 'online' : 'ai');

/** 판이 도는 동안 빠져 있는 아이템 한 개 — `PlayerProfile.marketInPlay`의 한 줄 */
export interface InPlayItem {
  officer: OfficerId;
  item: string;
  /** 소모할 때 떼어 둔 구매 시각 — 돌려주면 이 시각으로 되돌린다 */
  boughtAt?: number;
  battle: CarriedBattle;
}

/** 전투의 세 결말. 엔진은 예전부터 무승부를 냈고 메타가 `boolean`으로 뭉개고 있었다 */
export type BattleResult = 'win' | 'draw' | 'lose';

/**
 * 전적 한 칸. **`plays === wins + draws + losses`는 언제나 참이다.**
 *
 * 40쪽 표는 「출전 수 · 승리 · 적격파」 세 열뿐이지만 무승부가 생겼으므로
 * 넷을 다 센다 — 출전에서 승리를 빼면 무엇이 남는지 알 수 없게 된다.
 */
export interface RecordTally {
  plays: number;
  wins: number;
  draws: number;
  losses: number;
  /** 적격파 = 적 격파 수 (§5-11) */
  kills: number;
  /** 승점 — 이긴 판마다 `winPoints()`를 더한다 (2026-10-27, GDD §7). 랭킹의 「승점」이 이 값이다 */
  points: number;
}

/**
 * 대전 이력 한 줄. **한 줄이 DB 한 행이다** (2026-08-18 기획자 지정).
 *
 * 브라우저 저장은 프로토타입이고 서버 DB로 옮길 것이 정해져 있어, 줄을 **평평하게**
 * 두고 참조를 만들지 않는다 — `seq`가 곧 PK이고, `picks`는 자식 테이블
 * (`match_officers`) 한 벌에 그대로 대응한다. 읽는 자리를 `recentMatches()` 하나로
 * 모아 둔 것도 같은 이유다. 그때 이 함수만 쿼리로 갈면 화면은 안 바뀐다.
 */
export interface MatchRow {
  /** 줄 번호. **오래된 줄을 덜어 내도 다시 쓰지 않는다** (DB 시퀀스와 같은 뜻) */
  seq: number;
  /** 기록 시각(epoch ms). **화면이 넣는다** — meta는 시계를 읽지 않는다 */
  at: number;
  /** 공성전이면 상대 도시(방어자)의 계정 id, 야전이면 상대의 계정 id. AI 대전은 이력에 안 남는다 */
  opponent: OpponentKind;
  /** 상대의 계정 id. 옛 줄 · 상대가 지워졌으면 `null` */
  opponentId: string | null;
  /**
   * 내 부대 — **칸 id**(`atk` · `def`, 2026-11-30 부대 통합 — 그전 2026-11-14 ~ 는 `atk-3v3` 등 넷). 화면이 「공격대」로 바꿔 그린다(`slotOf`).
   * 개편 전 줄은 그때의 부대 이름 글자 그대로다(화면은 칸 id가 아니면 글자를 그대로 찍는다). 없으면 `null` — 화면은 `—`
   */
  mySquad: string | null;
  /** 상대 부대 — **상대의 도시 이름**(아이디가 곧 부대명, 2026-11-14). 개편 전 줄은 그때의 부대 이름 */
  theirSquad: string | null;
  myPower: number;
  theirPower: number;
  /** 내 기준 예상 승률(0~1). `winChance(myPower, theirPower)`와 **언제나 같다** */
  chance: number;
  result: BattleResult;
  /** 내가 낸 편성. 장수별로 걸러 보려면 이게 있어야 한다 */
  picks: MatchPick[];
}

export interface MatchPick {
  piece: PieceType;
  officer: OfficerId;
  kills: number;
}

/** 레벨업마다 고르는 능력 향상 (GDD §4.2) */
export type StatPick = 'hp' | 'mp' | 'at';

/**
 * 레벨업 한 번에 고른 것 (저장 형식 v2, 2026-08-17).
 *
 * `tactics`가 배열인 이유는 **Lv6·Lv7의 지원이 둘씩 들어왔기 때문**이다 —
 * 「화계+진화」·「수계+매립」. 2026-09-03에 수계·매립을 지우고 진화를 Lv7로 옮겨
 * **지금은 언제나 길이 1**이지만, 모양은 그대로 둔다 — 낱개로 바꾸면 저장 형식이
 * 한 번 더 갈리고(마이그레이션 한 벌), 둘씩 주는 레벨이 다시 생기면 되돌려야 한다.
 */
export interface GrowthStep {
  stat: StatPick;
  tactics: TacticId[];
}

/**
 * 보유 장수 한 명.
 *
 * ────────────────────────────────────────────────────────────────
 * `growth.length === level - 1`은 **언제나** 참이다 ★
 * ────────────────────────────────────────────────────────────────
 *
 * v1은 `statPicks`(길이 = level−1)와 `tactics`(평면. Lv6·7 탓에 더 길다)를 나란히
 * 들고 있어서 **레벨과 선택이 1:1이 아니었다.** 그래서 「Lv7 캐릭터를 Lv5로 내려라」를
 * 정확히 자를 수 없었다 — 책략 배열의 어디까지가 Lv5분인지 되짚을 방법이 없다.
 *
 * 레벨별로 묶으면 **하향은 `growth.slice(0, cap - 1)` 한 줄**이 된다.
 * 그 불변식을 깨는 상태를 저장하지 않는 것이 이 형식의 전부다 —
 * 재설계(둔갑천서)가 「스택을 비운 채로」 저장되지 않는 이유도 그것이다
 * (비운 상태는 화면 안에서만 살고, `applyRespec`이 한 번에 갈아 끼운다).
 *
 * 읽을 때는 **반드시 `statPicksOf()` · `tacticsOf()`를 지난다.** 두 함수가 단일
 * 출처이고, 화면도 편성도 엔진 변환도 전투력도 거기만 부른다.
 */
export interface OfficerInstance {
  officer: OfficerId;
  level: number;
  /** 성장 스택. `growth[0]`이 Lv1→Lv2다. **길이 = level - 1** */
  growth: GrowthStep[];
  // 장수 전적 칸(`record`, `{상대}/{모드}/{기물}`)은 2026-11-20에 걷었다(기획자 — 전적은 부대로 본다). 옛 계정의 값은
  // 되접기(`readInstance`)가 골라 담지 않아 다음 저장에서 사라진다
  /**
   * **마지막으로 다친 시각**(epoch ms) (GDD §5.7, 2026-09-04). 부상인지는 `wounds`가 정한다 — 시각만 있고 원인이 없으면 건강하다.
   * 읽을 때는 `isInjured()` · `injuryHealsAt()`을 지난다. 병원 치료가 끝나도 필드는 잠시 남아 있고 `syncCity()`가 늦게 지운다.
   */
  injuredAt?: number;
  /**
   * **부상의 원인 묶음** (2026-12-14 기획자) — Overkill · 일기토 · 설전. 깎는 양은 `woundPenalty()`가 능력마다 큰 값으로 낸다.
   * **시간이 지나도 낫지 않는다** — 병원 · 요양 · 「그 장수를 빼고 한 판」만 낫게 한다(`city.ts` 머리말).
   */
  wounds?: Wounds;
  /** **치료를 시작한 시각.** 있으면 `healMsOf()` 뒤에 낫는다 */
  healingAt?: number;
  /**
   * 치료를 시작한 순간 컬렉션이 줄여 준 치료 시간(%) — 없으면 0 (2026-10-15, 오두미도).
   * **끝 시각이 아니라 비율을 적는다** — 치료 1분이 엑셀에서 오므로(`injuredAt`과 같은 결).
   * 시작 순간에 굳히는 이유는 `cityBonus.ts` 머리말: 치료 중에 완성한 컬렉션이 끝 시각을 바꾸지 않게.
   */
  healCut?: number;
}

/** 계정 하나. 온라인이 붙으면 서버 DB의 한 행이 된다. */
export interface PlayerProfile {
  /** 저장 형식 버전. 구조가 바뀌면 올리고 마이그레이션한다 */
  version: number;
  cityName: string;
  /**
   * 도시 이름을 마지막으로 바꾼 시각(epoch ms). **없으면 한 번도 안 바꿨다** —
   * 만든 직후의 이름은 쿨다운 대상이 아니다. `canRenameCity()`가 여기에 쿨다운
   * (`RENAME_COOLDOWN_MS`)을 더해 다음 변경 가능 시각을 계산한다.
   */
  cityNameChangedAt?: number;
  cityLevel: number;
  grain: number;
  /**
   * 군량을 **마지막으로 정산한 시각**(epoch ms). `0`이면 아직 정산한 적 없다.
   *
   * 시간 충전은 `syncGrain(profile, nowMs)`가 하고 **시계는 화면이 넣는다**
   * (`city.ts` 참조). 남은 자투리 시간이 다음 접속으로 이어지도록 「지금」이
   * 아니라 **번 만큼만 앞으로 민 시각**이 들어간다 — `nowMs`로 찍으면 30분씩
   * 접속하는 사람은 영원히 한 톨도 못 받는다.
   */
  grainAt: number;
  gold: number;
  materials: number;
  /**
   * 건물 레벨 (GDD §5.2, 2026-09-04 · 저장 형식 v4).
   *
   * **완전 레코드이고 `0`이 「아직 안 지었다」**다. 일곱 개가 고정이라 희소일
   * 이유가 없고, 부분 레코드로 두면 읽는 자리마다 `?? 0`이 흩어진다 —
   * 읽는 자리는 `buildingLevel(profile, id)` **하나**다.
   *
   * 기본 건물(궁궐·병영·시장)은 언제나 1 이상, 추가 건물은 0에서 시작한다.
   */
  buildings: Record<BuildingId, number>;
  /**
   * 병원에서 **바쁜 room이 비는 시각**들 (epoch ms). 지난 값은 `syncCity()`가 지운다.
   *
   * ★ **room에 번호를 붙이지 않는다.** 필요한 사실은 「몇 개가 바쁜가」뿐이라
   * 살아 있는 길이가 곧 바쁜 수다 — room을 식별하면 쓰지 않는 정체성이 저장
   * 형식에 영원히 남는다.
   */
  hospitalBusy: number[];
  /** 보유 장수 풀 — **궁궐**이 상한을 정한다 (GDD §5.4) */
  roster: Record<OfficerId, OfficerInstance>;
  /** 레벨업용 여분 카드. 처음 얻은 장수는 카드가 아니라 풀로 들어간다 */
  cards: Record<OfficerId, number>;
  /**
   * 계정 전적 — 키는 **`{상대}/{모드}`**. C2의 「도시 전적」이 이걸 쓴다.
   *
   * **장수 전적을 더해서는 만들 수 없다** — 한 판에 3~5명이 함께 뛰므로 출전 수가
   * 사람 수만큼 부풀려진다. 그래서 계정 칸을 따로 센다.
   */
  record: Record<string, RecordTally>;
  /**
   * **누적 승리** — 증축 조건이 본다(2026-11-14 기획자, `city.json`의 `winsToUpgrade`). 공성전 · 야전 · **AI 대전**의 승리를 센다 —
   * 전적(`record`)은 AI 대전을 안 세는데, 칠 도시가 없으면 [자동 매칭]이 AI로 떨어져 그것만으로는 Lv1→2(1승)에서 막힌다.
   * 정산(`applyBattleResult`)만 늘린다. **없으면 전적의 승리 합**으로 읽는다(`battleWinsOf`) — 이 값이 생기기 전의 계정
   */
  battleWins?: number;
  /** 안내가 우편으로 보낸 선물 — 첫 승리의 자재 · 첫 강화의 S급 카드 · 첫 도적떼의 철조망 · 첫 제조의 금화. **서버 소유다** (2026-12-17, `guideGift.ts`) */
  guideGifts?: Partial<Record<GuideGiftKind, GuideGift>>;
  /** 대전 이력. **최근 것이 뒤**이고 `seq` 오름차순이다 */
  matches: MatchRow[];
  /** 다음 줄 번호. 오래된 줄을 덜어 내도 **줄지 않는다** */
  matchSeq: number;
  /**
   * 부대 — **칸 둘에 고정**이다(2026-11-30 부대 통합, 저장 형식 v9): **공격대 하나 · 수비대 하나**, 각각 3 ~ 5명.
   * 부대 id가 곧 칸(`atk` · `def`, `squads.ts`의 `SQUAD_SLOTS`)이고, **빈 칸은 배열에 없다.**
   * 같은 칸이 둘 들지 않는 것은 되접기(`readSquads`)와 `addSquad`가 지킨다. 수비대가 곧 수비군이다(`garrisonOf`).
   * **한 장수는 공격대 · 수비대 · 농지 파수꾼 중 한 곳에만 선다**(`officerDuty`) — 저장하는 쪽이 다른 자리에서 빼 온다.
   */
  squads: Squad[];
  /**
   * 상점 가챠 — "계정별 유한 랜덤 어레이"의 상태 (트랙 9, `gacha.ts` 참조).
   *
   * 배열 자체는 저장하지 않는다 — `seed`로 매번 같은 순서를 다시 셔플해 내고
   * `drawn`개를 건너뛴 나머지가 "남은 배열"이다(전투 리플레이가 로그 대신 시드를
   * 들고 다니는 것과 같은 이유). **첫 가챠 시점에 한 번만 `seed`를 만든다** — 없으면
   * 아직 가챠를 시작하지 않은 계정이다.
   */
  gachaPool?: { seed: number; drawn: number };
  /**
   * **잉여 카드** — 더는 장수를 키울 수 없는 카드를 모은 수 (2026-11-24 기획자, `surplus.ts`). 서버 소유.
   * 들어오는 길은 하나다 — Lv9(최대) 장수에게 들어온 카드(`addCard` · 레벨업 남은 몫 · 되접기). 궁궐이 가득 차면
   * 새 장수는 아예 안 들어온다(모집은 막히고 · 전투 보상은 보유 장수로 다시 뽑고 · 우편은 못 받는다).
   * 쓰는 길은 잉여 카드 모집(`exchangeSurplus`) 하나다. 없으면 0이다.
   */
  surplusCards?: number;
  /**
   * **대장간 — 병기 연구** (2026-11-28, `forge.ts`). 없으면 한 번도 연구하지 않았다. 연구한 병기는 장터
   * 진열대에 오르고, 산 것은 장터 아이템과 같은 `marketOwned`에 낱개로 든다(1회용). 옛 자루 · 제작일 · 제조
   * 주문(`forgeOwned` · `forgeMadeAt` · `forgeOrder`)은 이 개편으로 없어졌다 — 남은 자루는 되접기가 보관함으로 옮긴다.
   *
   * **서버 소유다**(`SERVER_OWNED_FIELDS`) — 진열대가 곧 「무엇을 살 수 있나」다.
   */
  forge?: ForgeState;
  /**
   * 농지의 **파수꾼** (GDD §5.11, 2026-09-21). 기물 하나에 장수 하나 — 부대의 `picks`와
   * 같은 모양이고, 부대처럼 레벨을 들지 않는다.
   *
   * **클라이언트 소유다** — 농지 화면이 고친다. 믿지는 않는다: 서버는 전투를 시작할 때
   * `guardsOf()`로 다시 거르고 그 결과를 `raid.battle.guards`에 굳힌다. 읽는 자리는
   * `guardsOf()` 하나다(없으면 빈 배열 · 부대에 든 장수 · 칸을 넘친 것을 거른다).
   */
  /**
   * **시장 아이템 보유 수량** — `{아이템 id: 개수}` (2026-09-23, GDD §6.5).
   *
   * 대장간처럼 자루마다 키를 두지 않는다 — 같은 것이 여러 개라 **수량**으로 센다.
   * 0이 되면 키째로 없앤다(0을 남기면 「가졌는데 없다」가 목록에 뜬다).
   *
   * **서버 소유다**(`SERVER_OWNED_FIELDS`) — 금화로 사는 것이라
   * `POST /market/item`만 늘린다.
   */
  marketOwned?: Partial<Record<string, number>>;
  /**
   * **낱개마다의 구매 시각** — `{아이템: [시각…]}`, 오래된 것부터 (2026-09-24).
   *
   * 보관함이 대장간 지급 관리처럼 **한 개에 한 줄**을 그리며 「구매일」 칸을 채운다.
   * `marketOwned`(수량)가 정본이고 이 표는 그 곁의 표시값이다 — 옛 계정이나 날짜 없이
   * 들어온 것은 모자랄 수 있고, 그 줄은 「—」로 그린다(0을
   * 채우면 1970년이 뜬다). 들려 보내 소모되는 것은 **가장 오래된 것**부터 빠진다.
   *
   * **서버 소유다** — 사는 경로가 서버다.
   */
  marketBoughtAt?: Partial<Record<string, number[]>>;
  /**
   * **이번 판에 들려 보낼 것** — `{장수: 아이템 id}`.
   *
   * 장수 하나에 값 하나라 **「한 판에 1인 1개」가 구조로 선다.** 병기와 **같은
   * 칸**이라 여기 든 장수는 지급받은 병기가 있어도 아이템을 든다 — 가르는
   * 자리는 `heldFor()` 하나다. **지급은 안 지운다**: 아이템이 소모되면 병기가
   * 그대로 돌아와야 한다.
   *
   * **클라이언트 소유다** — 총량을 안 바꾼다(대장간 지급·농지 파수꾼과 같은 결).
   */
  marketCarry?: Partial<Record<OfficerId, string>>;
  /**
   * **보관함에서 어느 낱개를 줬나** — 장수 → 그 낱개의 구매 시각(`marketBoughtAt`의 한 값) (2026-11-28 기획자).
   * 같은 아이템을 여럿 샀을 때 화면이 누른 카드에 장수 배지를 붙이려는 **표시용 꼬리표**다 — 판 · 정산 · 보유 수는 안 본다.
   * 없거나 맞는 낱개가 없으면 `marketUnits()`가 예전처럼 오래된 낱개부터 붙인다. 클라이언트 소유(`marketCarry`와 같은 결)
   */
  marketCarryAt?: Partial<Record<OfficerId, number>>;
  /**
   * **판이 도는 동안 빠져 있는 것** — `{장수, 아이템}`의 목록 (2026-09-23).
   *
   * 소모는 판이 **열리는 순간** 일어나는데(참가비와 같은 자리) 환불은 끝난 뒤라,
   * 그 사이에 「무엇이 나갔나」를 들고 있을 자리가 필요하다. `marketCarry`는
   * 소모할 때 비워지고, **클라이언트에게 물으면 아이템을 찍어 낼 수 있다**
   * (환불은 보유를 늘린다).
   *
   * **서버 소유다.** 판이 끝나면 `settleCarried()`가 **그 판의 줄에서** 돌려줄 것만 돌려주고
   * 그 줄들을 지운다 — 안 지우면 다음 판에 앞 판의 것이 섞인다. 다 지워지면 키째로 없앤다.
   *
   * ★ **줄마다 어느 판의 것인지 적는다** (2026-10-21). AI 대전 · 도적떼 · 온라인은 **겹칠 수 있다**
   * (도는 판 도중에 도적떼가 나타나 싸우고, 대기열은 AI 대전을 안 본다). 계정에 한 통이던 때는 한 판의
   * 정산이 다른 판의 청낭서 보호를 지우고, 성립하지 않은 온라인 판의 환불이 도적떼에 든 것까지 돌려줬다(복제).
   */
  marketInPlay?: InPlayItem[];
  /**
   * **우편함** — 읽은 · 받은 우편 번호와 그 기한 (2026-10-21, `mail.ts`). 줄이 있으면 읽었고, `claimed`면 보상을 받았다.
   *
   * **서버 소유다** — 「한 번만 받는다」의 고리가 이것이다. 클라이언트가 지워 올리면 같은 보상을 다시 받는다.
   * 기한이 지난 줄은 쓸 때마다 걷혀 30일보다 오래 쌓이지 않는다. 없으면 아무것도 안 읽었다.
   */
  mailbox?: MailboxEntry[];
  farmGuards?: RosterPick[];
  /** 중원의 전공과 아이템 (2026-12-27, `camp.ts`) — **서버 소유.** `day` · `earned`는 하루 상한을 센다, `items`는 품목마다 산 시각(개수 = 길이), `ruins`는 옛 전장마다의 최고점(`ruinsRun.ts`), `waves`는 배수진의 이달 · 역대 최고 기록(`wavesRun.ts`) */
  jungwon?: { merit: number; day?: string; earned?: number; items?: Partial<Record<string, number[]>>; ruins?: Partial<Record<string, RuinsBest>>; waves?: { month: string; now: WavesBest; best: WavesBest }; /** 비무대에서 싸우는 중인 판(`arena.ts`) — 끝나면 지운다 */ arena?: ArenaOpen[] };
  /** 중원의 부대 (2026-12-27, `camp.ts`) — 1인 출전 · 단체 출전 · 누가 무엇을 드는가. 병영의 부대와 따로다. 클라이언트 소유 */
  jungwonParty?: { solo?: OfficerId; team?: RosterPick[]; carry?: Partial<Record<OfficerId, string>> };
  /**
   * **컬렉션** — 채운 칸과 완성 시각 (2026-10-13, `collection.ts`). 없으면 하나도 안 채웠다.
   *
   * **서버 소유다**(`SERVER_OWNED_FIELDS`) — 채우는 길은 `POST /collection/register` 하나이고,
   * 채울 때 쓰는 카드 · 병기 · 아이템도 전부 서버 소유다. 필드가 더해질 뿐이라 저장 형식 버전은 그대로다.
   */
  collection?: CollectionProgress;
  /**
   * **이룬 일** — 지금은 「원래 장수 260명을 모두 거느림」 하나다 (2026-11-12, `milestone.ts`). 없으면 아직이다.
   *
   * **서버 소유다**(`SERVER_OWNED_FIELDS`) — 서버의 계정 쓰기(`transact`)만 적고, 순번은 `roster_milestones` 표가 매긴다.
   * 한 번 적으면 지우지 않는다. 필드가 더해질 뿐이라 저장 형식 버전은 그대로다.
   */
  milestones?: Milestones;
  /**
   * **AI 상대 다섯** (2026-12-01 부대 통합 4단계 → 2026-12-07 출정하기 지도, `ladder.ts`). 갈래(야전 · 공성전)마다 다섯 칸 한 벌과 격파 표시.
   * 없는 갈래는 아직 안 열었다. **서버 소유다**(`SERVER_OWNED_FIELDS`) — 상대를 약하게 고쳐 올리거나 격파를 지우면 거저 이긴다.
   */
  ladder?: Partial<Record<LadderKind, LadderStage>>;
  /**
   * **오늘의 도적떼** (GDD §5.11). 없으면 한 번도 출몰한 적이 없다.
   *
   * **서버 소유다**(`SERVER_OWNED_FIELDS`) — 출몰도 정산도 서버 시계로만 일어난다
   * (`syncRaid()`). 하루가 지나도 지우지 않고 다음 출몰이 덮는다 — 농지 화면이
   * 「오늘의 결과」를 이것으로 보여 준다.
   */
  raid?: RaidState;
  /**
   * **도적떼를 막아 낸 횟수** (2026-12-10 기획자 — 보초병 배치 화면의 머리 줄). 직접 전투 · AI 자동전투의 승리만 센다
   * (항복 · 패배 · 무승부는 안 센다). 없으면 0 — 이 칸이 생기기 전의 승리는 기록이 없어 세지 않는다.
   * **서버 소유다**(`SERVER_OWNED_FIELDS`) — 올리는 자리는 `settleRaid` · `autoRaid` 둘뿐이다.
   */
  raidWins?: number;
  /**
   * **가진 철조망 수** (2026-12-14 기획자) — 장터 [도시 물자]에서 사고(`POST /market/wire`), 도적단 퇴치 [지금 전투]에서 하나 쓴다.
   * 없으면 0. **서버 소유다**(`SERVER_OWNED_FIELDS`) — 금화로 산다.
   */
  raidWire?: number;
  /**
   * **무료 연구 초기화** (2026-12-18 기획자 — 도시 Lv7 · Lv9 둘러보기 선물) — 있으면 태학 · 대장간의 [연구 초기화]가 금화 대신 이것을 하나 쓴다.
   * **서버 소유다**(`SERVER_OWNED_FIELDS`) — 우편 · 관리자 지급으로만 는다.
   */
  freeResets?: { academy?: number; forge?: number };
  /**
   * **하루 첫 승리의 전투 아이템을 보낸 날** (2026-12-18 기획자, `dailyWin.ts`) — `gameDay`(UTC)의 날짜. 같은 날에는 다시 안 보낸다.
   * **서버 소유다** — 정산이 적는다.
   */
  dailyWinDay?: string;
  /**
   * **가입 시각** (2026-12-20, 수익 모델 결정 10 — `stipend.ts`) — 개간기(한 달)의 기준. 서버의 첫 정산이 찍는다(meta는 시계를 안 읽는다).
   * **서버 소유다** — 앞당겨 고치면 개간기가 늘어난다.
   */
  joinedAt?: number;
  /** **매월 채움을 한 달** — UTC `YYYY-MM`(`gameMonth`). 정산이 적는다. **서버 소유다** */
  refillMonth?: string;
  /**
   * **녹봉** (2026-12-20, 결정 9 · 13 · 24) — `until`까지 농지가 제 속도이고, 그날 첫 정산에 금화 3(`goldDay`가 받은 날).
   * `passes`는 산 30일권 수(관리자 화면). 없으면 한 번도 안 샀다. **서버 소유다** — 결제 확정만 늘린다.
   */
  stipend?: StipendState;
  /** **산 스타트업 패키지** (2026-12-27, `packs.ts`) — 묶음 id → 산 시각. 묶음마다 계정당 한 번. **서버 소유다** — 결제 확정만 적는다 */
  packs?: Partial<Record<PackId, number>>;
  /**
   * **시즌 패스 「출정록」** (2026-12-26, 수익 모델 ⑥ — `pass.ts` · `passScore.ts`) — 이번 시즌의 점수 · 받은 칸 · 산 시각. 시즌이 바뀌면
   * 새로 시작한다. 없으면 이번 시즌에 아무것도 안 했다. **서버 소유다** — 정산 · 칸 받기 · 구매만 바꾼다.
   */
  pass?: PassState;
  /** **시대 카드 지정권** (2026-12-26) — 출정록이 준 것. 시즌이 지나도 남는다. **서버 소유다** — `POST /pass/pick`이 쓴다 */
  passTickets?: PassTicket[];
  /**
   * **의상** (2026-12-26, 결정 18) — `owned`는 장수마다 연 갈래. 시즌 중에 카드가 들어오는 자리(`gainCard`)가 연다. **서버 소유다**.
   * 입는 것은 옷장(⑦)이 정한다.
   */
  skins?: { owned: Partial<Record<OfficerId, SkinId[]>> };
  /**
   * **지난 증축으로 커진 건물** (2026-12-18 기획자, `cityGrown.ts`) — 증축이 고른 건물을 적어 둔다. 진급(Lv3 · 5 · 7 · 9 · 11)이면 둘러보기가,
   * 아니면 도시 관리의 한 마디(`city.grew`)가 읽는다(시나리오 11 — 그 전에는 진급 증축만 적었다).
   * 다음 증축이면 `level`이 도시 레벨과 어긋나 저절로 닫힌다. **서버 소유다** — 증축이 적는다.
   */
  grownTour?: { level: number; ids: BuildingId[] };
  /**
   * **진행 중인 AI 대전** (2026-10-15) — 끊겨도 같은 자리에서 이어 두고, 같은 판을 두 번 정산하지 못하게 한다.
   * 없으면 서버에 적힌 AI 대전이 없다. **서버 소유다**(`SERVER_OWNED_FIELDS`) — `aiBattle.ts` 머리말.
   */
  aiBattle?: AiBattleState;
  /**
   * **태학 — 책략 개량 연구** (GDD §5.12, 2026-09-22). 없으면 한 번도 연구하지 않았다.
   *
   * **서버 소유다**(`SERVER_OWNED_FIELDS`) — 연구 결과는 전투의 책략을 바꾼다.
   * 읽는 자리는 `academy.ts`의 함수들이다(`academyOf()`가 빈 값을 채운다).
   */
  academy?: AcademyState;
  /**
   * **튜토리얼 진행** (G3, 2026-10-22, `tutorial.ts`). 없으면 하나도 안 끝냈다.
   *
   * **서버 소유다**(`SERVER_OWNED_FIELDS`) — 기본 셋을 끝내야 [출정하기]가 열리므로 `PUT`으로 올릴 수 있으면
   * 잠금이 무의미하다. 채우는 길은 `POST /tutorial/complete` 하나다. 필드가 더해질 뿐이라 저장 형식 버전은 그대로다.
   */
  tutorial?: TutorialProgress;
  /**
   * **안내 내관이 이미 한 설명** (2026-10-22, `guide.ts`). 없으면 하나도 안 봤다.
   *
   * **클라이언트 소유다** — 보상이 없고 건너뛰어 얻는 것도 없다. 필드가 더해질 뿐이라 저장 형식 버전은 그대로다.
   */
  guide?: GuideProgress;
}

/** 튜토리얼 진행 — 끝낸 판의 id(`basic-1` · `s-{장수}`), 끝낸 순서대로 */
export interface TutorialProgress {
  done: string[];
}

/** 태학 레벨 하나에서 끝낸 연구 */
export interface AcademyDone {
  /** 이 주제를 연 태학 레벨(1~5) — 레벨마다 하나뿐이라 사실상 키다 */
  level: number;
  /** 개량형 id (`{원본}-plus`) */
  tactic: TacticId;
  /**
   * **끝난 시각 = 시작 + 연구 시간.** 정산한 시각(「지금」)이 아니다 — 그래야 서버가
   * 판이 끝난 뒤 재생할 때 「그 판이 시작될 때 이미 끝나 있었나」를 정확히 가른다
   * (`researchedUpgrades()`). 정산 시각을 찍으면 늦게 접속한 만큼 끝난 시각이 밀린다.
   */
  doneAt: number;
}

export interface AcademyState {
  done: AcademyDone[];
  /** 진행 중인 연구 — **동시에 하나.** 끝나는 시각이 아니라 시작 시각을 저장한다 */
  research?: { level: number; tactic: TacticId; startedAt: number };
  /**
   * **아직 축하 팝업을 안 본** 끝난 연구들. 서버가 거둘 때 넣고 `POST /academy/ack`가
   * 비운다 — 오프라인 중에 끝나도, 다른 기기로 들어와도 한 번은 뜬다.
   */
  notice?: TacticId[];
  /**
   * **되돌리기 전에 끝냈던 레벨 수** — 이 레벨까지는 다시 고를 때 기다림 없이 끝난다
   * (`isInstantResearch`, 2026-09-22 둘째 지정). 되돌리기(`applyResetAcademy`)만 적는다.
   */
  instantUntil?: number;
}

/** 대장간 레벨 하나에서 끝낸 연구 — 그 레벨의 몫(Lv*L*이면 *L*개)을 한 번에 고른다 */
export interface ForgeDone {
  /** 이 몫을 연 대장간 레벨(1~5) — 레벨마다 하나뿐이라 사실상 키다 */
  level: number;
  /** 연구한 병기 id들 — 진열 순서대로 */
  items: string[];
  /** **끝난 시각 = 시작 + 연구 시간** (태학 `AcademyDone.doneAt`과 같은 결) */
  doneAt: number;
}

export interface ForgeState {
  done: ForgeDone[];
  /** 진행 중인 연구 — **동시에 하나.** 시작 시각을 저장한다 */
  research?: { level: number; items: string[]; startedAt: number };
  /**
   * **아직 축하 화면을 안 본** 병기들 — 서버가 거둘 때 넣고 `POST /forge/ack`가 비운다.
   * 여기 든 병기는 장터에 아직 진열되지 않는다(기획자 — 축하를 본 뒤부터 진열).
   */
  notice?: string[];
  /** 연구 초기화 뒤 **기다림 없이** 끝나는 마지막 레벨 — 전에 끝냈던 레벨 수(2026-12-14, 태학의 `instantUntil`과 같은 결) */
  instantUntil?: number;
}

/** 도적떼의 걸음. 앞의 둘이 「살아 있는」 상태다 (`raidActive()`) */
/** `withdrawn` — 점검으로 끊겨 「도적떼가 물러갔다」(약탈 없음 · 아이템 · 철조망 환불, 2026-12-18 `maintenance.ts`) */
export type RaidStatus = 'pending' | 'fighting' | 'won' | 'lost' | 'drawn' | 'surrendered' | 'withdrawn';

export type GuideGiftKind = 'firstWin' | 'levelUp' | 'firstRaid' | 'firstForge' | 'cityTour' | 'cityTour5' | 'cityTour7' | 'cityTour9' | 'cityTour11';
/** 보낸 선물 하나 — `mail`은 우편 번호. `officer` · `level`은 카드를 받는 장수와 보낼 때의 레벨(강화가 끝났는지 본다) */
export interface GuideGift { at: number; mail: number; claimed?: true; officer?: OfficerId; level?: number }

/** 출정록 한 시즌 (`passScore.ts` · `pass.ts`) */
export interface PassState {
  /** 시즌 이름 — `2027-samguk` (`season.ts`) */
  season: string;
  points: number;
  /** 아래 셋(`dayPoints` · `firstWin` · `raid`)을 센 날 — UTC `YYYY-MM-DD`. 없던 날이면 빈 글자 */
  day: string;
  /** 오늘 공성전 · 야전으로 얻은 점수 — 하루 상한을 잰다 */
  dayPoints: number;
  firstWin?: boolean;
  /** 오늘의 농지전을 셌다 */
  raid?: boolean;
  /** 이번 시즌에 점수로 센 수성 성공 수(`scorePassHeld`) */
  held?: number;
  /** 받은 칸 번호(1 ~ 20) */
  free: number[];
  paid: number[];
  /** 패스를 산 시각 — 없으면 무료 길만 */
  boughtAt?: number;
  /** 시즌이 닫힌 뒤 못 받은 유료 칸을 우편으로 보냈다 — 한 번만의 고리(`closePass`) */
  closed?: true;
}

/** 시대 카드 지정권 하나 — 그 시즌의 시대 명단에서 그 등급을 고른다 */
export interface PassTicket { season: string; grade: Grade }

/** 녹봉 (`stipend.ts`) */
export interface StipendState {
  /** 끝나는 시각 */
  until: number;
  /** 녹봉 매일 금화를 받은 날 — UTC `YYYY-MM-DD` */
  goldDay?: string;
  /** 산 30일권 수 */
  passes: number;
}

export interface RaidState {
  /** UTC 날짜 `YYYY-MM-DD` — 하루 한 번의 열쇠 (`gameDay()`, 2026-12-20 — 그전 KST) */
  day: string;
  /** 출몰 시 농지 레벨 = 도적 수. **출몰 순간에 굳는다** — 그 뒤 농지를 올려도 그대로다 */
  bandits: number;
  /** 서버가 출몰시킨 시각 = 10분의 시작 */
  spawnedAt: number;
  /** 약탈의 기준 군량 — 출몰 순간의 값. 그 뒤 참가비로 써 버려 약탈을 피하는 길을 막는다 */
  grainAtSpawn: number;
  /**
   * **출몰 순간의 시간당 군량** (2026-12-20, 공성전 격차 완화 결정 20 E) — 약탈 상한 = 이 값 × 8시간(`RAID_LOOT_HOURS`).
   * 없으면(이 칸이 생기기 전의 도적떼) 상한이 없다 — 옛 식 그대로.
   */
  rateAtSpawn?: number;
  status: RaidStatus;
  /**
   * **농지를 처음 지은 날의 도적떼** (2026-12-17 기획자) — 안내를 따라 치르는 첫 싸움이라 기다리는 동안 마감이 없고 출정도 안 막는다.
   * 증축이 농지를 세우는 순간 서버가 만든다(`spawnFirstRaid`)
   */
  first?: true;
  /**
   * [지금 전투]를 누른 순간 서버가 굳힌 것 — 재생 검증이 이것으로 판을 다시 만든다.
   * `intents`는 싸우는 동안 사람이 낸 의도를 **서버가 덧붙여 둔 것**(`POST /raid/intents`) —
   * 브라우저가 꺼져도 이것으로 끊긴 자리를 되살린다(`replayPrefix`). 덧붙이기만 받고 앞부분은 못 바꾼다 (2026-10-15)
   */
  battle?: {
    seed: number; startedAt: number; guards: RosterPick[]; intents?: Intent[];
    /** 철조망을 쳤다 (2026-12-14) — [지금 전투]에서 재고 하나를 쓰고 굳는다. 재생이 같은 판을 열려면 있어야 한다 */
    wire?: true;
  };
  /** 끝났으면 — 빼앗긴 군량과 받은 보상 (화면이 결과를 보여 주는 데만 쓴다) */
  loot?: number;
  rewards?: BattleRewards;
  settledAt?: number;
  /** 물러간(`withdrawn`) 까닭 — 점검 · 5분 넘게 꺼진 서버(2026-12-18). 화면이 「점검으로」 · 「서버 문제로」를 가른다 */
  cutBy?: 'maintenance' | 'crash';
  /** [자동 전투]로 끝났다 — 판 없이 전투력으로 낸 결말(`autoRaid`, 2026-11-27). 승리여도 보상이 없다 */
  auto?: true;
}

/**
 * 편성 한 자리 — 기물 하나에 장수 하나 (GDD §3.9 「기물 편성」)
 *
 * **부대는 장수를 「가리킬」 뿐이다 — 레벨을 들지 않는다** (2026-09-16 기획자 확정).
 * 한 장수가 여러 부대에 소속될 수 있고, 어느 부대에서든 **지금 보유 레벨 그대로** 선다.
 * 궁궐에서 레벨업·재설계를 하면 그 장수가 속한 부대 전부에 곧바로 반영된다.
 *
 * 예전(2026-08-18 ~ 09-16)에는 `level?`이 있어 부대마다 레벨을 낮출 수 있었다
 * (전투력을 내려 약한 상대와 붙기 위한 「하향 눈금」). **레벨업을 해도 부대에는
 * 옛 눈금이 남아** 「레벨업이 반영 안 된다」로 읽히고 부대마다 손으로 올려야 해서
 * 걷어 냈다. 옛 계정에 남은 `level`은 `migrateProfile()`이 조용히 버린다.
 */
export interface RosterPick {
  piece: PieceType;
  officer: OfficerId;
}

// ── 부대 편성 (E · pptx 42·43쪽, 2026-08-18) ────────────────────

/**
 * 배치 프리셋의 한 칸. **평평하고 참조가 없다** — C1의 `MatchRow`와 같은 규약이다.
 *
 * **기물을 키로 든다.** 엔진의 `UnitId`가 이미 `${side}-${piece}`라 그대로 옮겨지고,
 * 무엇보다 **위치 배열로 두면 구성을 고쳤을 때 조용히 어긋난다** — 세 번째 자리의
 * 좌표가 어느 기물의 것인지 되짚을 방법이 없다.
 */
export interface SquadCell {
  piece: PieceType;
  x: number;
  y: number;
}

/**
 * 저장된 부대 하나 (pptx 42·43쪽).
 *
 * ```
 * 참여인원   편성 명      전투력   구성
 *  3 vs 3    초전박살      843     조조, 관흥, 능통
 * ```
 *
 * **`deploy`는 남군(P1)·북군(P2) 각각 따로다** (§5-14). 배치 구역이 진영마다
 * 다른 5행이라 한쪽 좌표를 다른 쪽에 쓸 수 없다. 불러올 때 검증하고 **어긋나면
 * 조용히 기본 배치로 물러난다** — 엔진이 어차피 5×5 중앙에 세운다.
 */
export interface Squad {
  /** **칸 id** — `squadSlot(role)`(`atk` · `def`). 계정 안에서 칸마다 하나뿐이다 (2026-11-30 부대 통합) */
  id: string;
  /**
   * 공격대 · 수비대. 공격대는 출정 · 매칭 · 선전포고를 걸 때, 수비대는 성을 지킬 때(공성전 · 선전포고를 받을 때) 선다.
   * **이름은 없다** — 남에게는 도시 이름이 곧 부대명이다(`garrisonSnapshot`의 `squadName`).
   */
  role: SquadRole;
  /** 구성 — 기물과 장수의 짝뿐이다(3 ~ 5명, 덜 찬 부대는 그보다 적다). 레벨은 언제나 장수 쪽(`roster`)에서 읽는다 */
  picks: RosterPick[];
  deploy: { P1: SquadCell[] | null; P2: SquadCell[] | null };
  /**
   * 부대 전적 — 키는 계정 전적과 같은 **`{상대}`**(`accountKey()` — 모드 축은 2026-11-30 부대 통합에서 걷었다).
   *
   * **이력(`matches[]`)에서 파생시키지 않는다** — 이력은 `MATCH_LOG_CAP`(200줄)에서
   * 꼬리를 덜어 내므로, 오래 쓴 부대일수록 거기서 다시 세면 통산이 조용히 준다.
   * 계정 전적과 같은 이유로 여기 따로 쌓는다.
   */
  record: Record<string, RecordTally>;
  /**
   * 만든 시각(epoch ms). 병영 현황판의 「최근 부대 셋」이 쓴다 (2026-09-17, pptx 65쪽).
   *
   * **화면이 넣는다** — meta는 시계를 읽지 않는다(`MatchRow.at`과 같은 규약).
   * 필드가 더해지기만 해서 저장 형식 버전은 안 올린다 — 옛 부대에는 없고, 그때
   * `recentSquads()`는 부대 번호(`id`)로 물러난다.
   */
  createdAt?: number;
  /**
   * **수비군 방침** (2026-10-30, GDD §8.8 단계 6) — 이 부대가 수비군일 때 AI가 따른다. 칸마다 없으면 기본이다
   * (`garrisonPolicy.ts`). 필드가 더해지기만 해서 저장 형식 버전은 안 올린다.
   */
  policy?: SquadPolicy;
}

/** 부대 칸의 역할 (2026-11-14 부대 개편 · 2026-11-30 부대 통합) — 공격대 하나 · 수비대 하나 */
export type SquadRole = 'attack' | 'defense';

/** 부대에 저장된 수비군 방침 — 없는 칸은 기본(그때그때 낸다). 다듬는 자리는 `normalizePolicy()` 하나다 */
export interface SquadPolicy {
  /** 기물마다 행동. 없는 기물은 기본(편성 순서) */
  stances?: Partial<Record<PieceType, DefenseStance>>;
  /** 기물마다 행동의 길(L · C · R, 2026-12-03) — 행동 칸과 함께 저장 · 초기화된다. 없는 기물은 C */
  routes?: Partial<Record<PieceType, PolicyRoute>>;
  /** 책략 방침 — 차례가 순위, 최대 20줄 */
  tactics?: TacticRule[];
  /** 고유기술 방침 — 차례가 순위. 지운 장수의 기술은 안 쓴다 */
  skills?: SkillRule[];
  /** 책략 칸을 저장할 때 쓸 수 있던 원본 책략 — 그 뒤 새로 배운 것만 알린다(`newPolicyTactics`) */
  seenTactics?: TacticId[];
}

/**
 * 규칙의 판정. 실패면 **사람 말(`reason`, 한국어)**을 싣는다.
 *
 * `code`·`params`는 **화면이 번역할 수 있게** 붙이는 선택 항목이다(2026-09-18 — 도시 증축 이유가
 * 열 언어에서 한국어로 떴다). 화면은 `code`가 있으면 `reason.{code}` 문구로, 없으면 `reason`
 * 그대로 보인다 — 서버가 400으로 돌려주는 것은 여전히 `reason`이다(로그·API 소비자용).
 * 코드를 붙인 규칙은 목록(예: `CITY_UPGRADE_REASONS`)을 내보내 **번역이 빠지면 테스트가 깨지게** 한다.
 */
/** 컬렉션 진행 — `PlayerProfile.collection` (`collection.ts` 머리말) */
export interface CollectionProgress {
  /** 컬렉션 id → 채운 칸 번호(0부터, 오름차순) */
  slots: Record<string, number[]>;
  /** 컬렉션 id → 완성 시각(ms). 점수 · 효과의 근거 — 판에 싣는 것은 판 시작 전에 완성된 것뿐이다 */
  completedAt: Record<string, number>;
}

/** 우편함의 한 줄 — `PlayerProfile.mailbox` (`mail.ts` 머리말). 줄이 있으면 읽었다 */
export interface MailboxEntry {
  /** 우편 번호(DB `mail.id`) */
  id: number;
  /** 그 우편의 기한(ms) — 지나면 줄을 걷는다(`pruneMailbox`) */
  exp: number;
  claimed: boolean;
}

export type MetaResult =
  | { ok: true }
  | { ok: false; reason: string; code?: string; params?: ReasonParams };

/**
 * 거절 문구에 끼우는 값 (2026-11-20 — 이름 · 등급이 들어가게 글자도 받는다).
 * **이름은 글자로 싣지 않고 id로 싣는다** — 화면이 그 언어 이름으로 바꾼다(`client/src/i18n/reason.ts`):
 * `officer`(장수 id) · `equipment`(병기 id) · `marketItem`(장터 아이템 id) → 문구의 `{name}`.
 */
export type ReasonParams = Record<string, number | string>;

/**
 * 전투가 끝난 뒤 계정에 반영할 것.
 *
 * **`won: boolean`이 `result`로 갈렸다** (2026-08-18, v3). 엔진은 예전부터 진짜
 * 무승부를 냈고(`winner: null`, 실측 0.02%) 메타 층만 그걸 뭉개고 있었다.
 *
 * **AI와 온라인이 갈리지 않는다** (2026-08-18 기획자 확정) — 병영의 문이 하나로
 * 합쳐지면서(F·45쪽) 플레이어는 상대가 사람인지 AI인지 **고르지 못한다.** 보상이
 * 갈리면 「접속 시간대 운」이 곧 보상이 된다. `opponent`는 이력의 라벨과 전적
 * 필터로만 쓰인다.
 */
export interface BattleOutcome {
  result: BattleResult;
  /** `ai`면 전적 · 이력 · 승점에 안 센다 — 보상 · 부상만 */
  opponent: BattleOpponent;
  /** 출정록 점수의 갈래 — AI 상대(`ai`)도 야전 판인지 공성전 판인지. 없으면 `opponent`가 정한다 */
  board?: 'field' | 'siege';
  picks: readonly RosterPick[];
  /** 장수별 적 처치 수 (GDD §7 랭킹 지표) */
  kills?: Readonly<Record<string, number>>;
  /**
   * **이 판에서 다친 내 장수와 그 원인** (2026-12-14 기획자) — 판의 끝(`countInjuries`)이 낸다. 승패와 무관하고,
   * 남은 HP보다 큰 피해로 퇴각했으면 Overkill, 대결에 졌으면 일기토 · 설전이다. 딱 0으로 퇴각했으면 안 든다.
   * 시각은 `at`을 그대로 쓴다 — meta에 시계를 들이지 않는다.
   */
  injuries?: readonly InjuryHit[];
  /**
   * **HP 0으로 퇴각한 내 장수들** — 결과 화면 전과 장의 「퇴각」(흑백)만 읽는다. **부상과는 무관하다**(2026-12-14 —
   * 딱 0으로 퇴각하면 안 다친다. 부상은 `injuries`가 정한다). 정산은 이 칸을 안 읽는다.
   */
  fallen?: readonly OfficerId[];
  /** 양쪽 부대 전투력 (D·GDD §7.1). 예상 승률은 여기서 `winChance()`로 나온다 */
  power: { mine: number; theirs: number };
  /** 기록 시각(epoch ms). **부르는 쪽이 넣는다** — meta에 시계를 들이지 않는다 */
  at: number;
  /** 온라인 상대 계정 id. AI면 생략한다 */
  opponentId?: string | null;
  /** 내 부대의 칸 id(`atk` · `def`) — 부대 전적을 이 칸에 센다. 부대 없이 나간 판은 없다 */
  mySquad?: string | null;
  /** 상대 부대 — 상대의 도시 이름(아이디가 곧 부대명) */
  theirSquad?: string | null;
}

export interface BattleRewards {
  grain: number;
  /** 재료 — 센 상대에게 이겼을 때만 1 (GDD §6.4, 2026-10-27) */
  materials: number;
  /**
   * 받은 장수 카드 — 전투에서는 **언제나 한 장**이다(2026-12-15 기획자, `WIN_CARDS`). 배열인 것은 옛 판의 기록이 두 장이라서다.
   */
  cards: { officer: OfficerId; grade: Grade }[];
}

/** AI 상대의 갈래 — 야전 판 · 수성전 판(성채, 상대는 기본 방침) */
export type LadderKind = 'field' | 'siege';

/** AI 상대 한 칸 — 벌이 열리는 순간에 만들어 고정 (`ladder.ts`) */
export interface LadderFoe {
  /** 지명 id(`LADDER_TOWNS`) — 화면은 `sortie.town.{id}` */
  town: string;
  entries: RosterEntry[];
  power: number;
  /** 공성전 갈래의 수비 방침(기본 방침 — `entriesDefaultPolicy`). 야전 갈래는 없다 */
  policy?: DefensePolicy;
  /** 이겼다 — 지도에 「격파」로 남고 다시 못 친다 */
  beaten?: true;
}

/** 한 갈래의 벌 — 다섯 칸, `foes[i]`의 단계는 `stage + i`. 다섯을 다 깨면 다음 벌 */
export interface LadderStage {
  stage: number;
  foes: LadderFoe[];
}

/** AI 대전의 걸음 — 상대를 찾았다(군량 안 냄) → 싸우는 중 → (60분 방치) 패배로 정산됨 */
/** `voided` — 점검으로 끊겨 무효가 된 판(참가비 환불, 2026-12-18 `maintenance.ts`) */
export type AiBattleStatus = 'matched' | 'fighting' | 'abandoned' | 'voided';

/** 옛 전장 하나의 내 최고점 — `PlayerProfile.jungwon.ruins` */
export interface RuinsBest { score: number; officer: OfficerId; level: number; alive: number; days: number; at: number }
/** 배수진의 기록 하나 — `time`은 마지막으로 넘긴 때까지의 시간(엔진의 눈금, 100 = 하루) */
export interface WavesBest { waves: number; time: number; at: number }

/** 비무대에서 싸움이 시작될 때 낸 것 — 성립하지 않은 판이면 그대로 돌려준다. `items`는 산 시각까지 */
export interface ArenaOpen { match: string; at: number; grain: number; items?: { id: string; at: number }[] }

/** 공성전에서 지키는 쪽 — `AiBattleState.defender` */
export interface SiegeDefender {
  uid: string;
  cityName: string;
  cityLevel: number;
  squadName: string;
  deploy: { unit: UnitId; pos: Vec2 }[] | null;
  /**
   * 수비군 방침 — 상대를 고른 순간의 스냅샷 그대로(GDD §8.8 단계 6). **있으면 수성전 판**(성채 · 60일 수비 승)이다 —
   * 단계 6 전에 시작된 판에는 없고, 그 판은 그때 규칙(야전 판 · 기본 AI)으로 끝까지 재생된다.
   */
  policy?: DefensePolicy;
}

/**
 * 서버가 굳혀 둔 AI 대전 한 판 (`aiBattle.ts`). **명단 · 배치를 시작 순간의 값으로 들고 있다** —
 * 판 도중에 궁궐에서 레벨업하거나 부대 배치를 고쳐도 재생이 어긋나지 않는다.
 */
export interface AiBattleState {
  status: AiBattleStatus;
  /** 서버가 뽑은 시드(`randomInt`) — 클라이언트가 고르면 여러 시드로 싸워 보고 이긴 판만 낼 수 있다 */
  seed: number;
  picks: RosterPick[];
  squadId: string | null;
  /** 상대 — 상대를 찾은 순간에 서버가 만든 그대로(공성전이면 그 순간의 수비군 스냅샷) */
  foe: { entries: RosterEntry[]; power: number };
  /**
   * **공성전**이면 지키는 도시 (2026-10-27, GDD §8.8 단계 2) — 없으면 지금까지의 AI 대전이다. 상대를 고른 순간의
   * `defenses` 줄을 굳힌 것이라, 그 뒤 방어자가 레벨업해도 이 판은 그대로다. `deploy`는 수비군의 북군 프리셋(없으면 기본 배치).
   */
  defender?: SiegeDefender;
  /**
   * **AI 상대**의 판이면 그 갈래 · 그 칸의 단계 (2026-12-01 → 2026-12-07, `ladder.ts`). 이기면 정산이 그 칸을 격파로 적는다 — 판을 고른 칸이
   * 그새 벌에서 사라졌거나 이미 깼으면 그대로. 공성전 갈래면 `policy`가 실려 수성전 판(성채)이다.
   */
  ladder?: { kind: LadderKind; stage: number; policy?: DefensePolicy };
  /**
   * 상대 AI의 성향 (2026-12-18 기획자, `@samchess/rules`의 `gameAi.ts`) — 상대를 고른 순간 판의 시드로 정한다(`gameAiStyleFor`, 방어형 · 공격형 반반).
   * AI 대전 · AI 단계전만. 공성전의 수비군은 그 방침(`defender.policy` — 안 건드렸으면 `auto`)이 정한다. 없는 옛 판은 기본 AI 그대로
   */
  aiStyle?: GameAiStyle;
  /**
   * **옛 전장**의 판이면 그 전장 (2026-12-28, `ruinsRun.ts`) — `entries`는 내 장수 하나이고 판은 `ruinsConfig()`가 세운다.
   * `item`은 들고 나간 중원 아이템(산 시각까지) — 점검으로 무효가 되면 그대로 돌려준다
   */
  ruins?: { id: string; item?: { id: string; at: number } };
  /**
   * **배수진**의 판이면 순위의 달 (2026-12-28, `wavesRun.ts`) — 적은 달과 Wave 번호에서 나온다. `entries`는 처음 나선 부대, `intents`는 모든 Wave를
   * 한 줄로 이은 것. `items`는 들고 나간 중원 아이템 전부 — 점검으로 무효가 되면 돌려준다
   */
  waves?: { month: string; items?: { id: string; at: number }[] };
  /** 아래는 싸우기 시작한 뒤에만 있다 */
  startedAt?: number;
  /** 내 명단 — 시작 시각의 부상 · 개량 · 컬렉션이 실린 값 */
  entries?: RosterEntry[];
  /** 배치 프리셋 — 시작 순간의 부대 것. 어긋나면 엔진이 건너뛴다 */
  deploy?: { unit: UnitId; pos: Vec2 }[] | null;
  /** 싸우는 동안 덧붙여 둔 사람의 의도 */
  intents?: Intent[];
  /** 방치로 정산된 시각(= 시작 + 60분) · 점검으로 무효가 된 시각(= 점검 시작) */
  settledAt?: number;
  /** 무효(`voided`)가 된 까닭 — 점검 · 5분 넘게 꺼진 서버(2026-12-18). 화면이 「점검으로」 · 「서버 문제로」를 가른다 */
  cutBy?: 'maintenance' | 'crash';
}
