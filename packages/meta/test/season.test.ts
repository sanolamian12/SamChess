/**
 * 시즌 표 (2026-12-26, `season.ts`) — 근거 셈(`Design/시즌패스_기획_셈.mjs`)과 같은 표인가 · 끝 칸 · UTC 경계 · 옷이 있는 사람 · 시즌 아이템 표.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, describe, it } from 'node:test';
import { ALL_ITEMS, FEMALE_OFFICERS, ITEMS, SEASON_EDITIONS, SEASON_ITEMS, SKIN_IDS, itemById, officerById, seasonItemOf, seasonItemsOf } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import {
  ERA_ROSTERS, PASS_SLOTS, SEASON_LAUNCH, SEASON_SLOTS, SEASON_TUNING, canBuyMarketItem, claimPass, closePass,
  createProfile, eraAt, freshPass, hasOutfit, nextSeason, passSlotPoints, seasonAt, seasonById, seasonShelf, seasonsOfYear,
} from '../src/index.ts';

const nameOf = (id: OfficerId): string => officerById.get(id)!.name;
const DAY = 86_400_000;

/** 셈 파일의 표 부분만 돌린다 — 파일째 부르면 시뮬레이션이 함께 돈다 */
const doc = (() => {
  const src = readFileSync(new URL('../../../Design/시즌패스_기획_셈.mjs', import.meta.url), 'utf8');
  const cut = src.slice(src.indexOf('const D = '), src.indexOf('/** 열전(시대 8'));
  return new Function(`${cut}; return { seasonAt, eraAt, ROSTERS };`)() as {
    seasonAt: (y: number, s: number) => { id?: string; open: (y: number) => Date; close: (y: number) => Date };
    eraAt: (y: number, s: number) => number;
    ROSTERS: Record<string, Record<string, string[]>>;
  };
})();

afterEach(() => { SEASON_TUNING.test = null; });

describe('시즌 표 — 근거 셈과 같다', () => {
  it('명단 96명 — 셈의 ROSTERS와 같고, 등급이 맞고, 겹치지 않는다', () => {
    const got = Object.fromEntries(Object.entries(ERA_ROSTERS).map(([e, r]) =>
      [e, Object.fromEntries(Object.entries(r).map(([g, who]) => [g, who.map(nameOf)]))]));
    assert.deepEqual(got, doc.ROSTERS);
    const all = Object.values(ERA_ROSTERS).flatMap((r) => Object.entries(r).flatMap(([g, who]) => who.map((id) => [g, id] as const)));
    assert.equal(all.length, 96);
    assert.equal(new Set(all.map(([, id]) => id)).size, 96);
    for (const [g, id] of all) assert.equal(officerById.get(id)!.grade, g, id);
  });

  it('날짜 · 시대 — 2027 ~ 2034 (셈의 닫는 날은 그날을 포함, 여기 closeAt은 다음 날 0시)', () => {
    for (let y = 2027; y <= 2034; y++) {
      for (let s = 1; s <= SEASON_SLOTS; s++) {
        assert.equal(eraAt(y, s) ?? 0, doc.eraAt(y, s), `${y}-${s}`);
        const mine = seasonsOfYear(y).find((x) => x.slot === s);
        if (!mine) { assert.ok(y === SEASON_LAUNCH.year && s < SEASON_LAUNCH.slot); continue; }
        const d = doc.seasonAt(y, s);
        assert.equal(mine.openAt, +d.open(y));
        assert.equal(mine.closeAt, +d.close(y) + DAY);
      }
    }
  });

  it('첫 시즌은 2027-04-04 ③ 관도 × 한국 삼국, 28일 — 칸마다 200점 · 끝 4000', () => {
    const s = nextSeason(Date.UTC(2026, 11, 26));
    assert.deepEqual([s.id, s.era, s.days, s.openAt], ['2027-samguk', 3, 28, Date.UTC(2027, 3, 4)]);
    assert.deepEqual([passSlotPoints(s, 1), passSlotPoints(s, 20)], [200, 4000]);
    assert.equal(passSlotPoints({ days: 30 }, 1), 214);
    assert.equal(passSlotPoints({ days: 29 }, 20), 4143);
  });

  it('여름 자리는 네 해 주기 — 그리스 · 페르시아 → 스포츠(올림픽) → 여름휴가 → 스포츠(월드컵), 2027 ~ 2040', () => {
    const summer = (y: number) => seasonsOfYear(y).find((s) => s.slot === 4)!;
    const cycle = [['hellas', 'hellas', '7/11'], ['sports', 'sports', '7/4'], ['summer', 'summer', '7/11'], ['sports', 'sports2', '7/4']];
    for (let y = 2027; y <= 2040; y++) {
      const s = summer(y), d = new Date(s.openAt);
      assert.deepEqual([s.skin, s.edition, `${d.getUTCMonth() + 1}/${d.getUTCDate()}`], cycle[(y - 2027) % 4], String(y));
      assert.equal(doc.seasonAt(y, 4).id, s.skin, `${y} 셈의 갈래`);
      assert.equal(seasonById(s.id)?.openAt, s.openAt);
      const all = seasonsOfYear(y);
      assert.equal(all.length, y === 2027 ? 6 : 7);
      for (const x of all) { assert.ok(x.days >= 28 && x.days <= 30, x.id); if (x.slot !== 4) assert.equal(x.edition, x.skin); }
      all.slice(1).forEach((x, i) => assert.ok(x.openAt - all[i]!.closeAt >= 14 * DAY, `${x.id} 앞 쉼`));
    }
  });

  it('여름 자리의 시대 · 끝 칸은 갈래가 갈려도 그대로 — 네 해 주기를 넣기 전에 뽑아 둔 값', () => {
    const got = Array.from({ length: 14 }, (_, i) => { const s = seasonsOfYear(2027 + i).find((x) => x.slot === 4)!; return `${s.era}${nameOf(s.finale)}`; });
    assert.deepEqual(got, ['5손권', '6헌제', '7장합', '1조조', '2순욱', '3장료', '4주유', '5황충', '6헌제', '7사마의', '1장비', '2여포', '3관우', '4노숙']);
  });

  it('갈래는 해마다 일곱, 네 해면 아홉 갈래를 다 만난다', () => {
    const skins = (y: number) => seasonsOfYear(y).map((s) => s.skin);
    assert.deepEqual(skins(2027), ['samguk', 'britain', 'hellas', 'hangawi', 'sengoku', 'winter']);
    assert.deepEqual(new Set([2028, 2029, 2030, 2031].flatMap(skins)), new Set(SKIN_IDS));
  });
});

