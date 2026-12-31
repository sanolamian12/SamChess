// 시대 시즌 패스(출정록) 기획의 근거 셈 — 2026-12-20 ① 시즌 패스 기획 세션 (12-25 5차 — 의상 틀 다시 짜기 반영판)
//
//   node Design/시즌패스_기획_셈.mjs              # 명단 검증 + 달력 · 순환 검사 + 4주 시즌 시뮬레이션
//   node Design/시즌패스_기획_셈.mjs --per 60     # 칸 점수 = 주 수 × 60 으로 바꿔 본다(기본 50)
//   node Design/시즌패스_기획_셈.mjs --cap 200    # 하루 판 점수 상한(기본 150)
//
// 게임 코드가 아니다 — 기획 문서(Design/시즌패스_기획.html)의 숫자가 어디서 나왔는지 남겨 두는 셈이다.
// 생성 데이터(packages/data/generated/*.json)만 읽고, 아무것도 쓰지 않는다.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const gen = (f) => JSON.parse(readFileSync(join(ROOT, 'packages/data/generated', f), 'utf8'));
const OFFICERS = gen('officers.json');
const COLLECTIONS = gen('collections.json');
const BUILDINGS = Object.values(gen('buildings.json')).flat();
const ECONOMY = gen('economy.json');
const byName = new Map(OFFICERS.map((o) => [o.name, o]));
const byId = new Map(OFFICERS.map((o) => [o.id, o]));

