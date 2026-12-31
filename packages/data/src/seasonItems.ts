/**
 * **시즌 아이템 38종** (2026-12-26, 수익 모델 트랙 ⑥ — `Design/시즌패스_기획.html` §6. 그리스 · 페르시아 넷 + 월드컵 해 둘은 2026-12-31 ⑥-6).
 *
 * 그 갈래의 시즌에만 장터에서 팔고(장터 레벨과 무관), 출정록의 칸이 준다. 든 뒤에는 시즌이 지나도 그대로 쓴다.
 * 규칙은 장터 아이템과 같다 — 한 장수가 하나 · 참전하면 소모.
 *
 * **엑셀이 아니라 여기가 정본이다** — 새 규칙 상수는 코드에 둔다(2026-11-24 기획자). `MARKET_ITEMS` · `ITEMS`에는 **넣지 않는다**:
 * 그 목록을 훑는 자리(장터 진열 · 하루 첫 승리 후보 · 레벨마다 셋이라는 회귀)에 시즌 아이템이 섞인다. 낱개를 찾는 `itemById`와
 * 「가질 수 있는 것 전부」인 `ALL_ITEMS`에만 든다(태학 개량 책략이 `TACTICS`에 없는 것과 같은 결).
 *
 * 엔진 새것 넷(여자 장수 대상 `female` · 쓰는 사람 `usableBy` · 조종의 지속 `duration` · 막히는 줄 `lines.blocked`)은 이 표가 처음 쓴다(⑥-2).
 */
import type { ItemData, ItemGroup } from './index.ts';
import { seasonItemI18n } from './seasonItemsI18n.ts';

/** 의상 · 시즌의 갈래 아홉 — 정본은 `Design/시즌패스_그림_인계.md` §8-1(옷장 쪽 차례) */
export const SKIN_IDS = ['samguk', 'britain', 'sengoku', 'hellas', 'valentine', 'summer', 'hangawi', 'winter', 'sports'] as const;
export type SkinId = typeof SKIN_IDS[number];

/**
 * **시즌의 판** — 갈래와 같되, 스포츠 한 갈래를 두 대회 해가 함께 쓰므로 월드컵 해만 `sports2`로 가른다(2026-12-31 기획자).
 * 의상 · 시즌 id · 이름은 갈래(`SkinId`)를, **시즌 아이템 넷과 이벤트 창의 소개**는 판을 본다. 어느 해가 어느 판인가는 시즌 표(meta `season.ts`)만 안다.
 */
export type SeasonEdition = SkinId | 'sports2';
export const SEASON_EDITIONS: readonly SeasonEdition[] = [...SKIN_IDS, 'sports2'];

/** 단 — 값이 1 · 3 · 5 · 8금 */
export type SeasonItemTier = 1 | 2 | 3 | 4;
export const SEASON_ITEM_GOLD: Readonly<Record<SeasonItemTier, number>> = { 1: 1, 2: 3, 3: 5, 4: 8 };

export interface SeasonItemData extends ItemData {
  source: 'season';
  season: SkinId;
  /** 이 아이템을 파는 판 — 스포츠의 3 · 4단은 두 대회 해가 함께 판다 */
  editions: readonly SeasonEdition[];
  tier: SeasonItemTier;
}

type Row = readonly [id: string, name: string, group: ItemGroup, text: string, lore: string, effects: unknown[]];

const near = { kind: 'enemyOne', withinRadius: 1 };
const ally = { kind: 'allyOne', withinRadius: 1 };
const around = { kind: 'alliesInRadius', radius: 1, includeSelf: true };
const foes = { kind: 'enemiesInRadius', radius: 1 };
const self = { kind: 'self' };

/** 월드컵 해가 스포츠의 1 · 2단 자리에 갈아 끼우는 둘 — 3 · 4단은 올림픽 해와 함께 쓴다 */
const WORLD_CUP: readonly [Row, Row] = [
  ['goalkeeper-gloves', '골키퍼 장갑', 'tool', '자신 1일간 받는 데미지 반감', '오늘 하루는 무엇이 날아와도 손끝에 걸린다. 창도 공이라고 생각하면 편하다.',
    [{ t: 'applyStatus', target: self, status: 'itemIncomingHalf', duration: 90 }]],
  ['football', '축구공', 'tool', '상하좌우 4칸 줄 위의 적 1명 공격 · 결정타 100%', '감아 찰 것도 없다. 룩처럼 곧게 날아가 골대 대신 머리를 맞힌다.',
    [{ t: 'strike', target: { kind: 'enemyOne', lines: { dirs: 4, length: 4, blocked: true } }, critical: true }]],
];

