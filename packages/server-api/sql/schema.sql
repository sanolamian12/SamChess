-- 계정 API의 스키마. `psql`이나 Supabase SQL Editor에서 한 번 돌리거나,
-- tools/migrate_db.ts (npm run db:migrate)로 적용한다. 몇 번을 다시 돌려도 안전하다
-- (모두 IF NOT EXISTS / OR REPLACE).
--
-- `profiles.uid`가 `auth.users(id)`를 참조한다 — Supabase Auth가 계정을 지우면
-- `on delete cascade`로 프로필도 함께 지워진다. 정리하는 자리를 둘로 안 만든다.
--
-- PlayerProfile 전체를 `data` 한 칼럼(JSONB)에 담는다 — localStorage.ts가
-- `JSON.stringify(profile)` 한 덩어리를 저장하던 것과 같은 모양이다. 되접기
-- (`migrateProfile`)가 이미 그 모양 위에서 "형식이 바뀌어도 채워 넣는다"를 보장하므로
-- 그대로 재사용된다. 이력(`matches`)을 별도 테이블로 떼는 건 행 크기가 실제로
-- 문제가 될 때 하는 것으로 미룬다.

create table if not exists profiles (
  uid uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- 도시 이름은 계정 사이에 고유하다 (2026-09-19). 랭킹에서 도시 이름이 유일한 공개
-- 식별자인데(이메일은 안 싣는다) 같은 이름이 여럿이면 누가 누군지 가릴 수 없다.
-- **대소문자는 무시한다**(`lower`). 앞뒤 공백·유니코드 꼴은 저장하기 전에 서버가
-- 편다(`normalizeCityName`) — 여기서 `normalize()`를 부르지 않는 것은 인덱스 식이
-- 불변(IMMUTABLE) 함수만 받기 때문이다. 동시에 같은 이름을 골라도 둘 중 하나는
-- 여기서 거절된다 — 서버는 그 오류(23505)를 「이미 있는 이름」(409)으로 돌린다.
-- 겹치는 행이 이미 있으면 이 줄이 실패한다 — 먼저 정리하고 돌린다.
create unique index if not exists profiles_city_name_key on profiles (lower(data->>'cityName'));

-- ★ RLS (2026-10-20). Supabase는 public 스키마의 표를 REST(PostgREST)로 내보내고, 처음 만든 표는
-- anon · authenticated 역할에 읽기 · 쓰기가 다 열려 있다. RLS가 꺼져 있던 동안 **클라이언트 번들에
-- 든 공개 키 하나로 모든 계정의 행을 읽고 고칠 수 있었다** — 서버 소유 필드(`guardServerOwned`)도
-- 금화 경로도 전부 건너뛰는 길이다. 켜고 정책을 두지 않으면 REST로는 한 줄도 안 닿는다.
-- 이 저장소는 REST를 쓰지 않는다 — server-api · 도구는 직접 연결(postgres 역할)이라 RLS를 거치지 않는다.
alter table profiles enable row level security;

-- ── 관리자 (2026-10-20, `packages/server-api/src/admin/`) ──────────────────
--
-- **감사 로그** — 관리자가 계정을 고친 일은 전부 여기 한 줄씩 남는다(누가 · 누구에게 ·
-- 무엇을 · 왜). 계정을 바꾸는 트랜잭션과 **같은 트랜잭션**에서 적는다 — 로그 없이 바뀐
-- 계정도, 바뀌지 않았는데 남은 로그도 없게 한다(`admin/store.ts`의 `mutateWithAudit`).
--
-- `target_uid`에 외래 키를 걸지 않는다 — 계정이 지워져도(`auth.users` cascade) 그 계정에
-- 무엇을 했는지는 남아야 한다. 고객 문의 · 분쟁의 근거가 이 표다.
--
-- `before`/`after`는 프로필 전체가 아니라 **바뀐 최상단 필드만** 담는다(행이 커지지 않게).

create table if not exists admin_audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  admin_uid uuid not null,
  admin_email text not null,
  target_uid uuid,
  action text not null,
  params jsonb not null default '{}'::jsonb,
  reason text not null check (length(btrim(reason)) > 0),
  before jsonb,
  after jsonb
);

-- 누가 **어떤 자격으로**(admin · cs, 2026-10-21c) — 옛 줄은 전부 관리자였다. CS 하루 합계도 이 칸으로 센다(`admin/store.ts`)
alter table admin_audit_log add column if not exists admin_role text not null default 'admin';

create index if not exists admin_audit_log_target_at on admin_audit_log (target_uid, at desc);
create index if not exists admin_audit_log_at on admin_audit_log (at desc);

-- Supabase는 public 스키마의 표를 REST(PostgREST)로 내보낸다. RLS를 켜고 정책을 두지 않으면
-- anon · authenticated 키로는 한 줄도 못 읽는다 — server-api는 직접 연결(postgres 역할)이라 그대로 쓴다
alter table admin_audit_log enable row level security;

-- ── 우편함 (2026-10-21, `packages/meta/src/mail.ts`) ──────────────────────
--
-- **우편 한 통 = 한 줄.** 운영(관리자)만 보낸다 — 유저끼리 글을 주고받는 우편은 없다. 보내는 것은 이 표에 한 줄 적기로
-- 끝나고(수천 계정을 하나씩 안 고친다), 받기는 플레이어가 [받기]를 누를 때 그 계정 행을 잠근 채 한다. 「한 번만」의 고리는
-- 계정의 `mailbox`(서버 소유)다 — 이 표에는 누가 받았는지를 적지 않는다.
--
-- `target_uid`가 비면 **전체**다 — 그때는 **보낸 시각보다 먼저 가입한 계정**(`auth.users.created_at <= sent_at`)에게만
-- 보인다(장애 보상을 나중에 가입한 사람이 못 받게). 외래 키를 걸지 않는다 — 감사 로그처럼, 계정이 지워져도 보낸 기록은 남는다(지운 지 90일까지 — `src/accountErase.ts`).
-- `title` · `body`는 언어별 `{ko, en, …}`(ko는 꼭 있다), `rewards`는 관리자 지급과 같은 모양의 지급 쪽 배열(비면 공지 우편).
-- 기한은 보낸 시각 + 30일 고정(`MAIL_TTL_MS`) — 서버가 `expires_at`을 그 값으로 적는다. `revoked_at`이 있으면 회수된 것이다
-- (목록에서 빠지고 못 받는다. 이미 받은 것은 그대로).