// ════════════════════════════════════════════════════════════════
// 1. 시즌 · 시대 명단 — 문서 §2 · §3의 표와 같아야 한다
//    기획자 12-25 5차: 한 해 일곱 자리 = 오늘의 날 넷(해마다 같은 날) + 평행 삼국 셋(봄 · 초여름 · 가을).
//    수능 · 근로자의 날은 뺐다. 여름 자리(4)만 네 해 주기로 갈린다(12-31 기획자 — SUMMER).
//    시대 일곱 × 자리 일곱이라 그냥 이으면 해마다 같은 짝이 된다 → 해마다 한 칸 민다(eraAt)
// ════════════════════════════════════════════════════════════════
const D = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const SEASONS = [ // 한 해의 자리 일곱 — 달력 차례. open/close는 그해 날짜(UTC, 닫는 날 포함)
  { slot: 1, mon: '2월', skin: '밸런타인 · 화이트데이', strand: '날', open: (y) => D(y, 2, 14), close: (y) => D(y, 3, 14) },
  { slot: 2, mon: '4월', skin: '평행 삼국 — 한국 삼국(고구려 · 백제 · 신라)', strand: '역사', open: (y) => D(y, 4, 4), close: (y) => D(y, 5, 1) },
  { slot: 3, mon: '5월', skin: '평행 삼국 — 세 왕국 전쟁(잉글랜드 · 스코틀랜드 · 아일랜드)', strand: '역사', open: (y) => D(y, 5, 23), close: (y) => D(y, 6, 19) },
  { slot: 4, mon: '7월' }, // 해마다 다르다 — SUMMER
  { slot: 5, mon: '9월', skin: '한가위 · 한복', strand: '날', open: (y) => D(y, 9, 5), close: (y) => D(y, 10, 3) },
  { slot: 6, mon: '10월', skin: '평행 삼국 — 전국 세 영걸(오다 · 도요토미 · 도쿠가와)', strand: '역사', open: (y) => D(y, 10, 18), close: (y) => D(y, 11, 14) },
  { slot: 7, mon: '12월', skin: '크리스마스 · 연말연시', strand: '날', open: (y) => D(y, 12, 6), close: (y) => D(y + 1, 1, 2) },
];
/** 여름 자리의 네 해 주기(12-31 기획자 최종) — 해 ÷ 4의 나머지. 대회 날짜가 굳어 어긋나면(2032 올림픽 · 2034 월드컵) 그해를 다시 본다 */
const JULY = { open: (y) => D(y, 7, 11), close: (y) => D(y, 8, 7) }, GAMES = { strand: '대회', open: (y) => D(y, 7, 4), close: (y) => D(y, 7, 31) };
const SUMMER = {
  3: { id: 'hellas', mark: '그리스·페르시아', skin: '평행 삼국 — 그리스 · 페르시아(페르시아 · 스파르타 · 아테네)', strand: '역사', ...JULY },
  0: { id: 'sports', mark: '스포츠·올림픽', skin: '스포츠 — 하계 올림픽 해', ...GAMES },
  1: { id: 'summer', mark: '여름휴가', skin: '여름휴가', strand: '날', ...JULY },
  2: { id: 'sports', mark: '스포츠·월드컵', skin: '스포츠 — 월드컵 해', ...GAMES },
};
function seasonAt(year, slot) {
  const s = SEASONS[slot - 1];
  return slot === 4 ? { ...s, ...SUMMER[year % 4] } : s;
}
const LAUNCH = { year: 2027, slot: 2, era: 3 }; // 2027-02-24 출시 → 첫 시즌은 2027-04-04 ③ 관도 × 한국 삼국(출시 뒤 5주 반은 예고). 2027 밸런타인은 출시 전이라 없다
/** 그 해 그 자리의 시대 — 해마다 한 칸 민다: (자리 + 해 − 출시 해 + 1) mod 7 + 1. 출시 전이면 0 */
function eraAt(year, slot) {
  if (year < LAUNCH.year || (year === LAUNCH.year && slot < LAUNCH.slot)) return 0;
  return ((slot + (year - LAUNCH.year) + (LAUNCH.era - 1 - LAUNCH.slot)) % 7 + 7) % 7 + 1;
}
const ROSTERS = {
  1: { S: ['조조', '장비', '손견'], A: ['동탁', '화웅', '정보'], B: ['원술', '조홍', '유표', '괴월'], C: ['공손찬'], D: ['서영'] },
  2: { S: ['여포', '태사자', '가후', '순욱', '서황'], A: ['장소', '마등', '주태'], B: ['진궁', '장수', '손건', '공융'], C: ['고순', '학맹'], D: ['미축', '한섬'] },
  3: { S: ['관우', '장료', '곽가', '하후돈'], A: ['안량', '문추', '전풍', '저수'], B: ['심배', '곽도', '순우경'], C: ['원소'], D: ['허유'] },
  4: { S: ['제갈량', '주유', '서서', '노숙', '방통'], A: ['조인', '정욱', '황개', '능통'], B: ['채모', '감택', '서성'], C: ['장윤'], D: ['유기'] },
  5: { S: ['손권', '황충', '마초', '허저', '방덕', '여몽'], A: ['법정', '하후연', '관평', '엄안'], B: ['악진', '양수'], C: ['우금'], D: ['미방'] },
  6: { S: ['유비', '육손', '조운', '감녕'], A: ['관흥', '장포', '마량', '사마가', '오란'], B: ['주연', '황권', '축융'], C: ['조비'], D: ['양임'] },
  7: { S: ['사마의', '강유', '장합'], A: ['위연', '사마사', '사마소', '학소'], B: ['마속', '왕평', '마대', '비위'], C: ['마충'], D: ['유선'] },
};
/** 열전(시대 8 컬렉션)에만 나오는 장수 — 이야기의 시대로 옮겼다. 검사는 「옮긴 시대 또는 열전 컬렉션에 나오는가」 */
const FROM_BIOS = new Set(['정보', '주태', '능통', '학맹']);
const GRADES = ['S', 'A', 'B', 'C', 'D'];