describe('끝 칸 (결정 34)', () => {
  it('2027 — 관우 · 제갈량 · 손권 · 헌제 · 사마의 · 조조', () => {
    assert.deepEqual(seasonsOfYear(2027).map((s) => nameOf(s.finale)), ['관우', '제갈량', '손권', '헌제', '사마의', '조조']);
  });

  it('2034까지 — 이릉 · 남정은 언제나 헌제, 그 밖은 그 시대의 S를 명단 차례로(거듭 서도 다음 사람)', () => {
    const turn = new Map<number, number>();
    for (let y = 2027; y <= 2034; y++) {
      for (const s of seasonsOfYear(y)) {
        if (s.era === 6) { assert.equal(nameOf(s.finale), '헌제', s.id); continue; }
        const n = turn.get(s.era) ?? 0;
        const who = ERA_ROSTERS[s.era].S;
        assert.equal(s.finale, who[n % who.length], s.id);
        turn.set(s.era, n + 1);
      }
    }
    assert.equal(nameOf(seasonById('2028-valentine')!.finale), '장료');
    assert.equal(nameOf(seasonById('2028-winter')!.finale), '여포');
  });
});

describe('열려 있나 — UTC 경계', () => {
  const s = seasonById('2027-samguk')!;
  it('여는 순간부터 닫는 날의 끝까지', () => {
    assert.equal(seasonAt(s.openAt - 1), null);
    assert.equal(seasonAt(s.openAt)?.id, s.id);
    assert.equal(seasonAt(Date.UTC(2027, 4, 1, 23, 59, 59, 999))?.id, s.id);
    assert.equal(seasonAt(Date.UTC(2027, 4, 2)), null);
  });
  it('크리스마스 시즌은 해를 넘긴다', () => {
    assert.equal(seasonAt(Date.UTC(2028, 0, 2, 12))?.id, '2027-winter');
    assert.equal(seasonAt(Date.UTC(2028, 0, 3)), null);
    assert.equal(nextSeason(Date.UTC(2028, 0, 2)).id, '2028-valentine');
  });
  it('모르는 시각 · 이름', () => {
    assert.equal(seasonAt(NaN), null);
    for (const id of ['', '2027-summer2', '2027-valentine', '2027-sports', '2027-summer', '2028-summer', '2030-sports2']) assert.equal(seasonById(id), null, id);
  });
  it('시험용으로 옮긴 시즌 — 길이 · 명단은 그대로, 걷으면 원래대로', () => {
    const at = Date.UTC(2026, 11, 26);
    assert.equal(seasonAt(at), null);
    SEASON_TUNING.test = { id: '2027-samguk', openAt: at };
    assert.deepEqual([seasonAt(at)?.id, seasonAt(at)?.days], ['2027-samguk', 28]);
    assert.equal(seasonAt(s.openAt), null, '원래 자리에는 안 선다');
    SEASON_TUNING.test = null;
    assert.equal(seasonAt(at), null);
  });
});

