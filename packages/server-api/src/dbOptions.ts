/**
 * DB 풀의 값 (2026-12-17) — 연결 몇 개, 무엇을 얼마나 기다리나. `db.ts`와 따로 둔 까닭은 `checkout.ts`와 같다(회귀가 환경 변수 없이 부른다).
 *
 * **연결 수를 크게 잡아도 빨라지지 않는다.** Supabase의 풀러가 뒤에서 여는 진짜 연결은 요금제의 Pool Size까지다 — Micro ~ Medium 15, Large · XL 20
 * (공식 표). 개발 DB에 40개를 열어 동시에 물어도 16개씩만 돌았다(2026-12-17 실측). 그래서 **같은 DB에 붙는 프로세스들의 합이 Pool Size를
 * 넘지 않게** 둔다. 서버와 DB가 같은 리전이면 질의 하나가 몇 ms라 10개로 초당 수천 번이 돈다 — 모자라면 관리자 「시스템」에 「대기」가 보인다.
 *
 * **기다림에는 끝이 있다.** pg의 기본은 「영원히」다 — DB가 느려지면 요청이 끝없이 쌓여 서버가 말없이 멈춘 것처럼 보인다.
 * DB 쪽 제한은 **연결 설정으로 걸리지 않는다** — 풀러(6543)가 시작 매개변수를 조용히 버린다(실측: 1.5초를 걸고 4초짜리가 그대로 돌았다).
 * 그래서 트랜잭션을 여는 문장에 함께 싣는다(`BEGIN`, 왕복이 안 는다).
 */
import { readFileSync } from 'node:fs';
import type { PoolConfig } from 'pg';

type Env = Record<string, string | undefined>;

/** `SAMCHESS_DB_POOL`을 비우면 이 수 — 가장 작은 요금제(Pool Size 15)에서 관리자 API 몫을 남긴다 */
export const DB_POOL_DEFAULT = 10;

/** 트랜잭션 안의 한 문장이 이보다 오래면 DB가 끊는다 — 남이 쥔 행 잠금을 기다리는 것도 센다 */
const TX_STATEMENT_S = 15;
/** 트랜잭션을 연 채 이만큼 말이 없으면 DB가 되감는다 — 서버가 도중에 사라져도 계정 행 잠금이 안 남는다 */
const TX_IDLE_S = 15;

/**
 * Supabase의 루트 인증서(공개 파일, 2031-04-26까지) — 대시보드 Database Settings → SSL Configuration이 주는 것과 같다.
 * 개발 · 운영 프로젝트가 같은 것을 쓴다. Supabase가 바꾸면 **모든 DB 연결이 멈추므로** 그 전에 이 파일을 갈아 끼운다.
 */
const ROOT_CA = new URL('../certs/supabase-root-2021.crt', import.meta.url);

/**
 * DB에 붙는 값 — **붙는 자리는 전부 이것을 지난다**(서버 · 도구). 암호화만 하고 상대를 안 보면 가운데 선 누군가가 DB인 척할 수 있다 —
 * 서버가 Supabase와 다른 회사에 서면 공개 인터넷을 지난다. 인증서 · 주소가 안 맞으면 비밀번호를 보내기 전에 끊는다.
 */
export function dbConnection(url: string): PoolConfig {
  // 주소에 붙은 sslmode는 아래 ssl을 조용히 이긴다(pg) — `no-verify` 하나로 확인이 꺼진다
  const bad = [...new URL(url).searchParams.keys()].filter((k) => k.startsWith('ssl'));
  if (bad.length) throw new Error(`SUPABASE_DB_URL에 ${bad.join(', ')}를 붙이지 않는다 — 인증서 확인이 꺼질 수 있다`);
  return { connectionString: url, ssl: { ca: readFileSync(ROOT_CA, 'utf8'), rejectUnauthorized: true } };
}

export function poolOptions(env: Env): PoolConfig {
  const raw = env['SAMCHESS_DB_POOL'];
  const max = raw ? Number(raw) : DB_POOL_DEFAULT;
  // 오타를 기본값으로 넘기지 않는다 — 「늘렸는데 안 늘었다」를 아무도 못 알아챈다
  if (!Number.isInteger(max) || max < 1 || max > 200) throw new Error(`SAMCHESS_DB_POOL=${raw} — 1 ~ 200의 정수만 된다`);
  return {
    max,
    /** 빈 연결을 기다리는 끝(새로 여는 시간 포함) — 넘으면 503 */
    connectionTimeoutMillis: 10_000,
    /** 답을 기다리는 끝 — DB의 제한보다 길다. 여기 걸리면 연결 자체가 죽은 것이라 버린다(`checkout.ts`) */
    query_timeout: 30_000,
    /** 쉬는 연결을 1분 둔다(기본 10초) — 새로 여는 데 왕복이 여럿 든다. 풀러 앞 연결이라 쥐고 있어도 DB 연결을 안 먹는다 */
    idleTimeoutMillis: 60_000,
    keepAlive: true,
  };
}

/** 게임 API의 트랜잭션은 이것으로 연다 — `set local`이라 끝나면 풀린다(연결을 돌려쓰는 다른 요청에 안 샌다) */
export const BEGIN = `begin; set local statement_timeout = '${TX_STATEMENT_S}s'; set local idle_in_transaction_session_timeout = '${TX_IDLE_S}s'`;

const message = (e: unknown): string => (e instanceof Error ? e.message : '');

/** 답이 안 온 연결 — 아직 앞 질의를 붙들고 있다. 풀에 돌려주면 다음 요청이 그 뒤에 선다 */
export const isStuck = (e: unknown): boolean => message(e) === 'Query read timeout';

/** DB가 바빠서 못 한 것인가 — 우리 코드의 오류(500)와 갈라 503으로 답한다 */
export function isDbBusy(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  // 57014 = statement_timeout이 끊었다 · 25P03 = 트랜잭션이 너무 오래 쉬었다
  return isStuck(e) || code === '57014' || code === '25P03'
    || message(e) === 'timeout exceeded when trying to connect' || message(e) === 'Connection terminated due to connection timeout';
}