function checkRosters() {
  const out = [];
  const seen = new Map(); // 이름 → 시대 (열전 밖에서 두 번이면 던진다)
  for (const [era, r] of Object.entries(ROSTERS)) {
    const uses = new Map();
    for (const c of COLLECTIONS.filter((c) => c.era === Number(era) || c.era === 8)) for (const s of c.slots) if (s.kind === 'card') {
      if (c.era === 8 && !FROM_BIOS.has(byId.get(s.id)?.name)) continue;
      (uses.get(s.id) ?? uses.set(s.id, []).get(s.id)).push(`${c.title}(${c.tier})`);
    }
    for (const g of GRADES) {
      if (r[g].length === 0) throw new Error(`시대 ${era}에 ${g}급이 없다 — 칸에 시대 카드 ${g}가 있다`);
      for (const name of r[g]) {
        const o = byName.get(name);
        if (!o) throw new Error(`없는 장수: ${name}`);
        if (o.grade !== g) throw new Error(`${name}은 ${o.grade}급인데 ${g}에 적었다`);
        const u = uses.get(o.id);
        if (!u) throw new Error(`${name}은 시대 ${era} 컬렉션에 안 나온다`);
        if (seen.has(name)) throw new Error(`${name}이 시대 ${seen.get(name)}과 ${era}에 겹친다`);
        seen.set(name, era);
        out.push({ era, grade: g, name, n: u.length });
      }
    }
  }
  const sAll = OFFICERS.filter((o) => o.grade === 'S').map((o) => o.name);
  const missing = sAll.filter((n) => !seen.has(n));
  return { rows: out, missing, total: seen.size };
}

// ════════════════════════════════════════════════════════════════
// 2. 점수 시뮬레이션 — 칸 20 · 칸 점수 = 시즌 주 수 × PER_WEEK
// ════════════════════════════════════════════════════════════════
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const PER_WEEK = arg('--per', 50);
const SLOTS = 20;
const MARK = 17; // 무료 길 A급 카드 · 유료 길 S급 책사 칸

// 2026-12-28 기획자 — 주간 과제를 걷고 농지전 · 공성전 · 야전의 참여 · 승리를 달리 준다. `packages/meta/src/passScore.ts`의 PASS_POINTS와 같은 값
const PTS = {
  farm: [20, 20], siege: [10, 15], field: [10, 10], eraMult: 1.5,
  dailyCap: arg('--cap', 150), // 공성전 · 야전 점수의 하루 상한
  firstWin: 30,
};

const farm = BUILDINGS.find((b) => b.id === 'farm').effect;
const barracks = BUILDINGS.find((b) => b.id === 'barracks').effect.values;
const RW = ECONOMY.battleRewards;
const GRAIN_WIN = RW.strongWin.grain, GRAIN_LOSE = RW.strongLose.grain;

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

/** 이용자 한 사람의 시즌 한 번. events는 「시즌 몇 할 지점에 몇 점」(증축 · 컬렉션 완성) — 길이에 맞춰 놓는다 */
function simulate(p, days, seed) {
  const r = rng(seed);
  const perSlot = PER_WEEK * (days / 7);
  const refill = days >= 28 ? Array.from({ length: Math.floor(days / 28) }, (_, i) => 14 + 28 * i) : [];
  const events = {};
  for (const [frac, v] of p.events) { const d = Math.floor(frac * days); events[d] = (events[d] ?? 0) + v * Math.min(1, days / 28); }
  let grain = p.cap(0), pts = 0, lastHour = 0;
  const reach = [];
  for (let day = 0; day < days; day++) {
    const plays = (day % 7) < p.playDays;
    if (refill.includes(day)) grain = Math.max(grain, p.cap(day));
    let today = 0, dayGamePts = 0, wonToday = false;
    for (const h of plays ? p.sessions : []) {
      const now = day * 24 + h;
      grain = Math.min(p.cap(day), grain + p.rate(day) * (now - lastHour));
      lastHour = now;
      const quota = Math.ceil(p.maxGames / p.sessions.length);
      let here = 0;
      while (grain >= p.squad && today < p.maxGames && here < quota) {
        grain -= p.squad;
        const won = r() < 0.5;
        grain = Math.min(p.cap(day), grain + (won ? GRAIN_WIN : GRAIN_LOSE));
        const [play, win] = r() < p.field ? PTS.field : PTS.siege;
        let g = play + (won ? win : 0);
        if (p.eraSquad) g *= PTS.eraMult;
        dayGamePts += g;
        if (won) wonToday = true;
        today++; here++;
      }
    }
    if (!plays) { const now = day * 24 + 23; grain = Math.min(p.cap(day), grain + p.rate(day) * (now - lastHour)); lastHour = now; }
    pts += Math.min(PTS.dailyCap, dayGamePts);
    if (wonToday) pts += PTS.firstWin;
    if (plays && p.raid) pts += PTS.farm[0] + (r() < 0.85 ? PTS.farm[1] : 0);
    pts += events[day] ?? 0;
    while (reach.length < SLOTS && pts >= (reach.length + 1) * perSlot) reach.push(day + 1);
  }
  return { slots: Math.min(SLOTS, Math.floor(pts / perSlot)), reach };
}

