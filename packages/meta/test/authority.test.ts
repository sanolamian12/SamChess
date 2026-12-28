/**
 * `PUT /profile`이 **무엇을 안 믿는가** (GDD §10 · H3d, 2026-09-04).
 *
 * 이 방어는 **깨져도 화면에 아무것도 안 뜬다** — 필드를 하나 빠뜨리면 그 필드만
 * 조용히 클라이언트 주장대로 저장되고 서버 로그에도 흔적이 없다. 그래서 규칙을
 * `packages/server-api`가 아니라 `@samchess/meta`에 두었고(되접기와 같은 이유),
 * 여기서 **실제로 우겨 보고** 안 먹히는 것을 확인한다.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { OfficerId, TacticId } from '@samchess/rules';
import {
  SERVER_OWNED_FIELDS, applyLevelUp, cardsToLevelUp, addCard, createProfile,
  creationViolations, guardServerOwned, initialBuildings, isInjured, starterProfile,
} from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';

const T0 = 1_700_000_000_000;

/** 서버가 갖고 있는 정본 */
const server = (): PlayerProfile => ({
  ...createProfile('내성', 7),
  grain: 10, grainAt: T0, materials: 4, cityLevel: 3,
  buildings: { ...initialBuildings(), farm: 2 },
  hospitalBusy: [T0 + 60_000],
  forge: { done: [], research: { level: 1, items: ['dae-gam-do'], startedAt: T0 } },
});