describe('옷이 있는 사람 (결정 18)', () => {
  const id = (name: string): OfficerId => [...officerById.values()].find((o) => o.name === name)!.id as OfficerId;
  it('E · S · A · B는 언제나, C · D는 그 시즌 명단일 때만', () => {
    const s = seasonById('2027-samguk')!;
    const count = [...officerById.values()].filter((o) => hasOutfit(s, o.id as OfficerId)).length;
    assert.equal(count, 128, '126명 + 관도의 C · D 둘');
    assert.ok(hasOutfit(s, id('원소')) && hasOutfit(s, id('허유')) && hasOutfit(s, id('헌제')) && hasOutfit(s, id('조조')));
    assert.ok(!hasOutfit(s, id('공손찬')) && !hasOutfit(s, id('유선')));
  });
  it('밸런타인의 고정 칸 손님 이명(C)은 그 시즌에만', () => {
    assert.ok(hasOutfit(seasonById('2028-valentine')!, id('이명')));
    assert.ok(!hasOutfit(seasonById('2027-samguk')!, id('이명')));
  });
});

describe('시즌 아이템 표', () => {
  it('판마다 넷 · 값 1 · 3 · 5 · 8 · id 고유 · 장터 진열에는 안 섞인다', () => {
    assert.equal(SEASON_ITEMS.length, 38);
    assert.equal(new Set(ALL_ITEMS.map((x) => x.id)).size, ALL_ITEMS.length);
    for (const e of SEASON_EDITIONS) assert.deepEqual(seasonItemsOf(e).map((x) => [x.tier, x.gold]), [[1, 1], [2, 3], [3, 5], [4, 8]], e);
    assert.ok(!ITEMS.some((x) => x.source === 'season'));
    for (const x of SEASON_ITEMS) assert.equal(itemById.get(x.id), x);
  });
  it('월드컵 해의 스포츠 — 앞 둘은 축구, 뒤 둘은 올림픽 해와 함께', () => {
    const names = (e: Parameters<typeof seasonItemsOf>[0]) => seasonItemsOf(e).map((x) => x.name);
    assert.deepEqual(names('sports'), ['이온 음료', '야구공', '옐로카드', '응원봉']);
    assert.deepEqual(names('sports2'), ['골키퍼 장갑', '축구공', '옐로카드', '응원봉']);
    assert.deepEqual(seasonItemOf('sports2', 2).effects, seasonItemOf('sports', 2).effects, '축구공 = 야구공의 효과');
  });
  it('장터 · 출정록 칸 · 닫기 우편이 같은 넷 — 2028과 2030을 가른다', () => {
    const base = { ...createProfile('시험성', 1), gold: 500, cityLevel: 7 };
    const p = { ...base, buildings: { ...base.buildings, palace: 5, market: 5 } };
    for (const [id, first] of [['2027-hellas', 'marathon-sandals'], ['2028-sports', 'sports-drink'], ['2030-sports', 'goalkeeper-gloves']] as const) {
      const s = seasonById(id)!, now = s.openAt + DAY, four = seasonItemsOf(s.edition).map((x) => x.id);
      assert.equal(four[0], first);
      assert.deepEqual(seasonShelf(p, now).map((x) => x.id), four, `${id} 진열`);
      for (const x of SEASON_ITEMS) assert.equal(canBuyMarketItem(p, x.id, now).ok, four.includes(x.id), `${id} ${x.id}`);
      const pass = { ...freshPass(id), points: passSlotPoints(s, PASS_SLOTS), boughtAt: now };
      assert.equal(claimPass({ ...p, pass }, 1, 'paid', now).got.item, first, `${id} 유료 1칸`);
      const mailed = closePass({ ...p, pass }, s.closeAt + 1)!.mails.flat().flatMap((m) => (m.kind === 'item' && SEASON_ITEMS.some((x) => x.id === m.item) ? [m.item] : []));
      assert.ok(mailed.includes(first) && mailed.every((x) => four.includes(x)), `${id} 닫기 우편`);
    }
  });
  it('서른여덟 모두 효과가 있다 · 여자 장수는 이명 · 축융', () => {
    assert.ok(SEASON_ITEMS.every((x) => x.effects!.length > 0));
    for (const x of SEASON_ITEMS) {
      for (const texts of [x.nameI18n!, x.textI18n!, ...(x.loreI18n ? [x.loreI18n] : [])]) {
        assert.equal(Object.keys(texts).length, 9, x.id);
        for (const s of Object.values(texts)) assert.ok(s && !/[가-힣{}]|undefined|NaN/.test(s), `${x.id}: ${s}`);
      }
    }
    assert.deepEqual([...FEMALE_OFFICERS].map((o) => officerById.get(o)!.name), ['이명', '축융']);
  });
});
