import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OfficerId, PieceType } from '@samchess/rules';
import {
  ACTION_SOURCES, CAMP_CAPACITY, CAMP_SHELF, MERIT_DAILY_CAP, applyBuyCampItem, campCarry, campOwnedCount, campPrice, campTeam, campTeamReady, campUnits,
  canBuyCampItem, canCarryCampItem, carryCampItem, createProfile, gainMerit, guardServerOwned, ledgerDelta, ledgerValues, marketOwnedCount,
  meritEarnedToday, meritOf, migrateProfile, setCampSolo, setCampTeam, unexpectedIncreases,
} from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 27, 10);
const base = (merit = 0): PlayerProfile => ({ ...createProfile('군막성', 7), cityLevel: 3, ...(merit ? { jungwon: { merit } } : {}) });
const ids = (p: PlayerProfile): OfficerId[] => Object.keys(p.roster) as OfficerId[];

test('전공은 하루 상한에서 잘리고 날이 바뀌면 다시 열린다 — 시계를 되감아도 안 열린다', () => {
  let r = gainMerit(base(), MERIT_DAILY_CAP - 5, NOW);
  assert.equal(r.got, MERIT_DAILY_CAP - 5);
  r = gainMerit(r.profile, 10, NOW);
  assert.equal(r.got, 5);
  assert.equal(gainMerit(r.profile, 10, NOW).got, 0);
  assert.equal(gainMerit(r.profile, 10, NOW - DAY).got, 0);
  assert.equal(meritEarnedToday(r.profile, NOW + DAY), 0);
  const next = gainMerit(r.profile, 10, NOW + DAY);
  assert.equal(next.got, 10);
  assert.equal(meritOf(next.profile), MERIT_DAILY_CAP + 10);
});

test('상점 — 전공만 줄고 금화 · 장터 보관함은 그대로다', () => {
  const item = CAMP_SHELF[0]!;
  const p = base(campPrice(item));
  assert.ok(canBuyCampItem(p, item.id).ok);
  const q = applyBuyCampItem(p, item.id, NOW);
  assert.deepEqual([meritOf(q), campOwnedCount(q), q.gold, marketOwnedCount(q)], [0, 1, p.gold, 0]);
  const code = (x: PlayerProfile, id: string): string | undefined => { const r = canBuyCampItem(x, id); return r.ok ? undefined : r.code; };
  assert.equal(code(q, item.id), 'camp.notEnough');
  assert.equal(code({ ...p, cityLevel: 2 }, item.id), 'camp.closed');
  assert.equal(code(p, 'dae-gam-do'), 'camp.notSold');   // 대장간 병기
  const full = { ...p, jungwon: { merit: 9999, items: { [item.id]: Array(CAMP_CAPACITY).fill(NOW) as number[] } } };
  assert.equal(code(full, item.id), 'camp.full');
});

test('들려 보내기 — 가진 만큼만, 올려 보낸 표가 넘쳐도 읽을 때 자른다', () => {
  const item = CAMP_SHELF[0]!.id;
  const [a, b] = ids(base()).sort() as [OfficerId, OfficerId];
  const one = applyBuyCampItem(base(100), item, NOW);
  const p = carryCampItem(one, a, item);
  assert.equal(canCarryCampItem(p, b, item).ok, false);
  assert.equal(canCarryCampItem(p, a, item).ok, true);
  assert.deepEqual(campCarry({ ...p, jungwonParty: { carry: { [a]: item, [b]: item } } }), { [a]: item });
  assert.equal(campUnits(p)[0]!.holder, a);
  assert.deepEqual(campCarry(carryCampItem(p, a, null)), {});
});

test('부대 — 덜 차도 저장되지만 싸움에는 King을 넣은 3명부터, 병영의 부대는 안 건드린다', () => {
  const p = base();
  const pieces: PieceType[] = ['King', 'Rock', 'Queen'];
  const picks = ids(p).slice(0, 3).map((officer, i) => ({ piece: pieces[i]!, officer }));
  const two = setCampTeam(p, picks.slice(0, 2));
  assert.equal(campTeamReady(two).ok, false);
  const three = setCampTeam(two, picks);
  assert.equal(campTeamReady(three).ok, true);
  assert.deepEqual(three.squads, p.squads);
  assert.throws(() => setCampTeam(p, [picks[0]!, { ...picks[1]!, officer: picks[0]!.officer }]));
});

test('되접기를 지나도 남는다 — 빠진 장수와 모르는 품목만 거른다', () => {
  const item = CAMP_SHELF[0]!.id;
  let p = applyBuyCampItem(gainMerit(base(100), 10, NOW).profile, item, NOW);
  const [a, b] = ids(p) as [OfficerId, OfficerId];
  p = carryCampItem(setCampTeam(setCampSolo(p, a), [{ piece: 'King', officer: b }]), a, item);
  const back = migrateProfile(JSON.parse(JSON.stringify(p)))!;
  assert.deepEqual(back.jungwon, p.jungwon);
  assert.deepEqual(back.jungwonParty, p.jungwonParty);
  const bad = migrateProfile(JSON.parse(JSON.stringify({
    ...p, jungwon: { ...p.jungwon, items: { 'no-such': [1], [item]: [NOW] } },
    jungwonParty: { solo: 'nobody', team: [{ piece: 'King', officer: 'nobody' }, { piece: 'Rock', officer: b }] },
  })))!;
  assert.deepEqual(Object.keys(bad.jungwon!.items!), [item]);
  assert.equal(bad.jungwonParty!.solo, undefined);
  assert.deepEqual(campTeam(bad), [{ piece: 'Rock', officer: b }]);
});

test('전공 · 아이템은 서버 소유 — 저장으로 못 올리고, 상점은 전공을 늘리지 못한다', () => {
  const server = base(10);
  const forged = { ...server, jungwon: { merit: 99999 }, jungwonParty: { solo: ids(server)[0]! } };
  const kept = guardServerOwned(forged, server);
  assert.equal(meritOf(kept), 10);
  assert.equal(kept.jungwonParty?.solo, ids(server)[0]);   // 부대는 클라이언트 것
  const src = ACTION_SOURCES['POST /camp/item']!;
  const bought = ledgerDelta(ledgerValues(server), ledgerValues(applyBuyCampItem(server, CAMP_SHELF[0]!.id, NOW)))!;
  assert.deepEqual(unexpectedIncreases(bought, src), []);
  assert.deepEqual(unexpectedIncreases(ledgerDelta(ledgerValues(server), ledgerValues(forged))!, src), ['merit']);
});