create table if not exists mail (
  id bigserial primary key,
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  target_uid uuid,
  title jsonb not null,
  body jsonb not null,
  rewards jsonb not null default '[]'::jsonb,
  sent_by text not null,
  revoked_at timestamptz,
  check (expires_at > sent_at),
  check (title ? 'ko' and body ? 'ko')
);

create index if not exists mail_target_sent on mail (target_uid, sent_at desc);
create index if not exists mail_expires on mail (expires_at);

-- public 스키마의 새 표는 REST로 열린다 — RLS를 켜고 정책을 두지 않는다(위 두 표와 같다)
alter table mail enable row level security;

-- ── 받은 우편 (2026-11-13, `src/mail.ts`) ─────────────────────────────────────
--
-- 「이 계정이 이 우편을 받았다」의 정본. 예전에는 도시 안(`profiles.data.mailbox`의 `claimed`)에만 있어서 **도시를 지우고 새로 세우면
-- 기한이 남은 우편을 다시 받았다**(우편이 보이는가는 가입 시각 `auth.users.created_at`으로 정해 도시가 바뀌어도 그대로다).
-- 받기와 같은 트랜잭션에서 넣고, 이미 있으면 받기 전체를 되감는다. 우편함의 「받음」 표시는 도시 쪽과 이 표 어느 쪽이든.
create table if not exists mail_claims (
  uid uuid not null references auth.users(id) on delete cascade,
  mail_id bigint not null references mail(id) on delete cascade,
  claimed_at timestamptz not null default now(),
  primary key (uid, mail_id)
);

alter table mail_claims enable row level security;

-- 이 표 전의 받기를 채운다(몇 번 돌려도 같다) — ① 지금 도시에 적힌 것. ② 변화 장부의 짝은 그 표 뒤에(아래 `account_ledger` 절)
insert into mail_claims (uid, mail_id)
  select p.uid, (e->>'id')::bigint from profiles p, jsonb_array_elements(coalesce(p.data->'mailbox', '[]'::jsonb)) e
   where (e->>'claimed')::boolean is true and exists (select 1 from mail m where m.id = (e->>'id')::bigint)
  on conflict do nothing;

-- ── 일별 접속 (2026-10-22) ───────────────────────────────────────────────
--
-- **계정마다 하루(UTC — 2026-12-20, 그전 KST)에 한 줄.** 게임 API가 계정을 읽을 때(`GET /profile`) 그날 첫 번만 넣는다(`src/activity.ts`) — 관리자
-- 대시보드의 「일별 접속자」가 센다. Supabase는 계정마다 마지막 로그인 하나만 남겨 그것만으로는 날마다 셀 수 없었다.
-- 하루 경계는 `gameDay()`(UTC 자정, CS 하루 상한과 같은 날)이고 서버가 적는다. 계정이 지워지면 줄도 함께 지워진다.
-- 보관 기한은 두지 않는다 — 한 줄이 작고(날짜 + uid) 하루에 접속자 수만큼만 는다.

create table if not exists daily_active (
  day date not null,
  uid uuid not null references auth.users(id) on delete cascade,
  primary key (day, uid)
);

create index if not exists daily_active_uid on daily_active (uid);

alter table daily_active enable row level security;

-- ── 수비군 (2026-10-27, `packages/meta/src/garrison.ts` · GDD §8.8) ──────────────────
--
-- **계정마다 한 줄** (2026-12-01 부대 통합 — 그 전에는 모드(3v3 · 5v5)당 한 줄) — 공성전에서 다른 플레이어가 공격해 올 때 성을 지키는 부대의 스냅샷이다.
-- 도시 목록(GDD §8.8 단계 2)이 사람을 가로질러 **도시 레벨 · 전투력으로** 찾아야 해서 `profiles.data` 안이 아니라 표다.
-- 계정을 쓸 때마다 **같은 트랜잭션에서** 다시 낸다(`src/defenses.ts`의 `syncDefenses`, `profileStore.ts`의 `transact`) —
-- 부대는 장수의 「소속」이라 레벨업 · 재설계가 곧바로 수비군을 바꾸기 때문이다. 바뀐 것이 없으면 쓰지 않는다.
-- 「최근에 들어왔는가」는 따로 적지 않는다 — `profiles.updated_at`과 잇는다(쓸 때마다 한 줄 더 쓰지 않게).
-- `snapshot`은 `{ entries, deploy, policy }` — 명단(시각 없는, 매칭과 같은 눈금) · 북군 배치 프리셋(없으면 null) · 방어 AI 방침.

create table if not exists defenses (
  uid uuid primary key references auth.users(id) on delete cascade,
  squad_id text not null,
  squad_name text not null,
  power integer not null,
  city_level integer not null,
  snapshot jsonb not null,
  updated_at timestamptz not null default now()
);

-- 부대 통합 4단계(2026-12-01) — 옛 표의 `mode` 열을 걷고 기본 키를 `uid` 하나로. 두 모드 줄이 다 있던 계정은 최근 것을 남긴다.
-- 다시 돌려도 안전하다(열이 없으면 건너뛴다)
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'defenses' and column_name = 'mode') then
    delete from defenses a using defenses b
     where a.uid = b.uid and (a.updated_at < b.updated_at or (a.updated_at = b.updated_at and a.mode < b.mode));
    alter table defenses drop constraint if exists defenses_pkey;
    alter table defenses drop column mode;
    alter table defenses add primary key (uid);
  end if;
end $$;

create index if not exists defenses_level_power on defenses (city_level, power);

alter table defenses enable row level security;