/** 갈래마다 1 → 4단 */
const TABLE: Readonly<Record<SkinId, readonly [Row, Row, Row, Row]>> = {
  valentine: [
    ['courtesy-chocolate', '의리 초콜릿', 'potion', '8방향 아군 1명(자신 빼고) HP +6', '의리로 주는 초콜릿. 주는 사람은 못 먹는다.',
      [{ t: 'heal', target: { ...ally, notSelf: true }, flat: 6 }]],
    ['candy-basket', '사탕 바구니', 'potion', '8방향 아군 전원 HP +3', '한 달 뒤의 답례. 하나씩 집어 간다.',
      [{ t: 'heal', target: around, flat: 3 }]],
    ['love-letter', '연애편지', 'book', '이명 · 축융만 쓴다 · 8방향 적 1명을 1일간 조종(이동 + 공격)', '읽는 순간 마음을 빼앗겨 하루 동안 시키는 대로 움직인다.',
      [{ t: 'controlEnemy', target: near, mode: 'moveAndAttack', uses: 1, duration: 90 }]],
    ['rose-bouquet', '장미 꽃다발', 'tool', '8방향의 이명 · 축융 1명 5일간 받는 데미지 반감', '받은 그녀는 닷새 동안 무엇에 맞아도 웃는다.',
      [{ t: 'applyStatus', target: { ...ally, female: true }, status: 'itemIncomingHalf', duration: 490 }]],
  ],
  samguk: [
    ['hwarang-feather', '화랑의 깃털', 'tool', '자신 WT -15, 1턴', '화랑은 산천을 누비며 몸을 닦았다. 깃을 꽂으면 발이 가볍다.',
      [{ t: 'modifyWt', target: self, delta: -15, turns: 1 }]],
    ['maek-bow', '맥궁', 'tool', '2칸 안 적 1명 3 데미지(반감 무시)', '고구려의 짧고 센 활. 주몽의 후예는 쏘면 맞힌다.',
      [{ t: 'damage', target: { kind: 'enemyOne', withinRadius: 2 }, flat: 3 }]],
    ['gilt-incense-burner', '금동 향로', 'tool', '8방향 아군 전원 HP +5', '백제의 향로. 향이 퍼지면 다친 데가 아문다.',
      [{ t: 'heal', target: around, flat: 5 }]],
    ['eulji-poem', '을지문덕의 시', 'book', '적 전원 1일간 「공포」', '「싸워 이긴 공이 이미 높으니 그만 돌아가라.」 읽은 적은 싸울 맛을 잃는다.',
      [{ t: 'applyStatus', target: { kind: 'allEnemies' }, status: 'outgoingDamageHalf', duration: 90 }]],
  ],
  britain: [
    ['cup-of-tea', '홍차 한 잔', 'potion', '8방향 아군 1명 MP 전량 회복', '전쟁 중에도 오후 네 시에는 차를 마신다.',
      [{ t: 'setMp', target: ally, value: 99 }]],
    ['bagpipes', '백파이프', 'tool', '8방향 적 전원 WT +15, 1턴', '스코틀랜드의 소리. 적은 귀를 막느라 한 박자 늦다.',
      [{ t: 'modifyWt', target: foes, delta: 15, turns: 1 }]],
    ['four-leaf-clover', '네잎클로버', 'tool', '자신 3일간 결정타 100%', '아일랜드의 행운. 사흘 동안 찌르는 곳마다 급소다.',
      [{ t: 'applyStatus', target: self, status: 'itemCritAll', duration: 290 }]],
    ['gentleman-umbrella', '신사의 우산', 'tool', '8방향 아군 전원 2일간 받는 데미지 반감', '비가 오든 화살이 오든 신사는 우산을 편다. 옆 사람도 씌워 준다.',
      [{ t: 'applyStatus', target: around, status: 'itemIncomingHalf', duration: 190 }]],
  ],
  summer: [
    ['watermelon', '수박', 'potion', '8방향 아군 1명 HP +3 · 지속 피해 해제', '더위도 화상도 식힌다. 씨는 뱉어라.',
      [{ t: 'heal', target: ally, flat: 3 }, { t: 'removeStatus', target: ally, status: 'dot' }]],
    ['water-gun', '물총', 'tool', '8방향 적 1명 MP 0', '책략서가 흠뻑 젖었다. 오늘은 못 읽는다.',
      [{ t: 'setMp', target: near, value: 0 }]],
    ['sunscreen', '선크림', 'potion', '자신 2일간 받는 데미지 반감', 'SPF 50+. 이틀 동안 화살도 덜 탄다.',
      [{ t: 'applyStatus', target: self, status: 'itemIncomingHalf', duration: 190 }]],
    ['swim-ring', '고무 튜브', 'tool', '자신 2일간 공격 대상이 되지 않음', '둥둥 떠서 이틀 동안 아무도 못 잡는다.',
      [{ t: 'applyStatus', target: self, status: 'untargetable', duration: 190 }]],
  ],
  hangawi: [
    ['songpyeon', '송편', 'potion', '자신 HP +6', '반달 모양 한 입. 먹고 나면 보름달처럼 힘이 찬다.',
      [{ t: 'heal', target: self, flat: 6 }]],
    ['allowance-envelope', '용돈 봉투', 'tool', '진영 SP +2', '큰집에 다녀오면 생긴다. 군자금은 언제나 반갑다.',
      [{ t: 'modifySp', side: 'self', delta: 2 }]],
    ['lucky-pouch', '복주머니', 'tool', '8방향 아군 전원 2일간 책략 MP 0', '복을 나눠 담았다. 열어 보면 다들 머리가 맑아진다.',
      [{ t: 'applyStatus', target: around, status: 'itemZeroMp', duration: 190 }]],
    ['ganggangsullae', '강강술래', 'tool', '8방향 적 전원 4 데미지(반감 무시)', '손에 손 잡고 빙글빙글 — 원 안에 든 적은 어지럽다.',
      [{ t: 'damage', target: foes, flat: 4 }]],
  ],
  sengoku: [
    ['warmed-sandals', '품에 데운 짚신', 'tool', '자신 WT -20, 2턴', '주군의 짚신을 품에 데워 두었다. 신으면 발이 먼저 나간다.',
      [{ t: 'modifyWt', target: self, delta: -20, turns: 2 }]],
    ['cuckoo-cage', '두견새 새장', 'tool', '8방향 적 1명 1일간 「침묵」', '울지 않으면 울 때까지 기다리자. 그동안 너도 입을 다물어라.',
      [{ t: 'applyStatus', target: near, status: 'silence', duration: 90 }]],
    ['matchlock', '화승총', 'tool', '3칸 안 적 1명 4 데미지(반감 무시)', '삼단 사격의 한 발. 멀리서도 닿는다 — 다만 비 오는 날은 안 묻는다.',
      [{ t: 'damage', target: { kind: 'enemyOne', withinRadius: 3 }, flat: 4 }]],
    ['golden-tea-room', '황금 다실', 'tool', '아군 전원 HP +4 · 진영 SP +2', '벽도 찻잔도 금. 차 한 잔에 모두가 기운을 차린다.',
      [{ t: 'heal', target: { kind: 'allAllies' }, flat: 4 }, { t: 'modifySp', side: 'self', delta: 2 }]],
  ],
  hellas: [
    ['marathon-sandals', '마라톤 전령의 샌들', 'tool', '자신 WT -20, 1턴', '40km를 달려 이겼다는 소식을 전했다. 이 샌들은 한 칸만 달리니 쓰러질 걱정은 없다.',
      [{ t: 'modifyWt', target: self, delta: -20, turns: 1 }]],
    ['gold-daric', '다리우스 금화', 'tool', '진영 SP +2', '대왕의 금화. 그리스 도시들의 마음을 차례로 샀다 — 오늘은 우리 편 차례.',
      [{ t: 'modifySp', side: 'self', delta: 2 }]],
    ['immortals', '불사대', 'tool', '8방향 아군 전원 3일간 매일 HP +3', '만 명에서 한 명이 쓰러지면 곧 한 명이 채워졌다. 사람을 채워 줄 수는 없으니 HP라도 채운다.',
      [{ t: 'applyStatus', target: around, status: 'regen', duration: 290, period: 90, magnitude: 3 }]],
    ['pass-phalanx', '고갯길의 방진', 'tool', '8방향 아군 전원 2일간 피격 시 반격', '좁은 길에서는 수가 아니라 방패의 줄이다. 옆 사람 방패가 내 반쪽을 막는다.',
      [{ t: 'applyStatus', target: around, status: 'itemCounter', duration: 190 }]],
  ],
  winter: [
    ['hot-cocoa', '핫초코', 'potion', '8방향 아군 1명 WT -20, 1턴', '언 손이 풀린다. 마시고 바로 움직인다.',
      [{ t: 'modifyWt', target: ally, delta: -20, turns: 1 }]],
    ['snowball', '눈덩이', 'tool', '8방향 적 1명 3 데미지(반감 무시) · WT +20, 1턴', '얼굴에 정통. 털어 내느라 한참 늦다.',
      [{ t: 'damage', target: near, flat: 3 }, { t: 'modifyWt', target: near, delta: 20, turns: 1 }]],
    ['christmas-stocking', '크리스마스 양말', 'tool', '진영 SP +4', '아침에 보니 뭔가 들어 있다.',
      [{ t: 'modifySp', side: 'self', delta: 4 }]],
    ['santa-sack', '산타 선물 자루', 'tool', '아군 전원 2일간 받는 데미지 반감', '판 어디에 있든 착한 장수 모두에게 선물이. 올해 착했는지는 묻지 않는다.',
      [{ t: 'applyStatus', target: { kind: 'allAllies' }, status: 'itemIncomingHalf', duration: 190 }]],
  ],
  sports: [
    ['sports-drink', '이온 음료', 'potion', '자신 WT -10, 2턴', '마시면 몸이 가볍다. 광고처럼 빠르지는 않다.',
      [{ t: 'modifyWt', target: self, delta: -10, turns: 2 }]],
    ['baseball', '야구공', 'tool', '상하좌우 4칸 줄 위의 적 1명 공격 · 결정타 100%', '직구. 룩처럼 곧게 날아가 반드시 머리에 맞는다.',
      [{ t: 'strike', target: { kind: 'enemyOne', lines: { dirs: 4, length: 4, blocked: true } }, critical: true }]],
    ['yellow-card', '옐로카드', 'tool', '8방향 적 1명 WT +150', '「경고! 하루 출전 정지.」',
      [{ t: 'modifyWt', target: near, delta: 150, turns: 1 }]],
    ['cheer-stick', '응원봉', 'tool', '8방향 아군 1명 3일간 피격 시 반격', '사흘 내내 응원받는 장수는 맞으면 꼭 돌려준다.',
      [{ t: 'applyStatus', target: ally, status: 'itemCounter', duration: 290 }]],
  ],
};