const flat = (v) => () => v;
const PEOPLE = [
  { name: '무과금 · 가볍게', note: '1/시간 · 창고 40 · 하루 두 번 · 주 5일 · 하루 4판 이하 · 5명',
    rate: flat(farm.absent), cap: flat(barracks[1]), sessions: [12, 21], playDays: 5, maxGames: 4, squad: 5, eraSquad: false, field: 0.3, raid: false, events: [[0.5, 60]] },
  { name: '무과금 · 매일', note: '1/시간 · 창고 60 · 하루 세 번 · 매일 · 5명',
    rate: flat(farm.absent), cap: flat(barracks[2]), sessions: [8, 13, 22], playDays: 7, maxGames: 99, squad: 5, eraSquad: false, field: 0.3, raid: true, events: [[0.25, 60], [0.7, 100]] },
  { name: '무과금 · 매일 · 시대 부대', note: '위 + 공격대에 시대 명단 3명(×1.5)',
    rate: flat(farm.absent), cap: flat(barracks[2]), sessions: [8, 13, 22], playDays: 7, maxGames: 99, squad: 5, eraSquad: true, field: 0.3, raid: true, events: [[0.25, 60], [0.7, 100]] },
  { name: '무과금 · 매일 · 3명 부대', note: '1/시간 · 3명 부대(참가비 3)',
    rate: flat(farm.absent), cap: flat(barracks[2]), sessions: [8, 13, 22], playDays: 7, maxGames: 99, squad: 3, eraSquad: false, field: 0.3, raid: true, events: [[0.25, 60], [0.7, 100]] },
  { name: '녹봉 · 농지 Lv3', note: '6/시간 · 창고 60 · 하루 세 번 · 매일 · 5명',
    rate: flat(farm.values[2]), cap: flat(barracks[2]), sessions: [8, 13, 22], playDays: 7, maxGames: 99, squad: 5, eraSquad: false, field: 0.3, raid: true, events: [[0.25, 100], [0.7, 150]] },
  { name: '녹봉 · 농지 Lv5 · 시대 부대', note: '10/시간 · 창고 100 · 하루 네 번 · 매일 · ×1.5',
    rate: flat(farm.values[4]), cap: flat(barracks[4]), sessions: [8, 12, 18, 22], playDays: 7, maxGames: 99, squad: 5, eraSquad: true, field: 0.3, raid: true, events: [[0.15, 150], [0.5, 250], [0.8, 150]] },
  { name: '개간기 새 이용자 · 농지 Lv1', note: '가입 뒤 30일은 농지가 제 레벨대로(결정 39) · 창고 40 · 하루 두 번 · 매일',
    rate: flat(farm.values[0]), cap: flat(barracks[1]), sessions: [12, 21], playDays: 7, maxGames: 99, squad: 3, eraSquad: false, field: 0.3, raid: true, events: [[0.1, 100], [0.3, 100], [0.6, 100]] },
  { name: '무과금 · 매일 · 공성전만', note: '야전을 안 하는 사람',
    rate: flat(farm.absent), cap: flat(barracks[2]), sessions: [8, 13, 22], playDays: 7, maxGames: 99, squad: 5, eraSquad: false, field: 0, raid: true, events: [[0.25, 60], [0.7, 100]] },
  { name: '녹봉 · 가볍게', note: '6/시간 · 하루 두 번 · 주 5일 · 하루 6판 이하',
    rate: flat(farm.values[2]), cap: flat(barracks[2]), sessions: [12, 21], playDays: 5, maxGames: 6, squad: 5, eraSquad: false, field: 0.3, raid: true, events: [[0.5, 60]] },
];