-- ─────────────────────────────────────────────────────────────────────
-- 방어 기록 (2026-10-27, GDD §8.8 단계 2)
-- ─────────────────────────────────────────────────────────────────────
--
-- 공성전 한 판이 끝날 때마다 **한 줄을 덧붙이기만** 한다 — 방어자의 계정 행을 잡지 않는다(인기 있는 수비군에
-- 정산이 몰려도 행 잠금이 줄 서지 않는다). 방어자에게는 약탈도 보상도 없고, 화면은 이 표로 방어 히스토리와
-- 방어 승률만 보여 준다(단계 5). 랭킹 점수에는 안 들어간다.
-- `winner`는 엔진의 진영이다 — 공격한 쪽이 'P1', 수비군이 'P2', 무승부는 null.
-- `replay`는 `{ entries: {P1, P2}, deploy: {P1, P2}, intents }` — 시드와 함께 그 판을 처음부터 다시 돌릴 수 있다(리플레이, 단계 5).
-- `reason`은 'settled'(끝까지 둔 판) · 'abandoned'(60분 방치 · 관리자 정리 — 공격한 쪽의 패배).
-- 공격한 계정이 지워져도 방어자의 기록은 남는다(`on delete set null`, 도시 이름은 그때의 값을 적어 둔다).

create table if not exists defense_log (
  id bigserial primary key,
  defender_id uuid not null references auth.users(id) on delete cascade,
  attacker_id uuid references auth.users(id) on delete set null,
  attacker_city text not null,
  seed bigint not null,
  winner text check (winner in ('P1', 'P2')),
  reason text not null check (reason in ('settled', 'abandoned')),
  attacker_power integer not null,
  defender_power integer not null,
  defender_squad text not null,
  replay jsonb not null,
  at timestamptz not null default now()
);

create index if not exists defense_log_defender_at on defense_log (defender_id, at desc);
-- 부대 통합 4단계(2026-12-01) — 모드가 없다
alter table defense_log drop column if exists mode;

alter table defense_log enable row level security;

-- ── 접속 상태 (2026-10-28, GDD §8.8 단계 3) ───────────────────────────────────
--
-- **계정마다 한 줄** — 마지막 핑 시각. 화면이 보이는 동안 10초마다(2026-12-01 — 전에는 30초) `POST /presence`가 덮어쓴다(`src/presence.ts`).
-- 마지막 핑이 30초 안이면 「접속 중」이다(`@samchess/meta`의 `isPresent` — 판정은 서버 시계로 JS에서 한다).
-- `profiles` 행에 적지 않는다 — 30초마다 계정 행을 잠그고, `updated_at`(수비군이 최근 들어왔는가)을 흔들기 때문이다.
-- 도시 목록(`/siege/targets`)이 left join해 줄마다 점을 달고, `/siege/match`는 그 순간 접속 중인 도시를 거절한다.

create table if not exists presence (
  uid uuid primary key references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

alter table presence enable row level security;

-- 「전투 중」 (2026-10-28, 단계 4) — 핑이 실어 오는 값(전투 · 튜토리얼 화면). 선전포고를 받지 않는다 · 목록의 주황 점.
-- 클라가 대는 값이지만 자칭해 얻는 것이 거절과 같아 믿는다(GDD §8.8).
alter table presence add column if not exists busy boolean not null default false;

-- 튜토리얼 판 (2026-11-13, 관리자 「전투」 화면) — 핑이 실어 오는 튜토리얼 id와 그 판을 처음 알린 시각. 튜토리얼은 서버에 판이 없어
-- (클라이언트만 돈다) 지금 누가 어느 판을 하는지는 이것뿐이다. 화면을 떠나면 비운다. 관리자 화면만 읽는다.
alter table presence add column if not exists tutorial text;
alter table presence add column if not exists tutorial_at timestamptz;

-- ── 입장 자리 · 대기열 (2026-12-18 기획자, `src/entry.ts` · meta `entry.ts`) ───────────────────────
--
-- 동시 접속이 「붐빈다」 문턱(`game_settings.seat_cap`)에 닿으면 그 뒤에 오는 사람은 줄을 선다. 자리는 `presence.seat_at`(앉은 시각)이고
-- 접속 핑이 `last_seen_at`을 밀어 지킨다 — 핑이 3분 끊기면 앉은 수에서 빠진다. 세는 문장이 1초마다 도므로 앉은 줄에만 색인을 둔다.
alter table presence add column if not exists seat_at timestamptz;
create index if not exists presence_seated on presence (last_seen_at) where seat_at is not null;

-- 줄 — `ticket` 순서가 줄 순서. 기다리는 화면이 5초마다 묻고(`asked_at`을 2초마다 모아 민다), 20초 넘게 안 물은 사람은 줄에서 빠진 것으로 센다.
create table if not exists entry_queue (
  uid uuid primary key references auth.users(id) on delete cascade,
  ticket bigserial not null,
  asked_at timestamptz not null default now()
);
create index if not exists entry_queue_ticket on entry_queue (ticket);
alter table entry_queue enable row level security;

-- ── 게임 설정 (2026-12-18) — 서버를 다시 켜지 않고 관리자가 바꾸는 값. 게임 API가 10초마다 읽는다 ──
-- seat_cap: 입장 문턱(정수, 없으면 문턱 없음). 바꾸는 길은 관리자 「시스템」 하나 — 감사 로그와 같은 트랜잭션(`admin/system.ts`).
create table if not exists game_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table game_settings enable row level security;

-- ── 서버가 멈춘 구간 — 점검 예약 (2026-12-18 기획자, `src/maintenance.ts` · meta `maintenance.ts`) ─────────────
-- 한 줄이 한 구간. 점검은 시작 30분 전부터 새 판을 막고, 시작 때 진행 중이던 판은 계정을 읽는 순간 무효 + 환불로 정산된다
-- (그 판의 시작과 정산 사이에 구간이 끼었나로 본다 — 그래서 시작한 줄은 지우지 않는다). 넣고 지우는 길은 관리자 「시스템 · 점검」(감사 로그).
-- `crash`는 미리 알리지 못한 재시작 — 게임 API가 「살아 있음」(`server_beats`)이 5분 넘게 끊긴 것을 보고 적는다(2026-12-18 기획자).
create table if not exists outages (
  id bigserial primary key,
  kind text not null check (kind in ('maintenance', 'crash')),
  start_at timestamptz not null,
  end_at timestamptz not null check (end_at > start_at),
  note text not null default '',
  created_at timestamptz not null default now()
);
alter table outages enable row level security;

-- 서버의 「살아 있음」 (2026-12-18 기획자, `src/heartbeat.ts`) — 게임 API가 10초마다 적는다. 마지막 기록과 지금 사이가 5분을 넘으면
-- 그 사이를 `outages`의 `crash`로 적어, 그동안 진행 중이던 판을 점검처럼 무효 + 환불한다. 게임 API가 여럿이어도 한 줄이다 — 하나라도 살아 있으면 끊긴 게 아니다.
create table if not exists server_beats (
  name text primary key,
  beat_at timestamptz not null
);
alter table server_beats enable row level security;

-- ── 선전포고 (2026-10-28, GDD §8.8 단계 4) ─────────────────────────────────────
--
-- **한 장 = 한 줄.** 걸음(`status`)과 걸음마다의 시각만 적고, 시간으로 넘어가는 만료는 읽을 때 낸다(`@samchess/meta`의 `warStatusAt`).
-- 서로에게 보여 주는 부대(`data` — 도시 · 부대 이름 · 전투력 · 명단)는 서버가 계정의 부대 id에서 낸다(`src/war.ts`).
-- 방이 열리면 `started`가 되고 그다음은 온라인 대전 그대로다. 같은 상대에게 거절 · 취소 · 만료 뒤 5분은 다시 못 건다.

create table if not exists wars (
  id uuid primary key default gen_random_uuid(),
  attacker uuid not null references auth.users(id) on delete cascade,
  defender uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('sent', 'delivered', 'accepted', 'started', 'declined', 'cancelled', 'expired')),
  data jsonb not null,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  accepted_at timestamptz,
  ended_at timestamptz
);

