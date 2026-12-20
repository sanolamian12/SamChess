/**
 * **녹봉 매일 금화를 우편으로** (2026-12-20, 수익 모델 트랙 ④⑤ — 로드맵 §7 4번 · 결정 24) — 무엇을 언제 주는지는 meta `stipend.ts`의
 * `takeStipendGold`가 정한다(녹봉이 있고 오늘(UTC) 아직 안 보냈다).
 *
 * 접속 핑(`POST /presence`, `war.ts`의 `pingAction`)이 부른다 — 화면이 보이는 동안 30초마다 오므로 「그날 들어온 사람」에게만 간다
 * (안 들어온 날 몫은 사라진다). 정산(`syncAtServer`)에 넣지 않는 까닭은 정산을 지나는 모든 라우트가 금화를 늘려 장부 징후가 뜨기 때문이다 —
 * 우편이면 금화는 받기(`POST /mail/:id/claim`)에서 는다. 날을 적는 것과 우편을 넣는 것은 **같은 트랜잭션**(`mutateProfile`의 행 잠금)이라
 * 핑 둘이 겹쳐도 한 통이다. `sent_by`는 `daily:stipend`.
 *
 * 핑마다 계정을 잠그지 않게 「오늘 이 계정은 봤다」를 프로세스 메모리에 둔다 — 맞고 틀림은 계정의 `goldDay`가 정하고 이것은 줄이기만 한다.
 */
import { STIPEND_GOLD_DAILY, STIPEND_MAIL_TTL_MS, gameDay, stipendActive, takeStipendGold } from '@samchess/meta';
import type { MailText } from '@samchess/meta';
import { pool } from './db.ts';
import { mutateProfile } from './profileStore.ts';

const TITLE: MailText = {
  ko: '녹봉', en: 'Stipend', es_419: 'Estipendio', it: 'Stipendio', ja: '禄俸', mn: 'Цалин', pt_BR: 'Soldo', pt_PT: 'Soldo',
  zh_Hans: '禄俸', zh_Hant: '祿俸',
};

/** 녹봉이 없는 계정을 다시 보기까지 — 그 사이 녹봉을 사면 이만큼 늦게 첫 우편이 간다(산 날은 금화 30이 이미 들어왔다) */
const RECHECK_MS = 10 * 60_000;
const seen = new Map<string, { day: string; at: number }>();

/** 핑에서 — 실패해도 핑은 그대로(다음 핑이 다시 본다) */
export async function deliverStipendGold(uid: string, nowMs: number): Promise<void> {
  const day = gameDay(nowMs);
  const memo = seen.get(uid);
  if (memo && memo.day === day && nowMs - memo.at < RECHECK_MS) return;
  // 잠그기 전에 가볍게 — 녹봉이 없거나 오늘 이미 보냈으면 계정을 안 잠근다
  const r = await pool.query<{ until: number | null; gold_day: string | null }>(
    `select (data->'stipend'->>'until')::float8 as until, data->'stipend'->>'goldDay' as gold_day from profiles where uid = $1`, [uid]);
  const row = r.rows[0];
  if (!row || !(typeof row.until === 'number' && row.until > nowMs) || row.gold_day === day) {
    // 오늘 이미 보냈으면 날이 바뀔 때까지 안 본다. 녹봉이 없으면 잠시 뒤 다시 본다
    seen.set(uid, { day, at: row?.gold_day === day ? Number.MAX_SAFE_INTEGER : nowMs });
    return;
  }
  await mutateProfile<boolean>(uid, (cur) => {
    const next = cur ? takeStipendGold(cur, nowMs) : null;
    return { next, value: next !== null };
  }, {
    onWrite: async (tx, _prev, next) => {
      if (!stipendActive(next, nowMs)) return;
      await tx.query(
        `insert into mail (sent_at, expires_at, target_uid, title, body, rewards, sent_by)
         values (now(), now() + make_interval(secs => $1::double precision / 1000), $2, $3, $4, $5, 'daily:stipend')`,
        [STIPEND_MAIL_TTL_MS, uid, JSON.stringify(TITLE), JSON.stringify({ ko: '' }), JSON.stringify([{ kind: 'gold', delta: STIPEND_GOLD_DAILY }])]);
    },
  });
  seen.set(uid, { day, at: Number.MAX_SAFE_INTEGER });
}
