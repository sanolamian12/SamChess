/**
 * **막아 낸 판의 군량을 우편으로** (2026-12-25, 수익 모델 트랙 ⑧ — 결정 20, `Design/공성전_격차완화.html` §8). 값은 meta `defense.ts`의 `SIEGE_HELD_*`.
 *
 * 하루(UTC) 동안 막아 낸 판을 세어 **날이 바뀐 뒤** 방어자 본인이 처음 닿은 순간(`GET /profile` · 접속 핑) 한 통 — 며칠 안 들어왔으면
 * 안 받은 날 몫을 모아 한 통이다. 「막아 냈다」는 수성 성공 셈(`defenseSummary`)과 같은 `winner = 'P2'`라 공격자가 버려 둔 판도 든다.
 * **공격대가 `SIEGE_HELD_MIN_ATTACKERS`(4)명 이상인 판만** 센다(2026-12-25 결정 33, meta `heldRewarded()`와 같은 조건) — 3명 판은
 * `rewarded_at`이 비어 있는 채로 남는다(상을 안 받았다는 뜻 그대로). 수성 기록 · 수성 성공 셈에는 그대로 든다.
 *
 * **두 번 안 나가게 하는 것은 `rewarded_at is null` 하나다** — 줄을 적는 것(조건부 갱신)과 우편을 넣는 것이 한 트랜잭션이라, 두 요청이 겹치면
 * 뒤의 것은 앞의 커밋을 기다렸다가 0줄을 받고 아무것도 안 보낸다. 방어자의 계정 행은 안 잡는다. 받기는 다른 우편과 같은 길
 * (`POST /mail/:id/claim`)이라 지급 대조(`GRANT_SOURCES`)에 저절로 든다. `sent_by`는 `siege:held`.
 */
import { SIEGE_HELD_FROM_MS, SIEGE_HELD_GRAIN, SIEGE_HELD_MAIL_TTL_MS, SIEGE_HELD_MIN_ATTACKERS, gameDay, gameDayStartMs } from '@samchess/meta';
import type { MailLang, MailText } from '@samchess/meta';
import { withCheckout } from './checkout.ts';
import { pool } from './db.ts';
import { BEGIN } from './dbOptions.ts';

const TITLE: MailText = {
  ko: '수성군의 전리품', en: "The Castle Guard's Spoils", es_419: 'Botín de la guarnición', it: 'Bottino della guarnigione', ja: '守城軍の戦利品',
  mn: 'Хот сахих цэргийн олз', pt_BR: 'Espólio da guarnição', pt_PT: 'Espólio da guarnição', zh_Hans: '守城军的战利品', zh_Hant: '守城軍的戰利品',
};
/** `{n}` 상을 받은 판 · `{m}` 상을 주는 공격대의 최소 인원(결정 33) */
const BODY: Record<MailLang, string> = {
  ko: '수성군이 {m}명 이상의 공격대를 {n}번 막아 냈습니다. 적이 버리고 간 군량을 거두어 올립니다.',
  en: 'Our Castle Guard held the castle. Attacks by {m}+ officers repelled: {n}. We gathered the grain the enemy left behind.',
  es_419: 'La guarnición defendió el castillo. Ataques de {m} o más oficiales rechazados: {n}. Recogimos el grano que dejó el enemigo.',
  it: 'La guarnigione ha difeso il castello. Attacchi di {m} o più ufficiali respinti: {n}. Abbiamo raccolto il grano lasciato dal nemico.',
  ja: '守城軍が{m}人以上の攻撃隊から城を{n}回守り抜きました。敵が捨てていった兵糧を集めてお届けします。',
  mn: 'Хот сахих цэрэг {m}-аас дээш жанжинтай довтолгоог {n} удаа няцаалаа. Дайсны орхисон тэжээлийг цуглуулан өргөж байна.',
  pt_BR: 'A guarnição defendeu o castelo. Ataques de {m} ou mais oficiais repelidos: {n}. Recolhemos os grãos que o inimigo deixou.',
  pt_PT: 'A guarnição defendeu o castelo. Ataques de {m} ou mais oficiais repelidos: {n}. Recolhemos os cereais que o inimigo deixou.',
  zh_Hans: '守城军{n}次击退了{m}人以上的攻击队。敌军丢下的军粮已收集呈上。',
  zh_Hant: '守城軍{n}次擊退了{m}人以上的攻擊隊。敵軍丟下的軍糧已收集呈上。',
};
const bodyOf = (n: number): MailText =>
  Object.fromEntries(Object.entries(BODY).map(([lang, s]) => [lang, s.replace('{n}', String(n)).replace('{m}', String(SIEGE_HELD_MIN_ATTACKERS))])) as MailText;

/** 오늘 이미 본 계정 — 핑마다 표를 안 두드리게. 어제까지의 판은 하루 안에 늘지 않는다. 맞고 틀림은 `rewarded_at`이 정한다 */
let seenDay = '';
let seen = new Set<string>();

/** 보낸 판 수(없으면 0). 실패해도 부른 쪽은 그대로다 — 다음 핑이 다시 본다 */
export async function deliverSiegeHeld(uid: string, nowMs: number): Promise<number> {
  const day = gameDay(nowMs);
  if (seenDay !== day) { seenDay = day; seen = new Set(); }
  if (seen.has(uid)) return 0;
  try {
    const n = await sendSiegeHeld(uid, nowMs);
    if (seenDay === day) seen.add(uid);
    return n;
  } catch (e) {
    console.warn('수성 상 우편 실패 — 다음 핑에', e instanceof Error ? e.message : e);
    return 0;
  }
}

/** 기억을 안 거치고 바로 — 확인 도구가 겹쳐 부른다 */
export async function sendSiegeHeld(uid: string, nowMs: number): Promise<number> {
  return withCheckout(() => pool.connect(), '수성 상 우편', async (tx) => {
    await tx.query(BEGIN);
    try {
      const r = await tx.query(
        `update defense_log set rewarded_at = now()
          where defender_id = $1 and winner = 'P2' and at < $2 and at >= $3 and attacker_size >= $4 and rewarded_at is null returning id`,
        [uid, new Date(gameDayStartMs(nowMs)), new Date(SIEGE_HELD_FROM_MS), SIEGE_HELD_MIN_ATTACKERS]);
      const n = r.rowCount ?? 0;
      if (n > 0) {
        await tx.query(
          `insert into mail (sent_at, expires_at, target_uid, title, body, rewards, sent_by)
           values (now(), now() + make_interval(secs => $1::double precision / 1000), $2, $3, $4, $5, 'siege:held')`,
          [SIEGE_HELD_MAIL_TTL_MS, uid, JSON.stringify(TITLE), JSON.stringify(bodyOf(n)),
            JSON.stringify([{ kind: 'grain', delta: n * SIEGE_HELD_GRAIN }])]);
      }
      await tx.query('commit');
      return n;
    } catch (e) {
      await tx.query('rollback').catch(() => {});
      throw e;
    }
  });
}