create index if not exists wars_attacker_at on wars (attacker, created_at desc);
create index if not exists wars_defender_at on wars (defender, created_at desc);

-- 부대 통합 4단계(2026-12-01) — 모드가 없고, 받는 쪽의 [응전] → 건 쪽의 [수락] 걸음(`replied`)을 걷었다(받는 쪽 [수락] 하나)
alter table wars drop column if exists mode;
alter table wars drop column if exists replied_at;
update wars set status = 'expired', ended_at = coalesce(ended_at, created_at) where status = 'replied';
alter table wars drop constraint if exists wars_status_check;
alter table wars add constraint wars_status_check
  check (status in ('sent', 'delivered', 'accepted', 'started', 'declined', 'cancelled', 'expired'));

alter table wars enable row level security;

-- 선전포고 방의 참가비 (2026-12-18 기획자, `src/warFees.ts`) — 방이 아이템 · 참가비를 뺄 때 진영마다 한 줄, 정산 · 환불 때 `settled_at`.
-- 대전 서버가 갑자기 죽으면 방이 메모리와 함께 사라진다 — 다시 뜰 때 `settled_at`이 없는 줄을 찾아 그 진영에 참가비 · 아이템을 돌려준다.
create table if not exists war_fees (
  war_id uuid not null references wars(id) on delete cascade,
  side text not null check (side in ('P1', 'P2')),
  uid uuid not null references auth.users(id) on delete cascade,
  officers jsonb not null,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  how text check (how in ('result', 'refund', 'orphan', 'end')),
  primary key (war_id, side)
);
create index if not exists war_fees_open on war_fees (created_at) where settled_at is null;
alter table war_fees enable row level security;

-- 방어 기록 화면 (2026-10-28, GDD §8.8 단계 5) — 리플레이를 지금의 엔진으로 다시 둘 수 있는가(`@samchess/rules`의 `REPLAY_VERSION`,
-- 다르면 결과만) · 방어자가 목록을 연 시각(안 본 판 = 들어올 때 팝업 · 대자보 표지). 옛 줄은 둘 다 `null` — 결과만 · 안 본 판.
alter table defense_log add column if not exists rules_version text;
alter table defense_log add column if not exists seen_at timestamptz;

-- 공성전 격차 완화 (2026-12-25, 수익 모델 결정 20) — 같은 공격자 → 같은 도시는 하루(UTC) 한 번: 도시 목록 · `/siege/match`가 (공격자, 오늘)로 센다.
-- `rewarded_at`은 막아 낸 판의 군량 우편을 보낸 시각(`src/siegeHeldMail.ts`) — 비어 있는 줄만 세고 같은 트랜잭션에서 적어 두 번 안 나간다.
create index if not exists defense_log_attacker_at on defense_log (attacker_id, at desc);
alter table defense_log add column if not exists rewarded_at timestamptz;

-- 수성 상은 공격대 4명 이상을 막아 냈을 때만 (2026-12-25 결정 33, `src/siegeHeldMail.ts`) — 공격대 인원. 새 줄은 공격자 정산 · 방치 감지가
-- 함께 적고(`siege.ts`의 `logDefense` 하나), 옛 줄은 리플레이의 공격 명단(`replay.entries.P1`)에서 채운다 — 빈 칸으로 남겨 상에서 조용히 빼지 않는다.
-- 명단이 없는 줄(있을 수 없지만)은 0 — 상을 안 받는다. 채운 뒤에는 비지 않게 not null
alter table defense_log add column if not exists attacker_size smallint;
update defense_log set attacker_size = coalesce(jsonb_array_length(replay->'entries'->'P1'), 0) where attacker_size is null;
alter table defense_log alter column attacker_size set not null;

-- ── 옛 전장의 순위 (2026-12-28, `src/ruins.ts`) ─────────────────────────────────
--
-- 전장마다 계정당 최고점 한 줄. 정산이 최고점을 넘은 같은 트랜잭션에서 적는다. 계정에도 같은 값이 있다(`jungwon.ruins`) — 여기는 줄 세우는 자리다.

create table if not exists ruins_scores (
  uid uuid not null references auth.users(id) on delete cascade,
  stage text not null,
  score integer not null,
  officer text not null,
  level smallint not null,
  at timestamptz not null default now(),
  primary key (uid, stage)
);
create index if not exists ruins_scores_rank on ruins_scores (stage, score desc, at);

alter table ruins_scores enable row level security;

-- ── 배수진의 순위 (2026-12-28, `src/waves.ts`) ──────────────────────────────────
--
-- 달마다(UTC `YYYY-MM`) 계정당 가장 나은 기록 한 줄. 넘긴 Wave가 많은 쪽, 같으면 시간(100 = 하루)이 짧은 쪽이 앞이다. 지난 달의 줄도 지우지 않는다.

create table if not exists waves_scores (
  month text not null,
  uid uuid not null references auth.users(id) on delete cascade,
  waves smallint not null,
  time integer not null,
  at timestamptz not null default now(),
  primary key (month, uid)
);
create index if not exists waves_scores_rank on waves_scores (month, waves desc, time, at);