describe('PUT /profile — 서버 소유 필드는 클라이언트가 못 바꾼다', () => {
  /**
   * ★ **목록을 여기 손으로 적는다.** 처음에는 `SERVER_OWNED_FIELDS`를 돌면서
   * 확인했는데, 그러면 **검사가 자기가 검사할 목록에서 기대값을 뽑는다** — 소스에서
   * `materials`를 빼 보니 볼 항목이 하나 줄 뿐 **그대로 통과했다.** 「기본값과 같은
   * 값을 확인하면 아무것도 확인하지 않는 것」의 사촌이고, 실제로 밟았다.
   *
   * 그래서 **기대 목록을 따로 적고, 소스의 목록과 같은지도 함께 본다** — 필드를
   * 더하면 아래 두 줄이 함께 깨지면서 「전용 경로는 만들었나」를 묻게 된다.
   */
  const EXPECTED = [
    'grain', 'grainAt', 'materials', 'buildings', 'hospitalBusy',
    // 무료 연구 초기화 · 하루 첫 승리 아이템의 날 · 진급 증축으로 커진 건물(2026-12-18) — 우편 · 정산 · 증축이 적는다
    'freeResets', 'dailyWinDay', 'grownTour',
    // 대장간 연구(2026-11-28) — 연구 · 취소 · 축하 확인이 서버 경로다. 진열대가 곧 「무엇을 살 수 있나」다
    'forge',
    // 금화와 가챠 배열(2026-09-14, A1) — 로컬 가챠·도시 이름·재설계가 `PUT`으로 금화를 적을 수 있었다
    'gold', 'gachaPool', 'surplusCards',
    // 장수 명단과 카드(2026-09-14, A2) — 레벨업·재설계·카드 정리가 서버 경로로 옮겨 오며
    // 장수 한 명 안에 클라이언트가 바꾸는 값이 남지 않았다
    'roster', 'cards',
    // 도시 이름(2026-09-19) — 계정 사이에 고유해졌다. 첫 저장과 `POST /city/rename`만 정한다
    'cityName', 'cityNameChangedAt',
    // 도적떼(2026-09-21) — 출몰·정산이 서버 시계로만 일어난다. 파수꾼(`farmGuards`)은 클라이언트 것이다
    'raid',
    // 도적떼를 막아 낸 횟수(2026-12-10) — 정산(`settleRaid` · `autoRaid`)만 올린다
    'raidWins',
    // 철조망(2026-12-14) — 금화로 산다. `POST /market/wire`가 늘리고 [지금 전투]가 하나 쓴다
    'raidWire',
    // 태학 연구(2026-09-22) — 전투의 책략을 바꾼다. `POST /academy/*`만 정한다
    'academy',
    // 시장 아이템 — 금화로 산다 (2026-09-23, GDD §6.5). `marketCarry`는 여기 없다:
    // 총량을 안 바꾸므로 클라이언트 것이다(`farmGuards`와 같은 결)
    'jungwon', 'marketOwned', 'marketInPlay',
    // 낱개마다의 구매 시각 (2026-09-24) — 사는 경로가 서버다
    'marketBoughtAt',
    // 컬렉션 (2026-10-13) — 채우는 길은 `POST /collection/register` 하나다
    'collection',
    // AI 대전 (2026-10-15) — 찾기 · 시작 · 덧붙이기 · 정산이 `POST /battle/ai-*`다. 지우면 같은 판을 두 번 정산한다
    'aiBattle',
    // 우편함 (2026-10-21) — 읽음 · 받음이 `POST /mail/:id/*`로만 바뀐다. 지우면 같은 보상을 다시 받는다
    'mailbox',
    // 튜토리얼 (2026-10-22) — 기본 셋이 [출정하기]를 연다. `POST /tutorial/complete`만 바꾼다
    'tutorial',
    // 도시 레벨 · 전적 (2026-11-12) — 목록에 없어 저장 하나로 도시 Lv11 · 승점 99,999를 적을 수 있었다(개발 DB에서 재현)
    'cityLevel', 'record', 'matches', 'matchSeq',
    // 이룬 일(2026-11-12) — 260명 달성의 순번 · 보유 상한 +1. 서버의 계정 쓰기만 적는다
    'milestones',
    // 누적 승리(2026-11-14) — 증축 조건이다. 정산만 늘린다
    'battleWins',
    // AI 단계전(2026-12-01) — `POST /ladder/match`와 정산만 바꾼다. 상대를 약하게 고쳐 올리면 단계를 거저 오른다
    'ladder',
    // 안내가 보낸 선물(2026-12-17) — `POST /guide/gift`와 우편 받기만 적는다. 지우면 또 받는다
    'guideGifts',
    // 녹봉 · 개간기 · 매월 채움 · 명장 초빙(2026-12-20) — 정산 · 결제 확정 · 지정권 쓰기만 바꾼다. 우기면 녹봉 · 지정권이 거저 생긴다
    'joinedAt', 'refillMonth', 'stipend', 'packs',
    // 출정록 · 시대 카드 지정권 · 연 의상(2026-12-26) — 우기면 칸 보상 · 산 패스 · 지정권이 거저 생긴다
    'pass', 'passTickets', 'skins',
  ];

  it('서버 소유 목록이 이것뿐이다 — 늘거나 줄면 여기서 먼저 걸린다', () => {
    assert.deepEqual([...SERVER_OWNED_FIELDS].sort(), [...EXPECTED].sort());
  });

  it('군량·자재·건물·기회·병원·금화·가챠 배열·명단·카드를 우겨도 서버 값이 남는다 ★', () => {
    const base = server();
    const [who] = Object.keys(base.roster) as OfficerId[];
    const current: PlayerProfile = {
      ...base, gold: 30, gachaPool: { seed: 11, drawn: 7 }, surplusCards: 3, cards: { [who!]: 2 } as PlayerProfile['cards'],
      cityNameChangedAt: T0,
      raid: { day: '2026-09-21', bandits: 5, spawnedAt: T0, grainAtSpawn: 40, status: 'pending' },
      raidWins: 3,
      raidWire: 2,
      academy: { done: [], research: { level: 1, tactic: 'jeung-pok-plus' as TacticId, startedAt: T0 } },
      marketOwned: { 'tang-yak': 1 },
      marketInPlay: [{ officer: who!, item: 'tang-yak', battle: 'online' }],
      marketBoughtAt: { 'tang-yak': [T0] },
      collection: { slots: { 'do-won-gyeol-ui': [0] }, completedAt: {} },
      aiBattle: { status: 'abandoned', seed: 5, picks: [], squadId: null, foe: { entries: [], power: 0 }, settledAt: T0 },
      mailbox: [{ id: 7, exp: T0 + 1, claimed: true }],
      ladder: { field: { stage: 2, foes: [{ town: 'ye', entries: [], power: 900 }] } },
      guideGifts: { firstWin: { at: T0, mail: 4, claimed: true } },
      freeResets: { academy: 1 }, dailyWinDay: '2026-12-18', grownTour: { level: 3, ids: ['palace'] },
      joinedAt: T0, refillMonth: '2026-09', stipend: { until: T0 + 1, passes: 1 }, packs: { packHahu: T0 },
      pass: { season: '2027-samguk', points: 300, day: '2027-04-05', dayPoints: 20, week: 0, wins: 1, days: 1, era: 0, free: [1], paid: [] },
      passTickets: [{ season: '2027-samguk', grade: 'S' }], skins: { owned: { [who!]: ['samguk'] } },
    };
    const greedy: PlayerProfile = {
      ...current,
      grain: 9999, grainAt: 0, materials: 9999,
      buildings: { ...initialBuildings(), palace: 5, barracks: 5, farm: 5, hospital: 5 },
      hospitalBusy: [],
      // 대장간 연구를 1시간 기다리지 않고 「끝났다 · 축하도 봤다」로 적는다 — 장터에 병기가 진열된다
      forge: { done: [{ level: 1, items: ['su-geuk'], doneAt: 0 }] },
      // 금화를 불리고, 가챠 배열을 처음으로 되감아 좋은 줄을 다시 뽑으려 한다
      gold: 999_999, gachaPool: { seed: 11, drawn: 0 }, surplusCards: 999,
      // 카드를 불리고 장수를 Lv9로 적는다 — 도시 레벨 상한도 증축의 보유 조건도 이걸 본다
      cards: { [who!]: 999 } as PlayerProfile['cards'],
      roster: { ...current.roster, [who!]: { ...current.roster[who!]!, level: 9 } },
      // 금화·쿨다운 없이 이름을 바꾸려 한다 — 남의 도시 이름이면 그 뒤 저장이 전부 막힌다
      cityName: '남의성', cityNameChangedAt: 0, guideGifts: { firstWin: { at: 1, mail: 1 } },
      // 도적떼를 「이미 이겼다」로 적는다 — 약탈을 피하고 출정의 막힘도 푼다
      raid: { day: '2026-09-21', bandits: 5, spawnedAt: T0, grainAtSpawn: 40, status: 'won', loot: 0 },
      // 막아 낸 횟수를 불린다 — 보초병 배치 화면의 머리 줄에 뜬다
      raidWins: 9999,
      raidWire: 99,
      // 무료 초기화를 불리고, 오늘의 첫 승리를 안 받은 척하고, 둘러볼 곳을 줄여 상을 빨리 받으려 한다 (2026-12-18)
      freeResets: { academy: 99, forge: 99 }, dailyWinDay: '2000-01-01', grownTour: { level: 3, ids: [] },
      // 태학 연구를 1시간 기다리지 않고 「끝났다」로 적는다 — 개량형으로 싸운다
      academy: { done: [{ level: 1, tactic: 'jeung-pok-plus' as TacticId, doneAt: 0 }] },
      // 금화를 안 쓰고 아이템을 채워 넣는다 — 보관함 상한을 넘겨 쌓는다
      marketOwned: { 'tang-yak': 99, 'jeok-to-ma': 99 },
      // 싸우지 않고 전공을 불리고 중원 아이템을 채운다 (2026-12-27)
      jungwon: { merit: 9999, items: { 'tang-yak': [1] }, ruins: { 'yeo-po': { score: 9999, officer: who!, level: 1, alive: 4, days: 1, at: 1 } }, waves: { month: '2026-12', now: { waves: 99, time: 1, at: 1 }, best: { waves: 99, time: 1, at: 1 } } },
      // 판이 도는 중인 것을 비워 환불을 없던 일로 만들려 한다
      marketInPlay: [],
      // 구매일을 지어내 「오래 묵힌 것」처럼 꾸민다 — 표시값이지만 서버가 찍은 것만 남는다
      marketBoughtAt: { 'tang-yak': [1] },
      // 칸을 채운 척 · 완성한 척 — 점수와 효과가 걸린 값이다
      collection: { slots: { 'do-won-gyeol-ui': [0, 1, 2] }, completedAt: { 'do-won-gyeol-ui': 1 } },
      // 정산된 판을 「싸우는 중」으로 되돌려 같은 승리 기록을 다시 정산받으려 한다
      aiBattle: {
        status: 'fighting', seed: 5, picks: [], squadId: null, foe: { entries: [], power: 0 },
        startedAt: T0, entries: [], intents: [],
      },
      // 받은 우편의 기록을 지워 같은 보상을 다시 받으려 한다
      mailbox: [],
      // 튜토리얼을 안 하고 「다 끝냈다」로 적어 [출정하기]를 연다
      tutorial: { done: ['basic-1', 'basic-2', 'basic-3'] },
      // 도시를 황궁까지 올린 척 — 장수 레벨 상한 · 건설 조건이 이걸 본다(2026-11-12)
      cityLevel: 11,
      // 전적 · 승점을 지어낸다 — 랭킹의 정렬 값이다. 이력과 그 번호도 함께
      record: { siege: { plays: 50, wins: 50, draws: 0, losses: 0, kills: 0, points: 99_999 } },
      matches: [{ seq: 1 } as PlayerProfile['matches'][number]],
      matchSeq: 999,
      // 260명을 모은 척 — 팬 장수 신청의 1번 자리와 보유 상한 +1을 자칭한다(2026-11-12)
      milestones: { allOfficers: { at: 0, seat: 1 } },
      battleWins: 999,
      // AI 상대를 약하게 · 격파로 적는다 — 쉬운 상대로 거저 이긴다(2026-12-01 → 12-07)
      ladder: { field: { stage: 40, foes: [{ town: 'ye', entries: [], power: 0, beaten: true }] } },
      // 가입을 늦춰 개간기를 늘리고, 매월 채움을 다시 받고, 녹봉을 지어내고, 산 패키지를 지워 또 사려 한다(2026-12-20 · 12-27)
      joinedAt: Date.UTC(2099, 0), refillMonth: '2000-01', stipend: { until: Date.UTC(2099, 0), passes: 9 },
      packs: {},
      // 점수를 채우고, 받은 칸을 지우고, 패스를 산 척하고, 지정권 · 의상을 지어낸다(2026-12-26)
      pass: { season: '2027-samguk', points: 4000, day: '', dayPoints: 0, week: 0, wins: 0, days: 0, era: 0, free: [], paid: [], boughtAt: 1 },
      passTickets: Array(9).fill({ season: '2027-samguk', grade: 'S' }), skins: { owned: { [who!]: ['samguk', 'winter'] } },
    };
    const saved = guardServerOwned(greedy, current);
    for (const key of EXPECTED as (keyof PlayerProfile)[]) {
      assert.deepEqual(saved[key], current[key], `${key}는 서버 값이 남아야 한다`);
      assert.notDeepEqual(saved[key], greedy[key], `${key}: 우긴 값과 같으면 검사가 헐겁다`);
    }
  });

  /**
   * **레벨업은 이제 서버 경로다** (2026-09-14, A2). 예전 이 자리의 검사는 「레벨업은
   * 통과시키고 부상만 지킨다」였다 — 정확히 그 틈이 레벨 상한을 무력하게 했다.
   * 규칙대로 올린 것이라도 `PUT`으로 온 레벨은 남지 않는다.
   */
  it('규칙대로 올렸어도 PUT으로 온 레벨·카드 소비는 저장되지 않는다 ★', () => {
    const current: PlayerProfile = { ...server(), cityLevel: 3 };
    const [who] = Object.keys(current.roster) as OfficerId[];
    let claimed = addCard(current, who!, cardsToLevelUp(1)!);
    claimed = applyLevelUp(claimed, who!, 'hp', 'support');
    assert.equal(claimed.roster[who!]!.level, 2, '우긴 쪽은 올라 있어야 검사가 헐겁지 않다');

    const saved = guardServerOwned(claimed, current);
    assert.equal(saved.roster[who!]!.level, 1);
    assert.equal(saved.roster[who!]!.growth.length, 0);
    assert.deepEqual(saved.cards, current.cards);
  });

  it('PUT으로 새 장수를 얹어도 사라진다 — 명단은 보상·가챠·지급 경로로만 는다', () => {
    const current = server();
    const fresh = (['jo-jo', 'gwan-u', 'yu-bi'] as OfficerId[]).find((id) => !current.roster[id])!;
    const claimed = addCard(current, fresh);
    assert.ok(claimed.roster[fresh] || claimed.cards[fresh], '우긴 쪽에는 그 장수가 있어야 한다');

    const saved = guardServerOwned(claimed, current);
    assert.equal(saved.roster[fresh], undefined);
    assert.equal(saved.cards[fresh], undefined);
  });

  it('부상은 어느 방향으로 우겨도 서버 값이다', () => {
    const base = server();
    const [who] = Object.keys(base.roster) as OfficerId[];
    const hurt: PlayerProfile = {
      ...base,
      roster: { ...base.roster, [who!]: { ...base.roster[who!]!, injuredAt: T0, wounds: { overkill: true } } },
    };
    // 서버는 다쳤다고 알고 클라이언트가 지운다
    const { injuredAt: _drop, wounds: _w, ...healed } = hurt.roster[who!]!;
    const erased = guardServerOwned({ ...hurt, roster: { ...hurt.roster, [who!]: healed } }, hurt);
    assert.equal(isInjured(erased.roster[who!]!, T0), true, '부상은 지워지지 않는다');
    // 서버는 멀쩡하다고 알고 클라이언트가 부상을 우긴다(이득은 없지만 방향과 무관하게 서버가 정본이다)
    const claimedHurt = guardServerOwned(hurt, base);
    assert.equal(claimedHurt.roster[who!]!.injuredAt, undefined);
  });
});

