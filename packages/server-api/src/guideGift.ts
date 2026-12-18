/**
 * 안내의 선물을 우편으로 보낸다 (2026-12-17 기획자, 시나리오 4 · 5) — 무엇을 언제 보내는지는 meta `guideGift.ts`가 정한다.
 *
 * 우편 한 통을 넣는 것과 「보냈다」(`guideGifts`)를 적는 것이 **계정 행을 잠근 한 트랜잭션**이라 두 번 눌러도 한 통이다.
 * 받는 것은 다른 우편과 같은 길(`POST /mail/:id/claim`)이라 지급 대조 · 장부가 따로 없다. `sent_by`는 사람의 주소가 아니라 `guide:{선물}`이다.
 *
 * **같은 선물의 안 받은 우편은 회수하고 보낸다** — 우편은 도시를 지워도 남으므로(`mail_claims`의 머리말), 안 받은 채 도시를 새로 세우기를
 * 되풀이하면 선물이 쌓여 한 도시가 다 받을 수 있다.
 */
import { MAIL_TTL_MS, guideGiftDue, recordGuideGift } from '@samchess/meta';
import type { GuideGiftDue, GuideGiftKind, MailText, PlayerProfile } from '@samchess/meta';
import { mutateProfile } from './profileStore.ts';
import { pool } from './db.ts';

/** 둘러보기 선물의 제목 */
const STATE_REWARD: MailText = {
  ko: '나라에서 내리는 상', en: 'A reward from the realm', es_419: 'Recompensa del reino', it: 'Un premio dal regno',
  ja: '国から賜る褒美', mn: 'Улсаас олгох шагнал', pt_BR: 'Recompensa do reino', pt_PT: 'Recompensa do reino', zh_Hans: '朝廷赏赐', zh_Hant: '朝廷賞賜',
};

// 선물 우편은 본문 없이 보상만 보인다 — 할 말은 문관이 한다 (2026-12-17 · 18 기획자)
const LETTER: Record<GuideGiftKind, { title: MailText; body: MailText }> = {
  firstWin: {
    title: {
      ko: '첫 승리를 축하드립니다', en: 'Congratulations on your first victory', es_419: 'Felicidades por tu primera victoria', it: 'Complimenti per la prima vittoria',
      ja: '初勝利おめでとうございます', mn: 'Анхны ялалтад баяр хүргэе', pt_BR: 'Parabéns pela primeira vitória', pt_PT: 'Parabéns pela primeira vitória', zh_Hans: '恭贺首胜', zh_Hant: '恭賀首勝',
    },
    body: { ko: '' },
  },
  levelUp: {
    title: {
      ko: '도시 증축을 축하드립니다', en: 'Congratulations on your city upgrade', es_419: 'Felicidades por ampliar tu ciudad', it: "Complimenti per l'ampliamento",
      ja: '都市の増築おめでとうございます', mn: 'Хот өргөтгөсөнд баяр хүргэе', pt_BR: 'Parabéns pela ampliação da cidade', pt_PT: 'Parabéns pela ampliação da cidade', zh_Hans: '恭贺城市扩建', zh_Hant: '恭賀城市擴建',
    },
    body: { ko: '' },
  },
  firstRaid: {
    title: {
      ko: '농지를 지키시느라 수고하셨습니다',
      en: 'Well done defending your farmland',
      es_419: 'Buen trabajo defendiendo los cultivos',
      it: 'Ottimo lavoro nel difendere i campi',
      ja: '農地の防衛、お疲れさまでした',
      mn: 'Талбайгаа хамгаалсанд баярлалаа',
      pt_BR: 'Bom trabalho defendendo as lavouras',
      pt_PT: 'Bom trabalho a defender os campos',
      zh_Hans: '守卫农田，辛苦了',
      zh_Hant: '守衛農田，辛苦了',
    },
    body: { ko: '' },
  },
  firstForge: {
    title: {
      ko: '첫 제조를 축하드립니다',
      en: 'Congratulations on your first craft',
      es_419: 'Felicidades por tu primera fabricación',
      it: 'Complimenti per la prima fabbricazione',
      ja: '初めての製造おめでとうございます',
      mn: 'Анхны урлалд баяр хүргэе',
      pt_BR: 'Parabéns pela primeira fabricação',
      pt_PT: 'Parabéns pelo primeiro fabrico',
      zh_Hans: '恭贺首次制造成功',
      zh_Hant: '恭賀首次製造成功',
    },
    body: { ko: '' },
  },
  // 진급 증축(Lv3 · 5 · 7 · 9)으로 커진 곳을 다 둘러봤다 — 제목은 「나라에서 내리는 상」 하나 (2026-12-18 기획자)
  cityTour: { title: STATE_REWARD, body: { ko: '' } },
  cityTour5: { title: STATE_REWARD, body: { ko: '' } },
  cityTour7: { title: STATE_REWARD, body: { ko: '' } },
  cityTour9: { title: STATE_REWARD, body: { ko: '' } },
  // 황궁(Lv11)으로 커진 곳을 다 둘러봤다 — 같은 제목, 보상 둘(시나리오 11)
  cityTour11: { title: STATE_REWARD, body: { ko: '' } },
};

/** 지금 보낼 선물이 있으면 보낸다 — 고친 계정(없으면 그대로), 계정이 없으면 `null` */
export async function sendGuideGift(uid: string): Promise<PlayerProfile | null> {
  const now = Date.now();
  // 우편 번호는 계정보다 먼저 있어야 한다 — 빈 번호를 미리 받아 두고, 같은 트랜잭션에서 그 번호로 넣는다(안 보내면 번호만 하나 건너뛴다)
  const peek = await mutateProfile(uid, (p) => ({ next: null, value: p }));
  if (!peek || !guideGiftDue(peek, now)) return peek;
  const id = Number((await pool.query<{ id: string }>("select nextval(pg_get_serial_sequence('mail', 'id')) as id")).rows[0]!.id);
  let sent: GuideGiftDue | null = null;
  return mutateProfile<PlayerProfile | null>(uid, (profile) => {
    sent = profile ? guideGiftDue(profile, now) : null;
    if (!profile || !sent) return { next: null, value: profile };
    const next = recordGuideGift(profile, sent, id, now);
    return { next, value: next };
  }, {
    onWrite: async (tx) => {
      if (!sent) return;
      const by = `guide:${sent.kind}`;
      await tx.query(
        `update mail set revoked_at = now() where target_uid = $1 and sent_by = $2 and revoked_at is null
            and not exists (select 1 from mail_claims c where c.mail_id = mail.id and c.uid = $1)`, [uid, by]);
      const letter = LETTER[sent.kind];
      await tx.query(
        `insert into mail (id, sent_at, expires_at, target_uid, title, body, rewards, sent_by)
         values ($1, now(), now() + make_interval(secs => $2::double precision / 1000), $3, $4, $5, $6, $7)`,
        [id, MAIL_TTL_MS, uid, JSON.stringify(letter.title), JSON.stringify(letter.body), JSON.stringify([sent.reward]), by]);
    },
  });
}