alter table waves_scores enable row level security;

-- 비무대(2026-12-28, `src/arena.ts`) — 싸우는 중인 판이 남은 계정. 대전 서버가 켤 때 사라진 방의 군량 · 아이템을 돌려주려고 찾는다
create index if not exists profiles_arena_open on profiles (uid) where data->'jungwon' ? 'arena';

-- ── 변화 장부 · 거절 기록 (2026-11-12, 이상 징후 감시 — history/2026-11-12_이상징후_설계.md) ─────────────
--
-- 계정을 쓰는 자리(`profileStore.ts`의 `transact()`)가 **같은 트랜잭션에서** 한 줄씩 남긴다(`src/ledger.ts`) — 감시하는 값
-- (금화 · 군량 · 자재 · 카드 · 풀 · 레벨 · 건물 · 아이템 · 병기 · 컬렉션)이 바뀐 쓰기만. `source`는 라우트(`POST /mail/:id/claim`)이고
-- 요청 밖이면 'tool'. `phase`는 'sync'(읽는 순간의 서버 시계 정산) · 'action'(그 요청이 한 일) · 'create'(새 계정) ·
-- 'baseline'(점검이 「지금 값」을 기준으로 적은 줄 — 장부가 생기기 전 계정 · 장부 밖 변화를 알린 뒤).
-- `delta`는 바뀐 만큼(`{"gold": 300, "cards.jo-un": 2}`), `after`는 쓴 뒤의 감시 값 전부 — 장부 밖에서 바뀐 것(DB 직접 수정)을 찾는 기준.
-- `unexpected`는 쓰는 순간의 판정 — 그 길로는 늘 수 없는 묶음(`["gold"]`), 새 계정이면 시작 꾸러미와 다른 칸, 정상이면 null.
-- 거절은 정상 클라이언트로는 거의 안 나오는 코드만(`@samchess/meta`의 `REJECT_WATCH`). 둘 다 90일 보관(점검이 지운다 —
-- 계정마다 마지막 장부 줄은 남긴다, 장부 밖 변화의 기준이라서).

create table if not exists account_ledger (
  id bigserial primary key,
  at timestamptz not null default now(),
  uid uuid not null references auth.users(id) on delete cascade,
  source text not null,
  phase text not null check (phase in ('sync', 'action', 'create', 'baseline', 'delete')),
  delta jsonb not null,
  after jsonb not null,
  unexpected text[]
);

create index if not exists account_ledger_uid_id on account_ledger (uid, id desc);
create index if not exists account_ledger_at on account_ledger (at);
create index if not exists account_ledger_unexpected on account_ledger (id) where unexpected is not null;

alter table account_ledger enable row level security;

-- 도시 삭제의 줄(2026-11-13) — `delete`는 도시를 지운 그 트랜잭션이 적는다(`src/ledger.ts`의 `writeDeleteLine`). 바뀐 만큼은 지운 도시의 값 전부(음수),
-- `note`에 옛 도시 이름 · 레벨 — 장부의 값은 숫자뿐이라 이름은 여기 말고 남을 데가 없다. 다른 줄은 `note`가 비어 있다
alter table account_ledger add column if not exists note jsonb;
alter table account_ledger drop constraint if exists account_ledger_phase_check;
alter table account_ledger add constraint account_ledger_phase_check
  check (phase in ('sync', 'action', 'create', 'baseline', 'delete'));

-- 받은 우편(`mail_claims`, 위)의 채움 ② — 변화 장부의 짝 `mail:{id}`(2026-11-12부터). 이미 지운 도시의 받기까지 덮는다
-- 아래에서 쓰는 `ref` 칸을 먼저 만든다 — 칸을 만드는 절이 뒤에 있어 빈 DB에서는 여기서 멈췄다(2026-12-17 부하 시험이 찾음)
alter table account_ledger add column if not exists ref text;
insert into mail_claims (uid, mail_id)
  select distinct l.uid, substr(l.ref, 6)::bigint from account_ledger l
   where l.ref like 'mail:%' and exists (select 1 from mail m where m.id = substr(l.ref, 6)::bigint)
  on conflict do nothing;

create table if not exists account_rejects (
  id bigserial primary key,
  at timestamptz not null default now(),
  uid uuid not null references auth.users(id) on delete cascade,
  source text not null,
  code text not null
);

create index if not exists account_rejects_at on account_rejects (at);

alter table account_rejects enable row level security;

-- ── 이상 징후 · 점검 기록 (2026-11-12) ─────────────────────────────────────
--
-- 1시간마다 점검(`src/anomaly.ts`의 `scanAnomalies`)이 장부 · 거절 · 계정을 보고 **징후 한 줄**을 올린다. 관리자가 보고 처리한다 —
-- 자동 정지 · 회수는 없다. `kind`: 'source'(그 길로는 늘 수 없는 값이 늘었다) · 'create'(새 계정이 시작 꾸러미와 다르다) ·
-- 'dev'(운영에서 개발용 지급) · 'outside'(장부 밖에서 바뀌었다 — DB 직접 수정 등) · 'invariant'(있을 수 없는 상태) · 'reject'(수상한 거절).
-- `key`는 무엇이(`gold` · `growth:level.jo-un` · `ai.revealByServer`) — **같은 계정 · 종류 · 무엇이 열려 있으면 새 줄을 안 만들고**
-- `last_seen` · `hits`만 민다(목록이 같은 일로 넘치지 않게). 처리는 'ok'(정상으로 판정) · 'fixed'(조치함), 사유 필수 · 감사 로그.

create table if not exists anomalies (
  id bigserial primary key,
  uid uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('source', 'create', 'dev', 'outside', 'invariant', 'reject')),
  key text not null,
  detail jsonb not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  hits integer not null default 1,
  status text not null default 'open' check (status in ('open', 'ok', 'fixed')),
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  reason text
);

create unique index if not exists anomalies_open_key on anomalies (uid, kind, key) where status = 'open';
create index if not exists anomalies_status_seen on anomalies (status, last_seen desc);

alter table anomalies enable row level security;

-- 징후 종류가 늘면 제약도 바꾼다 — `create table if not exists`는 이미 있는 표의 check를 안 고친다
alter table anomalies drop constraint if exists anomalies_kind_check;
alter table anomalies add constraint anomalies_kind_check
  check (kind in ('source', 'create', 'dev', 'outside', 'invariant', 'reject', 'market', 'grant', 'dispute'));

