/**
 * **시즌이 닫힐 때 못 받은 유료 칸을 우편으로** (2026-12-26, 수익 모델 결정 35) — 무엇을 어떻게 나누는지는 meta `closePass()`가 정한다.
 *
 * 닫힌 뒤 **본인이 처음 들어온 순간**(접속 핑) 보낸다 — 우편 기한(30일)이 그때부터라 몇 달 만에 온 사람도 잃지 않는다. 계정에 `closed`를 적는 것과
 * 우편을 넣는 것이 같은 트랜잭션(`mutateProfile`의 행 잠금)이라 핑 둘이 겹쳐도 한 번이다. `sent_by`는 `pass:close`.
 */
import { MAIL_TTL_MS, closePass, passOwed } from '@samchess/meta';
import type { MailReward, MailText, PassState, PlayerProfile } from '@samchess/meta';
import { pool } from './db.ts';
import { mutateProfile } from './profileStore.ts';

const TITLE: MailText = {
  ko: '출정록의 남은 보상', en: 'Unclaimed Season Pass Rewards', es_419: 'Recompensas pendientes del pase', it: 'Premi del pass non ritirati',
  ja: 'シーズンパスの未受取報酬', mn: 'Улирлын пассын аваагүй шагнал', pt_BR: 'Recompensas pendentes do passe', pt_PT: 'Recompensas pendentes do passe',
  zh_Hans: '赛季通行证未领奖励', zh_Hant: '賽季通行證未領獎勵',
};
const BODY: MailText = {
  ko: '지난 시즌에 받지 않으신 유료 칸의 보상을 모아 올립니다.', en: 'Here are the paid rewards you did not claim last season.',
  es_419: 'Aquí tienes las recompensas de pago que no reclamaste la temporada pasada.', it: 'Ecco i premi a pagamento non ritirati nella scorsa stagione.',
  ja: '前シーズンに受け取られなかった有料枠の報酬をお届けします。', mn: 'Өнгөрсөн улиралд аваагүй төлбөртэй шагналуудыг тань хүргэж байна.',
  pt_BR: 'Aqui estão as recompensas pagas que você não resgatou na temporada passada.', pt_PT: 'Aqui estão as recompensas pagas que não recolheu na temporada passada.',
  zh_Hans: '上赛季未领取的付费奖励已为您送上。', zh_Hant: '上賽季未領取的付費獎勵已為您送上。',
};

/** 핑마다 표를 안 두드리게 — 맞고 틀림은 계정의 `closed`가 정한다 */
const RECHECK_MS = 10 * 60_000;
const seen = new Map<string, number>();

export async function deliverPassClose(uid: string, nowMs: number): Promise<void> {
  if (nowMs - (seen.get(uid) ?? 0) < RECHECK_MS) return;
  await sendPassClose(uid, nowMs);
  seen.set(uid, nowMs);
}

/** 기억을 안 거치고 바로 — 보낸 우편 수. 스모크가 겹쳐 부른다 */
export async function sendPassClose(uid: string, nowMs: number): Promise<number> {
  // 잠그기 전에 가볍게
  const pass = (await pool.query<{ pass: PassState | null }>(`select data->'pass' as pass from profiles where uid = $1`, [uid])).rows[0]?.pass;
  if (!pass || !passOwed({ pass } as PlayerProfile, nowMs)) return 0;
  let mails: MailReward[][] = [];
  await mutateProfile<null>(uid, (cur) => {
    const r = cur ? closePass(cur, nowMs) : null;
    mails = r?.mails ?? [];
    return { next: r?.profile ?? null, value: null };
  }, {
    onWrite: async (tx) => {
      for (const rewards of mails) {
        await tx.query(
          `insert into mail (sent_at, expires_at, target_uid, title, body, rewards, sent_by)
           values (now(), now() + make_interval(secs => $1::double precision / 1000), $2, $3, $4, $5, 'pass:close')`,
          [MAIL_TTL_MS, uid, JSON.stringify(TITLE), JSON.stringify(BODY), JSON.stringify(rewards)]);
      }
    },
  });
  return mails.length;
}