describe('도시 레벨 · 전적 · 새 계정 — 클라이언트를 믿지 않는다 (2026-11-12)', () => {
  it('저장으로 도시 레벨 · 전적 · 대전 이력을 우겨도 서버 값이 남는다', () => {
    const current = createProfile('신뢰성', 4);
    const tally = { plays: 50, wins: 50, draws: 0, losses: 0, kills: 0, points: 99_999 };
    const greedy: PlayerProfile = {
      ...current, cityLevel: 11, record: { siege: tally },
      matches: [{ seq: 1 } as PlayerProfile['matches'][number]], matchSeq: 999,
    };
    const kept = guardServerOwned(greedy, current);
    assert.deepEqual(
      [kept.cityLevel, kept.record, kept.matches, kept.matchSeq],
      [current.cityLevel, current.record, current.matches, current.matchSeq],
    );
  });

  it('새 계정은 이름에서만 지어진다 — 같은 이름이면 같은 장수 다섯, 시작 꾸러미 그대로', () => {
    const a = starterProfile('  유비성 ');
    assert.equal(a.cityName, '유비성', '이름은 다듬어진다');
    assert.deepEqual(Object.keys(starterProfile('유비성').roster).sort(), Object.keys(a.roster).sort(), '같은 이름 → 같은 장수');
    assert.notDeepEqual(Object.keys(starterProfile('조조성').roster).sort(), Object.keys(a.roster).sort(), '이름이 다르면 대개 다르다');
    assert.deepEqual(creationViolations(a), []);
  });

  it('첫 저장에 금화 · 카드 · 레벨 · 전적을 얹어 와도 시작 꾸러미가 남는다(서버의 첫 저장과 같은 셈)', () => {
    const name = '얹은성';
    const start = starterProfile(name);
    const who = Object.keys(start.roster)[0]! as OfficerId;
    const greedy: PlayerProfile = structuredClone({
      ...start, gold: 999_999, cityLevel: 11, cards: { [who]: 50 } as PlayerProfile['cards'],
      record: { field: { plays: 9, wins: 9, draws: 0, losses: 0, kills: 0, points: 900 } },
    });
    greedy.roster[who]!.level = 9;
    // 서버(`saveProfile`)의 첫 저장 = 이름으로 다시 지은 꾸러미를 지킬 값으로
    const made = guardServerOwned(greedy, starterProfile(greedy.cityName));
    assert.deepEqual(creationViolations(made), []);
    assert.deepEqual([made.gold, made.cityLevel, made.record, made.roster[who]!.level], [start.gold, 1, {}, 1]);
  });
});