-- ── 시장 아이템 낱개 추적표 (2026-11-12, `src/marketItems.ts`) ─────────────────────────────
--
-- 게임은 시장 아이템을 종류마다 개수로만 센다. 관리자가 「산 것 · 쓴 것 · 낸 금화」를 낱개로 맞춰 보려고 계정을 쓰는 트랜잭션이
-- 쓰기 전 · 후를 견주어 여기 적는다(게임은 안 읽는다). `unit`은 `{아이템 id}#{번호}`(계정 안에서 고유, 번호는 다시 안 쓴다).
-- `origin`: 'buy' · 'admin' · 'mail' · 'dev' · 'baseline'(추적표 전부터 있던 것) · 'outside'(장부 밖) · 'other'(그 밖의 길) · 'none'(낱개 없이 사용).
-- 구매면 `gold_before` → `gold_after`가 그 낱개를 산 순간의 금화다(장바구니는 차례로 뺀다). `status`: 'held' → 'inPlay'(판에 나감,
-- `used_*`) → 'used'(굳음) | 'held'(판이 무름) · 'removed'(컬렉션 등록 · 관리자 회수). `flag`가 있으면 이상 징후 'market'도 함께 열렸다.
create table if not exists market_items (
  uid uuid not null references auth.users(id) on delete cascade,
  unit text not null,
  item text not null,
  seq integer not null,
  origin text not null,
  route text not null,
  got_at timestamptz not null default now(),
  bought_at timestamptz,
  gold_before integer,
  gold_after integer,
  price integer,
  holder text,
  handed_at timestamptz,
  status text not null check (status in ('held', 'inPlay', 'used', 'removed')),
  used_at timestamptz,
  used_by text,
  used_battle text,
  used_route text,
  ended_at timestamptz,
  end_route text,
  flag text,
  primary key (uid, unit)
);

create index if not exists market_items_live on market_items (uid) where status in ('held', 'inPlay');

-- ── 지급 대조 (2026-11-12) ─────────────────────────────────────────────
-- 관리자 지급 · 우편 받기가 **무엇의 짝인가**: `audit:{감사 로그 id}` · `mail:{우편 id}`. 관리자 지급은 감사 로그를 적는 자리가
-- 같은 트랜잭션의 줄(`at = now()`)에 붙이고(`admin/store.ts`의 `linkAudit`), 우편은 요청 맥락이 적는다. 점검이 약속한 양과 견준다(징후 'grant').
alter table account_ledger add column if not exists ref text;
alter table market_items add column if not exists ref text;
create index if not exists account_ledger_ref on account_ledger (ref) where ref is not null;
-- 이 칸이 생기기 전의 관리자 지급도 잇는다 — 감사 로그와 장부 줄은 같은 트랜잭션이라 시각이 같다(몇 번을 돌려도 같다)
update account_ledger l set ref = 'audit:' || a.id from admin_audit_log a
 where l.ref is null and l.phase = 'action' and l.source = 'POST /admin/users/:uid/adjust' and a.target_uid = l.uid and a.at = l.at
   and a.action like 'adjust.%';
update market_items m set ref = 'audit:' || a.id from admin_audit_log a
 where m.ref is null and m.origin = 'admin' and a.target_uid = m.uid and a.at = m.got_at and a.action like 'adjust.%';

alter table market_items enable row level security;

-- 점검 한 번 = 한 줄. 다음 점검은 지난 점검이 본 장부 · 거절 번호 뒤만 본다.
create table if not exists anomaly_scans (
  id bigserial primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ledger_to bigint not null default 0,
  rejects_to bigint not null default 0,
  accounts integer not null default 0,
  found integer not null default 0,
  error text
);

-- 지급 대조가 어디까지 봤나(2026-11-12) — 표를 만든 뒤에 있어야 빈 DB에서 선다
alter table anomaly_scans add column if not exists audit_to bigint not null default 0;
alter table anomaly_scans enable row level security;

-- 이상 징후 점검을 나눠 읽는다(2026-12-18, `src/anomaly.ts`) — 「지난 점검 뒤에 바뀐 계정」 + 차례로 도는 몫. 그 몫이 어디까지 갔나
alter table anomaly_scans add column if not exists sweep_to uuid;
-- 「바뀐 계정」은 `profiles.updated_at`으로 고른다 — 서버의 쓰기는 늘 밀지만 **DB를 손으로 고친 것**(장부 밖 변화, 점검이 찾는 바로 그것)도
-- 밀어야 해서 트리거로 둔다. `data`가 그대로면 안 민다
create or replace function profiles_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.data is distinct from old.data then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists profiles_touch on profiles;
create trigger profiles_touch before update on profiles for each row execute function profiles_touch();

-- ─────────────────────────────────────────────────────────────────────
-- 260명 달성의 순번 (2026-11-12, `meta/src/milestone.ts` · `src/milestones.ts`)
-- ─────────────────────────────────────────────────────────────────────
--
-- 원래 장수 260명을 모두 거느린 계정이 **닿은 차례대로** 한 줄. 앞선 100명(`FAN_OFFICER_SEATS`)이 공식 홈페이지에서
-- 팬 장수를 신청할 수 있다. 계정을 쓰는 트랜잭션이 잠금을 쥐고 「가장 큰 순번 + 1」을 넣고, 같은 값을 계정(`milestones`)에 적는다.
-- 계정이 지워져도 순번은 남는다(`on delete set null`) — 뒷사람이 앞으로 당겨지지 않는다. 도시 이름은 그때의 값이다.

create table if not exists roster_milestones (
  seat integer primary key,
  uid uuid unique references auth.users(id) on delete set null,
  city_name text not null,
  achieved_at timestamptz not null
);

alter table roster_milestones enable row level security;