const build = (season: SkinId, editions: readonly SeasonEdition[], [id, name, group, text, lore, effects]: Row, i: number): SeasonItemData => {
  const tier = (i + 1) as SeasonItemTier;
  // `unlockLevel`은 장터 레벨과 무관하다(1) — 시즌 아이템을 여는 것은 열린 시즌이다
  return {
    id, no: tier, order: i, name, hanja: '', source: 'season', group, kind: 'active', unlockLevel: 1, gold: SEASON_ITEM_GOLD[tier],
    ...(id === 'love-letter' ? { usableBy: 'female' as const } : {}),
    ...seasonItemI18n(id, effects, id === 'love-letter'), effects, text, lore, imagePrompt: '', season, editions, tier,
  };
};

export const SEASON_ITEMS: readonly SeasonItemData[] = [
  ...SKIN_IDS.flatMap((season) => TABLE[season].map((row, i) => build(season, season === 'sports' && i >= WORLD_CUP.length ? ['sports', 'sports2'] : [season], row, i))),
  ...WORLD_CUP.map((row, i) => build('sports', ['sports2'], row, i)),
];

/** 여자 장수 — 이명 · 축융 둘뿐이다. 엑셀에 성별 칸이 없어 여기 적는다(연애편지 · 장미 꽃다발) */
export const FEMALE_OFFICERS: ReadonlySet<string> = new Set(['i-myeong','chuk-yung']);

/**
 * **그 시즌의 아이템 넷** — 1 → 4단. 장터 · 출정록 칸 · 시즌 닫기 우편 · 관리자가 모두 이것(과 아래 `seasonItemOf`)으로 묻는다.
 * 갈래가 아니라 판을 받는다 — 갈래로 물으면 월드컵 해에 올림픽 해의 것이 나온다. 부르는 쪽은 `Season.edition`을 넘긴다.
 */
export const seasonItemsOf = (edition: SeasonEdition): readonly SeasonItemData[] =>
  SEASON_ITEMS.filter((x) => x.editions.includes(edition)).sort((a, b) => a.tier - b.tier);
/** 그 판의 그 단 */
export const seasonItemOf = (edition: SeasonEdition, tier: SeasonItemTier): SeasonItemData => seasonItemsOf(edition)[tier - 1]!;