function summarize(p, days) {
  const runs = Array.from({ length: 400 }, (_, i) => simulate(p, days, 1000 + i));
  const med = (f) => { const a = runs.map(f).sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
  return {
    slots: med((r) => r.slots),
    a17: med((r) => r.reach[MARK - 1] ?? 999),
    end: med((r) => r.reach[SLOTS - 1] ?? 999),
  };
}

const { rows, missing, total } = checkRosters();
console.log('── 1. 시대 명단 ──');
for (const [era, r] of Object.entries(ROSTERS)) {
  console.log(`시대 ${era} (${GRADES.reduce((n, g) => n + r[g].length, 0)}명) ` + GRADES.map((g) => `${g}: ${r[g].map((n) => `${n}×${rows.find((x) => x.name === n).n}`).join(' ')}`).join(' / '));
}
console.log(`명단 사람 수 ${total} (겹침 없음 — 셈이 확인) · S급 30명 중 빠진 장수: ${missing.length ? missing.join(' ') : '없음'}`);

console.log('\n── 1-2. 달력 — 시즌 날짜 · 앞의 쉼(2주 이상이어야 한다) ──');
const day = 864e5, fmt = (t) => `${t.getUTCMonth() + 1}/${t.getUTCDate()}`;
for (let y = LAUNCH.year; y <= 2040; y++) {
  let prevClose = SEASONS[6].close(y - 1);
  const row = [];
  for (const x of SEASONS) {
    const s = seasonAt(y, x.slot), o = s.open(y), c = s.close(y);
    const len = Math.round((c - o) / day) + 1, gap = Math.round((o - prevClose) / day) - 1;
    if (gap < 14) throw new Error(`${y} 자리 ${x.slot}의 앞 쉼이 ${gap}일 — 2주가 안 된다`);
    prevClose = c;
    const e = eraAt(y, x.slot);
    row.push(`${s.mark ? `[${s.mark}] ` : ''}${fmt(o)}~${fmt(c)}(${len}일·쉼${gap}${e ? '·' + e : ''})`);
  }
  console.log(`${y} | ${row.join(' ')}`);
}
console.log('\n── 1-3. 시대 ↔ 자리 순환 (해 | ' + SEASONS.map((x) => x.mon).join(' ') + ') ──');
for (let y = LAUNCH.year; y < LAUNCH.year + 8; y++) console.log(`${y} | ` + SEASONS.map((x) => eraAt(y, x.slot) || '-').join('  '));
const met = {}; // 2028 ~ 2034(일곱 해)에 시대마다 만나는 자리
for (let y = 2028; y < 2035; y++) for (const x of SEASONS) (met[eraAt(y, x.slot)] ??= new Set()).add(x.slot);
const full = Object.values(met).every((v) => v.size === 7);
console.log('2028 ~ 2034에 시대마다 만나는 자리 수: ' + Object.entries(met).map(([e, v]) => `${e}:${v.size}`).join(' ') + (full ? ' — 모두 일곱 자리' : ' — ⚠ 빠진 자리가 있다'));
if (!full) throw new Error('순환이 일곱 해에 모든 자리를 지나지 않는다');

const lens = [4]; // 5차: 시즌은 모두 4주 안팎(28 ~ 30일)
console.log(`\n── 2. 시뮬레이션 — 칸 ${SLOTS} · 칸 점수 = 주 수 × ${PER_WEEK} · 하루 상한 ${PTS.dailyCap} (400번 가운데값) ──`);
const f = (d, days) => (d === 999 ? '못 닿음' : `${d}일(${Math.round((d / days) * 100)}%)`);
for (const w of lens) {
  const days = w * 7;
  console.log(`\n[${w}주 = ${days}일 · 칸 ${PER_WEEK * w}점 · 끝 ${PER_WEEK * w * SLOTS}점]  이용자 | 칸 | 17칸(A) 닿는 날 | 20칸 닿는 날`);
  for (const p of PEOPLE) { const s = summarize(p, days); console.log(`  ${p.name} | ${s.slots} | ${f(s.a17, days)} | ${f(s.end, days)}`); }
}