-- ─────────────────────────────────────────────────────────────────────
-- 공격대 전투력 (2026-12-17, `src/attackPower.ts`)
-- ─────────────────────────────────────────────────────────────────────
--
-- **계정마다 한 줄 — 숫자 하나.** 야전 목록(`GET /war/targets`)이 접속자 중 전투력이 가까운 사람을 고르는 데 쓴다. 그전에는 접속자 전원의
-- `profiles.data`를 읽어 매번 다시 셌다. 계정을 쓰는 트랜잭션이 함께 맞추고(`profileStore.ts`), 공격대가 성립하지 않으면 줄이 없다.
-- 화면에 보이는 값은 이것이 아니라 계정에서 그 순간 다시 낸 것이다 — 여기는 **고르는 차례**만 정한다.
-- 도시를 지우면(`profiles`) 함께 지워진다. 이 표 전의 계정 · 전투력 계수가 바뀐 뒤는 `npm run db:migrate`가 채운다.

create table if not exists attack_power (
  uid uuid primary key references profiles(uid) on delete cascade,
  power integer not null
);

alter table attack_power enable row level security;

-- ─────────────────────────────────────────────────────────────────────
-- 순위 점수 (2026-12-17, `src/rankScores.ts`)
-- ─────────────────────────────────────────────────────────────────────
--
-- **계정마다 한 줄** — 전투 · 도시화 · 컬렉션 랭킹의 점수와 줄에 보이는 값. 랭킹(`GET /ranking`)과 공성전 도시 목록의 도시 이름 · 점수가
-- 이것을 읽는다. 그전에는 모든 계정의 `profiles.data`를 읽어 매번 다시 셌고 2,000명에서 잘렸다. 계정을 쓰는 트랜잭션이 함께 맞춘다.
-- 줄 세우기는 이 좁은 표를 한 번 훑어 정렬한다 — 1만 줄이 몇십 ms라 인덱스를 안 둔다(잰 값은 history/2026-12-17e).
-- 숫자는 전부 `double precision`이다 — 소수가 섞여 들어와도 계정 쓰기가 실패하지 않는다.
-- 이 표 전의 계정 · 점수 공식이 바뀐 뒤는 `npm run db:migrate`가 채운다.

create table if not exists rank_scores (
  uid uuid primary key references profiles(uid) on delete cascade,
  city_name text not null,
  points double precision not null,
  plays double precision not null,
  wins double precision not null,
  draws double precision not null,
  losses double precision not null,
  kills double precision not null,
  city_total double precision not null,
  city_level double precision not null,
  officers double precision not null,
  maturity double precision not null,
  clx_points double precision not null,
  clx_done double precision not null,
  clx_cards double precision not null,
  clx_items double precision not null,
  clx_at double precision not null
);

alter table rank_scores enable row level security;

-- ─────────────────────────────────────────────────────────────────────
-- 싸우는 판의 기록 (2026-12-17, `src/fightLog.ts`)
-- ─────────────────────────────────────────────────────────────────────
--
-- AI 대전 · 공성전(`ai`) · 도적떼(`raid`)에서 사람이 낸 의도를 싸우는 동안만 여기 쌓는다. 그전에는 `profiles.data` 안에 덧붙여
-- 한 수마다 계정을 통째로 읽고 썼다. 판이 있는지는 계정이 정하고, 끝나면(정산 · 60분 방치) 계정을 쓰는 트랜잭션이 줄을 지운다.
-- `setup`은 판을 다시 돌려 볼 값(명단 · 시드 · 배치), `key`는 「시드-시작 시각」 — 계정의 판과 다르면 지난 판의 줄이라 안 쓴다.
-- 도시를 지우면(`profiles`) 함께 지워진다.

create table if not exists fight_log (
  uid uuid not null references profiles(uid) on delete cascade,
  kind text not null check (kind in ('ai', 'raid')),
  key text not null,
  setup jsonb not null,
  intents jsonb not null,
  primary key (uid, kind)
);

alter table fight_log enable row level security;

-- ── 지운 계정의 기록 사본 (2027-01-02, `src/erasedRecords.ts`) ─────────────────
--
-- 계정을 지울 때 cascade로 사라지는 줄들(방어 기록 · 옛 전장 점수 · 장부 …)을 지우기 직전에 담는다 — 90일 안에 되살리려고. 한 줄 = 삭제 한 번,
-- `records`는 `{표 이름: [줄 …]}`. 90일 뒤 `purgeErasedCopies`가 지운다. 이 표가 없으면 계정 삭제가 실패한다.

create table if not exists erased_records (
  audit_id bigint primary key references admin_audit_log(id) on delete cascade,
  records jsonb not null
);

alter table erased_records enable row level security;

-- ─────────────────────────────────────────────────────────────────────
-- 결제 주문 · 결제사 사건 (2026-12-20, `src/pay/`, 설계 `Design/결제연동_설계안.html` §5)
-- ─────────────────────────────────────────────────────────────────────
--
-- **주문 한 줄 = 결제 한 번.** 금액은 서버가 상품 표(meta `payment.ts`)에서 정해 적는다 — 화면이 보낸 금액은 안 믿는다.
-- 상태는 created → granted(금화 지급과 **한 트랜잭션** — `pay/grant.ts`) · failed(결제창 만료 · 실패) · refunded(뒤 단계).
-- **두 번 지급은 DB가 막는다** — 지급은 `status in ('created','failed')`인 줄만 바꾸는 조건부 갱신이고 0줄이면 금화까지 되감는다.
-- 한 결제사 증표(Stripe Checkout 세션)는 한 주문에만 — `(provider, provider_tx_id)` 고유.
-- 결제한 계정을 지워도 주문은 남는다(세무 · 분쟁) — `auth.users`에 걸지 않는다.

create table if not exists payment_orders (
  order_id text primary key,
  uid uuid not null,
  product_id text not null,
  kind text not null check (kind in ('gold', 'stipend', 'starter', 'pass', 'skin')),
  gold integer not null,
  currency text not null,
  amount bigint not null,
  krw bigint,
  provider text not null,
  provider_tx_id text,
  status text not null check (status in ('created', 'granted', 'refunded', 'failed')),
  fail_code text,
  test boolean not null,
  created_at timestamptz not null default now(),
  granted_at timestamptz,
  refunded_at timestamptz,
  refunded_krw bigint
);

