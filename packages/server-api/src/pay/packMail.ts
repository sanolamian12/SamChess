/**
 * **스타트업 패키지의 장수를 우편으로** (2026-12-27, 수익 모델 ③-4) — 결제하는 사이에 궁궐이 차서 못 든 장수만. 자리가 모자라면 결제창을 열기 전에
 * 막으므로(`canBuyPack`) 드문 길이다. 돈은 이미 나갔으니 거절하지 않고 보낸다. 지급과 **같은 트랜잭션**에서 부른다(`grant.ts`). `sent_by`는 `pay:pack`.
 */
import { MAIL_TTL_MS } from '@samchess/meta';
import type { MailReward, MailText } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';

const TITLE: MailText = {
  ko: '패키지의 장수', en: 'Generals from Your Pack', es_419: 'Generales de tu paquete', it: 'Generali del tuo pacchetto', ja: 'パッケージの武将',
  mn: 'Багцын жанжид', pt_BR: 'Generais do seu pacote', pt_PT: 'Generais do seu pacote', zh_Hans: '礼包中的武将', zh_Hant: '禮包中的武將',
};
const BODY: MailText = {
  ko: '궁궐에 빈자리가 없어 우편으로 모셔 왔습니다. 빈자리를 만든 뒤 기한 안에 받아 주소서.',
  en: 'Your palace had no free seat, so they await you here. Free up a seat and claim them before this mail expires.',
  es_419: 'Tu palacio no tenía lugar libre, así que te esperan aquí. Libera un lugar y reclámalos antes de que venza este correo.',
  it: 'Il palazzo non aveva posti liberi, quindi ti attendono qui. Libera un posto e ritirali prima della scadenza.',
  ja: '宮殿に空席がなかったため、こちらでお待ちしております。空席を作り、期限内にお受け取りください。',
  mn: 'Ордонд сул суудал байгаагүй тул энд хүлээж байна. Суудал гаргаад хугацаанд нь авна уу.',
  pt_BR: 'Seu palácio não tinha vaga, então eles esperam por você aqui. Abra uma vaga e resgate-os antes do prazo.',
  pt_PT: 'O seu palácio não tinha lugar livre, por isso esperam por si aqui. Liberte um lugar e recolha-os antes do prazo.',
  zh_Hans: '宫殿没有空位，武将在此等候。请腾出空位并在期限内领取。', zh_Hant: '宮殿沒有空位，武將在此等候。請騰出空位並在期限內領取。',
};

export async function insertPackMail(tx: { query(sql: string, args: unknown[]): Promise<unknown> }, uid: string, officers: readonly OfficerId[]): Promise<void> {
  const rewards: MailReward[] = officers.map((officer) => ({ kind: 'cards', officer, delta: 1 }));
  await tx.query(
    `insert into mail (sent_at, expires_at, target_uid, title, body, rewards, sent_by)
     values (now(), now() + make_interval(secs => $1::double precision / 1000), $2, $3, $4, $5, 'pay:pack')`,
    [MAIL_TTL_MS, uid, JSON.stringify(TITLE), JSON.stringify(BODY), JSON.stringify(rewards)]);
}
