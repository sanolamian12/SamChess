-- 부하 시험용 DB — Supabase의 auth 가운데 우리 코드가 읽는 칸만
create schema auth;
create table auth.users (id uuid primary key, email text, created_at timestamptz not null default now(), banned_until timestamptz, deleted_at timestamptz, last_sign_in_at timestamptz, raw_app_meta_data jsonb default '{}');
create table auth.sessions (id uuid primary key, user_id uuid references auth.users(id) on delete cascade);
do $$ begin create role anon; create role authenticated; create role service_role; exception when others then null; end $$;
create extension if not exists pg_stat_statements;
