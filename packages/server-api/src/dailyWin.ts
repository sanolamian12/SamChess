/**
 * **하루 첫 승리의 전투 아이템을 우편으로** (2026-12-18 기획자) — 무엇을 언제 주는지는 meta `dailyWin.ts`가 정한다.
 *
 * 정산(AI 대전 · 공성전 `settleAiAction`, 선전포고 `settleOutcome`)이 **같은 트랜잭션**에서 부른다 — 날을 적는 것과 우편을 넣는 것이
 * 갈리지 않는다. 기한은 하루(`DAILY_WIN_MAIL_TTL_MS`)이고, 받는 것은 다른 우편과 같은 길(`POST /mail/:id/claim`)이다 —
 * 보관함이 차 있으면 받기가 막힌다(`mailRoomCheck`). `sent_by`는 `daily:win`.
 */
import { DAILY_WIN_MAIL_TTL_MS, takeDailyWin } from '@samchess/meta';
import type { MailText, PlayerProfile } from '@samchess/meta';
import type { PoolClient } from 'pg';

const TITLE: MailText = {
  ko: '오늘의 첫 승리', en: "Today's first victory", es_419: 'Primera victoria del día', it: 'Prima vittoria del giorno',
  ja: '本日の初勝利', mn: 'Өнөөдрийн анхны ялалт', pt_BR: 'Primeira vitória do dia', pt_PT: 'Primeira vitória do dia', zh_Hans: '今日首胜', zh_Hant: '今日首勝',
};

/** 이 승리로 아이템을 줄 차례면 날을 적은 계정과 아이템 — 아니면 `null` */
export const dailyWinStep = (profile: PlayerProfile, won: boolean, nowMs: number): { profile: PlayerProfile; item: string } | null =>
  takeDailyWin(profile, won, nowMs, Math.random());

/** 우편 한 통을 넣는다 — 정산의 `onWrite`에서 */
export async function insertDailyWinMail(tx: PoolClient, uid: string, item: string): Promise<void> {
  await tx.query(
    `insert into mail (sent_at, expires_at, target_uid, title, body, rewards, sent_by)
     values (now(), now() + make_interval(secs => $1::double precision / 1000), $2, $3, $4, $5, 'daily:win')`,
    [DAILY_WIN_MAIL_TTL_MS, uid, JSON.stringify(TITLE), JSON.stringify({ ko: '' }), JSON.stringify([{ kind: 'item', item, delta: 1 }])]);
}
