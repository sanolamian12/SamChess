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

const LETTER: Record<GuideGiftKind, { title: MailText; body: MailText }> = {
  firstWin: {
    title: {
      ko: '첫 승리를 축하드립니다', en: 'Congratulations on your first victory', es_419: 'Felicidades por tu primera victoria', it: 'Complimenti per la prima vittoria',
      ja: '初勝利おめでとうございます', mn: 'Анхны ялалтад баяр хүргэе', pt_BR: 'Parabéns pela primeira vitória', pt_PT: 'Parabéns pela primeira vitória', zh_Hans: '恭贺首胜', zh_Hant: '恭賀首勝',
    },
    body: {
      ko: '첫 승리를 축하드리며, 도시를 처음 증축하는 데 쓰실 건축 자재를 보내 드립니다.',
      en: 'In honor of your first victory, here are the building materials for your first city upgrade.',
      es_419: 'En honor a tu primera victoria, aquí tienes los materiales para la primera ampliación de tu ciudad.',
      it: 'In onore della tua prima vittoria, ecco i materiali per il primo ampliamento della città.',
      ja: '初勝利のお祝いに、都市の初めての増築に使う建築資材をお送りします。',
      mn: 'Анхны ялалтын баярт зориулж хотоо анх удаа өргөтгөх барилгын материалыг илгээж байна.',
      pt_BR: 'Em homenagem à sua primeira vitória, aqui estão os materiais para a primeira ampliação da cidade.',
      pt_PT: 'Em honra da sua primeira vitória, aqui estão os materiais para a primeira ampliação da cidade.',
      zh_Hans: '为庆贺首胜，特送上首次扩建城市所需的建筑材料。', zh_Hant: '為慶賀首勝，特送上首次擴建城市所需的建築材料。',
    },
  },
  levelUp: {
    title: {
      ko: '도시 증축을 축하드립니다', en: 'Congratulations on your city upgrade', es_419: 'Felicidades por ampliar tu ciudad', it: "Complimenti per l'ampliamento",
      ja: '都市の増築おめでとうございます', mn: 'Хот өргөтгөсөнд баяр хүргэе', pt_BR: 'Parabéns pela ampliação da cidade', pt_PT: 'Parabéns pela ampliação da cidade', zh_Hans: '恭贺城市扩建', zh_Hant: '恭賀城市擴建',
    },
    body: {
      ko: '첫 증축을 축하드리며, 거느리신 S급 장수의 카드를 보내 드립니다. 궁궐의 [장수 일람]에서 그 장수를 강화해 보십시오.',
      en: 'In honor of your first upgrade, here are cards for your S-grade officer. Strengthen them from the officer list in the palace.',
      es_419: 'En honor a tu primera ampliación, aquí tienes cartas de tu oficial de grado S. Refuérzalo desde la lista de oficiales del palacio.',
      it: "In onore del primo ampliamento, ecco le carte del tuo ufficiale di grado S. Potenzialo dall'elenco ufficiali del palazzo.",
      ja: '初めての増築のお祝いに、配下のS級武将のカードをお送りします。宮殿の武将一覧で強化してみてください。',
      mn: 'Анхны өргөтгөлийн баярт зориулж таны S зэрэглэлийн жанжны картыг илгээж байна. Ордны жанжны жагсаалтаас хүчирхэгжүүлээрэй.',
      pt_BR: 'Em homenagem à primeira ampliação, aqui estão cartas do seu oficial de grau S. Fortaleça-o na lista de oficiais do palácio.',
      pt_PT: 'Em honra da primeira ampliação, aqui estão cartas do seu oficial de grau S. Fortaleça-o na lista de oficiais do palácio.',
      zh_Hans: '为庆贺首次扩建，特送上您麾下S级武将的卡牌。请在宫殿的武将一览中强化该武将。', zh_Hant: '為慶賀首次擴建，特送上您麾下S級武將的卡牌。請在宮殿的武將一覽中強化該武將。',
    },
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
    body: {
      ko: '도적단과의 첫 싸움을 마치신 선물로 철조망을 보내 드립니다. 직접 전투에서 넘어오는 도적의 체력을 절반으로 깎습니다.',
      en: 'As a gift for your first fight against the bandits, here is some barbed wire. In a manual battle, bandits who cross it lose half their HP.',
      es_419: 'Como regalo por tu primer combate contra los bandidos, aquí tienes alambre de púas. En la batalla manual, los bandidos que lo crucen pierden la mitad de su HP.',
      it: 'In regalo per il tuo primo scontro con i banditi, ecco del filo spinato. Nella battaglia manuale i banditi che lo superano perdono metà degli HP.',
      ja: '盗賊団との初めての戦いのお祝いに、鉄条網をお送りします。直接戦闘で、越えてくる盗賊の体力を半分に削ります。',
      mn: 'Дээрэмчидтэй хийсэн анхны тулааны бэлэг болгож өргөст утас илгээж байна. Гараар тулаанд утсыг давсан дээрэмчний HP хагасаар буурна.',
      pt_BR: 'Como presente pela sua primeira luta contra os bandidos, aqui está o arame farpado. Na batalha manual, os bandidos que o atravessam perdem metade do HP.',
      pt_PT: 'Como presente pela sua primeira luta contra os bandidos, aqui está o arame farpado. Na batalha manual, os bandidos que o atravessam perdem metade do HP.',
      zh_Hans: '作为首次迎战盗贼的礼物，特送上铁丝网。亲自战斗时，越过铁丝网的盗贼体力减半。',
      zh_Hant: '作為首次迎戰盜賊的禮物，特送上鐵絲網。親自戰鬥時，越過鐵絲網的盜賊體力減半。',
    },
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
    // 보상만 보인다 — 할 말은 문관이 한다 (2026-12-17 기획자)
    body: { ko: '' },
  },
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