-- 정산 통화 AUD (2026-12-20, 수익 모델 결정 22) — 결제사가 결제 순간 환율로 우리 계좌 통화로 바꾼 금액(센트)을 적어 고정한다.
-- 옛 `krw` · `refunded_krw` 칸은 남겨 둔다(원화 기준이던 동안의 주문 — 개발 DB뿐, 아무도 안 읽는다)
alter table payment_orders add column if not exists aud bigint;
alter table payment_orders add column if not exists refunded_aud bigint;
-- 그 결제의 환율(결제 통화 1 = AUD 몇) — Stripe 잔액 거래의 `exchange_rate`. 같은 통화(AUD 결제)면 비어 있다
alter table payment_orders add column if not exists fx_rate double precision;
-- 스타트업 패키지는 묶음마다 계정당 한 번(2026-12-27) — 본체는 계정의 `packs`를 행 잠금 안에서 보고, 이 인덱스는 그 밑의 받침이다.
-- 옛 `payment_orders_starter_once`(명장 초빙 — 계정당 하나)가 남아 있으면 둘째 패키지의 지급이 굴러 떨어진다
drop index if exists payment_orders_starter_once;
create unique index if not exists payment_orders_pack_once on payment_orders (uid, product_id) where kind = 'starter' and status = 'granted';

create unique index if not exists payment_orders_tx on payment_orders (provider, provider_tx_id);
create index if not exists payment_orders_uid on payment_orders (uid, created_at desc);
create index if not exists payment_orders_open on payment_orders (status, created_at) where status = 'created';

alter table payment_orders enable row level security;

-- 결제사가 보낸 것(웹훅) · 우리가 물은 것(확정)의 기록 — 덧붙이기만. 같은 웹훅 사건은 한 번만 처리한다(`event_id` 고유).
-- 「돈은 나갔는데 금화가 없다」를 관리자가 찾는 자리다.

create table if not exists payment_events (
  id bigserial primary key,
  at timestamptz not null default now(),
  provider text not null,
  event_id text,
  order_id text references payment_orders(order_id),
  kind text not null,
  body jsonb not null,
  outcome text
);

create unique index if not exists payment_events_dedupe on payment_events (provider, event_id) where event_id is not null;
create index if not exists payment_events_order on payment_events (order_id, at desc);

alter table payment_events enable row level security;

-- ─────────────────────────────────────────────────────────────────────
-- 결제 둘레 — 환불 · 지불 거절 · 동의 (2027-01-02, 수익 모델 ③-3, `src/pay/reverse.ts` · `src/consent.ts`)
-- ─────────────────────────────────────────────────────────────────────
--
-- `given` — 지급이 실제로 준 것(meta `Given`), `taken` — 거둔 것(meta `Taken`, 지불 거절에서 이기면 이만큼 돌려준다).
-- `payment_id` — Stripe의 PaymentIntent(`pi_…`). 환불 · 지불 거절 사건은 Checkout 세션이 아니라 이것을 가리킨다.
-- `refund_mode` — 누가 왜: 'unused'(안 쓴 만큼, 14일이 지난 것이면 `refund_cause`) · 'exception'(약관의 예외 넷, `refund_cause`) · 비면 강제로 돌아간 것 —
-- 그때 `refund_cause`는 'provider'(결제사가 스스로 환불) · 'dispute'(지불 거절).
-- `refunded_amount` — 결제사가 말한 환불 합(결제 통화). 결제사가 일부만 돌려준 것이면 상품은 그대로 둔다.
-- `consent_at` · `consent_version` — 구매 확인창에서 동의한 때와 글의 버전(meta `LEGAL_VERSIONS.purchase`).
alter table payment_orders add column if not exists payment_id text;
alter table payment_orders add column if not exists given jsonb;
alter table payment_orders add column if not exists taken jsonb;
alter table payment_orders add column if not exists refund_mode text check (refund_mode in ('unused', 'exception'));
alter table payment_orders add column if not exists refund_cause text;
alter table payment_orders add column if not exists refund_requested_at timestamptz;
alter table payment_orders add column if not exists refunded_amount bigint;
-- 관리자가 안 쓴 만큼만 돌려준 몫(0 ~ 1) — 비면 전부
alter table payment_orders add column if not exists refund_share double precision;
alter table payment_orders add column if not exists consent_at timestamptz;
alter table payment_orders add column if not exists consent_version text;
create index if not exists payment_orders_payment on payment_orders (provider, payment_id) where payment_id is not null;
create index if not exists payment_orders_recent on payment_orders (created_at desc);

-- 지불 거절 한 줄 = 카드사에 청한 취소 하나. `state`는 meta `disputeState`. 계정을 지워도 남는다(주문과 같다).
-- `forgiven_at` — 관리자가 결제 막힘을 풀 때 그때까지의 것을 세지 않게 한다(사유는 감사 로그)
create table if not exists payment_disputes (
  provider text not null,
  dispute_id text not null,
  order_id text not null references payment_orders(order_id),
  uid uuid not null,
  status text not null,
  state text not null check (state in ('none', 'open', 'won', 'lost')),
  amount bigint not null,
  currency text not null,
  opened_at timestamptz not null,
  updated_at timestamptz not null default now(),
  forgiven_at timestamptz,
  primary key (provider, dispute_id)
);
-- 정당한 까닭이 있었나 — 관리자가 건마다(`src/pay/disputes.ts`). `judged_at`은 「없다」고 알린 때이기도 하다(14일 뒤부터 빚을 남길 수 있다)
alter table payment_disputes add column if not exists verdict text check (verdict in ('justified', 'unjustified'));
alter table payment_disputes add column if not exists judged_at timestamptz;
create index if not exists payment_disputes_uid on payment_disputes (uid);
alter table payment_disputes enable row level security;

-- 놓친 웹훅 맞추기의 기록(`src/pay/reconcile.ts`) — 관리자 「결제」가 마지막 실행 · 실패를 본다
create table if not exists pay_reconcile_runs (
  id bigserial primary key,
  at timestamptz not null default now(),
  ok boolean not null,
  asked integer not null,
  changed integer not null,
  failed integer not null,
  error text
);
alter table pay_reconcile_runs enable row level security;

-- 약관 · 개인정보 · 나이 확인에 동의한 기록 — 동의할 때마다 한 줄. 도시가 없어도(가입 직후) 적히므로 계정 본문에 두지 않는다
create table if not exists account_consents (
  id bigserial primary key,
  uid uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now(),
  terms text not null,
  privacy text not null,
  min_age integer not null
);
create index if not exists account_consents_uid on account_consents (uid, id desc);
alter table account_consents enable row level security;
