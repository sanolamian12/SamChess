/**
 * 문의 · 환불 · 이용약관 · 개인정보 · 모집 확률의 글 — **초안이다.** 기획자가 확정하기 전에는 `SITE_DRAFT=1`로 만들 때만 쪽이 생긴다(그냥 올리면 안 나간다).
 * 기획자가 바꿀 수 있는 값은 `RULES` 하나에 있다. 값 일곱은 2027-01-02 기획자가 정했다(홈페이지 로드맵 §3의 15). 환불 규칙의 바탕은 수익 모델 로드맵 결정 43이고 기간만 14일로 바뀌었다.
 * 운영자의 이름과 ABN · 주소 · 전화는 이 공개 저장소에 적지 않는다 — 만들 때 `SITE_SELLER` · `SITE_ADDRESS` · `SITE_PHONE`으로 넣는다.
 */
import { MIN_AGE, PASS_SLOTS, REFUND_DAYS, gachaDeckBase } from '@samchess/meta';
import { fill, langPaths, type Lang } from './i18n/index.ts';

export const DRAFT = process.env['SITE_DRAFT'] === '1';
/** 확정 전인 쪽의 주소 — 초안으로 만들 때만 */
export const draftPaths = () => (DRAFT ? langPaths() : []);
export const RULES = { days: REFUND_DAYS, age: MIN_AGE, reply: 3, notice: 30, close: 60,
  /** 개인정보(01-02 기획자): 지운 계정의 사본 · 접속 기록(일) · 문의 메일(년) · 삭제와 열람 요청(일) */
  purge: 90, logs: 30, mails: 2, erase: 30 };
/** 바닥글에 서는 차례 */
export const DOCS = ['contact', 'refund', 'terms', 'privacy'] as const;
/** Stripe Managed Payments가 받지 않는 나라 · 지역 — 2027-01-02 docs.stripe.com/payments/managed-payments/eligibility */
const BLOCKED = ['CN', 'RU', 'CU', 'IR', 'KP', 'SY', 'XK', 'AC', 'TA'];

interface Part { h: string; p?: string[]; /** 회사마다 한 장 — 휴대폰에서도 읽히게 표 대신 */ cards?: { name: string; rows: string[][] }[]; li?: string[]; after?: string[]; /** 목록 뒤의 글 */ tail?: string[] }
export interface Doc { title: string; intro: string; parts: Part[] }
interface Odds {
  title: string; intro: string; how: string; howP: string[]; grades: string; cols: string[]; grade: string; first: string; each: string;
  cost: string; costLi: string; surplus: string; surplusP: string[]; surplusLi: string; surplusTail: string[]; list: string; count: string;
}
interface Legal { draft: string; seller: string; address: string; phone: string; write: string; form: { subject: string; lines: string[] }; blocked: string; refund: Doc; terms: Doc; privacy: Doc; contact: Doc; odds: Odds }

const ko: Legal = {
  draft: '초안입니다. 아직 확정되지 않았고 공개되지 않았습니다.',
  seller: '[운영자 이름 · ABN — 공개할 때 넣습니다]', address: '[주소 — 공개할 때 넣습니다]', phone: '[전화번호 — 공개할 때 넣습니다]',
  write: '환불 신청 메일 쓰기',
  form: { subject: '환불 신청', lines: ['가입한 이메일', '결제에 쓴 이메일(영수증이 온 주소)', '도시 이름', '산 날짜', '상품', '금액과 통화', '영수증 번호(있으면)', '까닭(적지 않아도 됩니다)'] },
  blocked: '{list}에서는 결제할 수 없습니다.',
  refund: {
    title: '환불',
    intro: '산 날부터 {days}일 안에는 쓰지 않은 만큼 환불해 드립니다. 어느 나라에서 샀든 같습니다.',
    parts: [
      { h: '환불받을 수 있을 때', li: [
        '금화: 쓰지 않은 만큼을 낸 값에 비례해 환불합니다. 지금 남은 금화가 산 금화보다 적으면 남은 만큼만, 그렇지 않으면 모두 환불하고 그 금화를 거둡니다.',
        '녹봉 패키지: 받은 금화 가운데 남은 것과 아직 오지 않은 날의 금화를 낸 값에 비례해 환불하고, 남은 기간을 끝냅니다.',
        '장수 패키지: 받은 장수, 금화, 자재를 하나도 쓰지 않았을 때.',
        '시즌 패스: 유료 보상 {pass}칸은 앞 칸부터 차례대로 받습니다. 아직 받지 않은 칸만큼 낸 값에 비례해 환불하고 패스를 닫습니다. 5칸을 받았다면 낸 값의 {pass}분의 15입니다. 시즌이 끝난 패스는 환불하지 않으며, 점수가 닿았는데 받지 않은 유료 보상은 게임 안 우편으로 보내 드립니다. 금화로 연 패스는 돈으로 환불하지 않습니다.',
      ] },
      { h: '{days}일이 지났거나 이미 썼더라도', p: ['아래와 같은 때에는 알려 주십시오.'], li: [
        '돈을 냈는데 상품을 받지 못했을 때',
        '받은 상품이 설명과 다르거나 제대로 쓸 수 없을 때',
        '본인이 하지 않은 결제일 때',
        '미성년자가 보호자의 동의 없이 결제했을 때',
      ], tail: ['받지 못했거나 중대한 문제가 있거나 설명과 크게 다르면 환불과 다시 받는 것 가운데 고를 수 있습니다. 작은 문제는 먼저 고쳐 드릴 수 있고, 적절한 기간 안에 고치지 못하면 환불해 드립니다. 한국에서 산 상품이 설명과 다르면 법이 정한 기간 안에 바로 환불을 고를 수 있습니다.', '본인이 하지 않은 결제와 보호자의 동의가 없었던 결제는 환불해 드립니다. 미성년자 본인도, 보호자도 청할 수 있습니다.', '이런 환불에서는 계정에 남아 있는 것만 거둡니다. 이미 쓴 것을 물어낼 필요는 없습니다.'] },
      { h: '신청하는 법', p: ['{mail}로 아래 내용을 보내 주십시오. 영수증 번호는 영수증 메일의 「Receipt #」 줄에 있습니다.'], li: ['@form'], after: ['카드 번호나 비밀번호는 보내지 마십시오. 저희는 묻지 않습니다.'] },
      { h: '신청한 뒤', p: ['영업일 {reply}일 안에 답해 드립니다. {days}일 안의 쓰지 않은 상품이면 신청을 받은 날부터 영업일 {reply}일 안에 결제한 수단으로 환불을 처리하고, 상품은 계정에서 거둡니다. 돈이 들어오는 날은 카드사나 은행에 따라 다릅니다.'] },
      { h: '카드사에 결제 취소를 청하기 전에', p: [
        '먼저 저희에게 알려 주시면 더 빨리 풀 수 있습니다. 카드사나 결제 회사를 거쳐 돈이 돌아가면 그 상품에서 남은 것을 계정에서 거둡니다. 카드사가 취소를 받아들이지 않으면 거둔 것을 돌려드립니다.',
        '이렇게 돈이 돌아간 패키지는 다시 살 수 없습니다. 저희에게 청해 환불받은 패키지는 다시 살 수 있습니다.',
        '카드사에 청한 취소에 정당한 까닭이 없고 산 금화를 이미 썼다면, 모자란 만큼 금화가 0 아래로 내려갈 수 있습니다. 먼저 알려 드리고 {days}일 동안 말씀을 듣습니다. 그 뒤에 얻는 금화가 모자란 만큼부터 채우며, 다 채울 때까지 금화를 쓸 수 없습니다. 돈으로 갚게 하지는 않습니다.',
        '정당한 까닭이 없는 취소가 두 번 있으면 새 결제를 막을 수 있습니다. 본인이 하지 않은 결제, 보호자의 동의가 없었던 결제, 받지 못했거나 문제가 있는 상품, 카드사가 받아들이지 않은 취소는 세지 않습니다. 첫 번째 때 이 규칙을 미리 알려 드리고, 막을 때는 까닭을 알려 드립니다. 청하시면 영업일 {reply}일 안에 다시 살핍니다. 게임은 계속할 수 있습니다.',
      ] },
      { h: '살 때 동의하는 것', p: ['결제하기 전에 아래 두 가지를 확인받습니다.', '「저는 성년입니다(한국 만 19세, 호주 만 18세부터. 다른 곳은 그곳의 법을 따릅니다).」', '「결제하면 상품을 곧바로 계정에 넣어 주십시오. 환불 규정을 읽었습니다. 쓰지 않은 만큼은 산 날부터 {days}일 안에 환불 규정에 따라 환불받을 수 있으며, 이 동의로 사는 곳의 법이 주는 권리가 줄지 않습니다.」'] },
      { h: '법이 정한 권리', p: ['이 규정은 사는 곳의 법이 주는 권리를 줄이지 않습니다. 그 법이 더 긴 기간이나 더 넓은 환불을 정하고 있으면 그 법을 따릅니다.', '호주 이용자에게 (호주 법이 정한 영어 문구의 번역): 저희 상품과 서비스에는 호주 소비자법에 따라 없앨 수 없는 보장이 따릅니다. 서비스에 중대한 문제가 있으면 계약을 취소하고, 쓰지 않은 부분의 환불이나 줄어든 가치의 보상을 받을 수 있습니다. 상품에 중대한 문제가 있으면 환불과 교체 가운데 고를 수 있습니다. 중대하지 않은 문제는 적절한 기간 안에 고침을 받을 수 있고, 그렇지 않으면 상품을 환불받고 서비스 계약을 취소하여 쓰지 않은 부분을 환불받을 수 있습니다. 상품이나 서비스의 문제로 생긴, 합리적으로 내다볼 수 있었던 그 밖의 손해도 보상받을 수 있습니다.', '이 보장에 따른 요청은 {seller}, {address}, {phone}, {mail}로 받습니다. 청하는 데 저희가 받는 비용은 없습니다.'] },
    ],
  },
  terms: {
    title: '이용약관',
    intro: '만인의 삼국지를 즐기는 동안 저희와 이용자가 서로 지킬 약속입니다.',
    parts: [
      { h: '1. 운영자', p: ['이 게임과 홈페이지는 호주의 개인사업자 {seller}가 운영합니다. 문의는 {mail}로 받습니다.'] },
      { h: '2. 나이와 계정', li: [
        '만 {age}세부터 이용할 수 있습니다. 가입할 때 만 {age}세 이상임을 스스로 확인하고 이 약관에 동의하게 합니다.',
        '결제는 성년만 할 수 있습니다. 한국은 만 19세, 호주는 만 18세부터이며, 다른 곳은 그곳의 법을 따릅니다. 미성년자가 보호자의 동의 없이 결제했다면 본인이나 보호자가 취소하고 환불받을 수 있습니다.',
        '계정은 본인만 쓸 수 있으며, 팔거나 빌려주거나 넘길 수 없습니다.',
        '비밀번호를 안전하게 지켜 주십시오. 다른 사람이 계정을 쓴 것 같으면 바로 알려 주십시오.',
      ] },
      { h: '3. 금화와 게임 안의 물건', li: [
        '금화, 장수, 카드, 아이템은 게임 안에서만 쓸 수 있습니다.',
        '현금으로 바꾸거나 다른 계정에 넘기거나 게임 밖에서 사고팔 수 없습니다.',
        '저희는 이용자가 이것들을 게임 안에서 쓰도록 허락합니다. 소유권을 파는 것은 아닙니다.',
      ] },
      { h: '4. 구매', p: [
        '값과 내용은 사기 전에 보여 드립니다. 상품은 결제가 확인되면 계정에 들어갑니다. 자동으로 갱신되는 상품은 없습니다.',
        '결제는 Stripe가 처리합니다. 누가 판매자인지는 결제창과 영수증에 나옵니다. 환불은 저희에게 청하시면 되며, 환불 규정을 따릅니다.',
      ] },
      { h: '5. 장수 모집', p: ['장수 모집에서는 금화를 내고 카드를 뽑습니다. 모든 계정은 똑같은 카드 {slots}장을 받고, 카드가 나오는 차례만 계정마다 다르게 섞입니다. 어떤 카드가 나올지 미리 알 수 없습니다. 뽑은 카드는 다시 들어가지 않습니다. 처음의 확률과 셈하는 법은 모집 확률 쪽에, 지금의 확률은 게임의 모집 화면에 표시합니다.'] },
      { h: '6. 하지 말아야 할 일', li: [
        '프로그램을 고치거나 자동 조작 프로그램을 쓰는 일',
        '오류를 알면서 이득을 얻는 데 쓰는 일',
        '승패를 짜고 치르거나 순위를 조작하는 일',
        '계정이나 게임 안의 물건을 돈을 받고 거래하는 일',
        '남을 괴롭히거나, 남을 사칭하거나, 불쾌한 도시 이름을 쓰는 일',
        '서버를 공격하거나 다른 사람의 이용을 방해하는 일',
      ] },
      { h: '7. 어겼을 때', p: ['어긴 정도에 맞추어 도시 이름을 바꾸거나, 부당하게 얻은 것을 거두거나, 계정을 일정 기간 또는 영구히 정지할 수 있습니다. 다른 이용자나 게임을 지키려고 곧바로 막아야 할 때가 아니면, 정지하기 전에 까닭을 알리고 말씀을 듣습니다. 영구 정지는 심하거나 거듭 어겼을 때만 합니다.', '{mail}로 다시 살펴 달라고 할 수 있습니다. 잘못 정지했다면 그동안 쓰지 못한 유료 기간을 채워 드립니다. 영구 정지된 계정에서 부정하게 얻지 않은, 사서 쓰지 않은 금화는 환불합니다.'] },
      { h: '8. 게임의 변경, 점검, 종료', li: [
        '게임의 균형을 맞추거나 고치기 위해 장수, 기술, 아이템의 내용을 바꿀 수 있습니다. 산 지 {days}일이 안 된 상품이 그 때문에 크게 나빠졌다면 이미 썼더라도 환불을 청할 수 있습니다.',
        '점검은 되도록 미리 알립니다. 급한 문제는 알리기 전에 점검할 수 있습니다.',
        '게임을 끝낼 때는 적어도 {close}일 전에 알리고, 알린 날부터 판매를 멈춥니다. 사서 쓰지 않은 금화와, 녹봉의 쓰지 않은 부분, 열려 있는 시즌 패스의 받지 않은 칸은 환불합니다. 셈하는 법은 환불 규정과 같습니다. 알린 날부터 게임이 끝나고 30일이 지날 때까지 청할 수 있습니다.',
      ] },
      { h: '9. 저작권', p: ['게임의 그림, 글, 소리, 프로그램에 대한 권리는 저희 또는 권리를 가진 이에게 있습니다. 게임 화면을 찍어 올리거나 방송하는 것은 환영합니다. 다만 저희가 만든 공식 영상처럼 보이게 하지는 말아 주십시오.'] },
      { h: '10. 책임', p: [
        '저희는 게임을 정성껏 운영하지만, 언제나 끊김이나 오류가 없다고 약속할 수는 없습니다. 법이 허락하는 범위에서, 저희가 합리적으로 내다볼 수 없었던 손해는 책임지지 않습니다.',
        '이 약관은 사는 곳의 소비자법이 주는 권리와 보장을 없애거나 줄이지 않습니다. 호주 소비자법이 정한 소비자 보장도 마찬가지입니다.',
      ] },
      { h: '11. 약관을 바꿀 때', p: ['이용자에게 불리하게 바꿀 때는 적어도 {notice}일 전에 홈페이지나 게임에서 알립니다. 약관이 바뀌면 게임에 들어올 때 다시 동의를 받습니다. 바뀐 약관에 동의하지 않으면 이용을 멈추고 계정 삭제를 청할 수 있습니다. 이때 사서 쓰지 않은 금화는 환불하며, 새 약관에 동의하지 않아도 청할 수 있습니다.'] },
      { h: '12. 따르는 법과 언어', p: ['이 약관은 호주법을 따릅니다. 다만 사는 곳의 법이 소비자에게 주는 보호와, 그곳 법원에 호소할 권리는 그대로입니다. 영어 글이 원문입니다. 여러 언어의 글이 서로 다르면 사는 곳의 법에 따라 풀며, 그 법이 이용자에게 유리하게 풀도록 정하면 그렇게 합니다.'] },
    ],
  },
  privacy: {
    title: '개인정보 처리방침',
    intro: '게임과 홈페이지가 어떤 정보를 왜 모으고, 얼마나 두며, 어떻게 지울 수 있는지 적었습니다. 개인정보를 팔지 않고, 광고에 쓰지 않습니다.',
    parts: [
      { h: '1. 누가 다루나', p: ['호주의 개인사업자 {seller}가 개인정보를 다룹니다.', '개인정보 보호책임자는 운영자 본인입니다. 물음과 요청, 불만은 {mail}이나 {phone}로 받습니다.'] },
      { h: '2. 무엇을 모으나', li: [
        '계정: 이메일, 비밀번호, 가입한 때와 마지막으로 접속한 때. 비밀번호는 알아볼 수 없게 바꾸어 저장하며 저희도 볼 수 없습니다.',
        '게임 기록: 도시 이름, 장수와 물건, 전투와 순위, 금화가 들고 난 기록.',
        '접속 기록: 인터넷 주소(IP), 접속한 시각, 서버에 보낸 요청.',
        '결제: 주문 번호, 상품, 금액과 통화, 결제 결과, 결제할 때 적은 이메일, 이름, 나라. 카드 번호는 Stripe가 직접 받으며 저희에게 오지 않습니다.',
        '동의: 나이 확인, 약관과 구매에 동의한 때와 그 글의 버전.',
        '문의: 보낸 메일의 주소와 내용.',
      ] },
      { h: '3. 왜 모으나', li: [
        '계정을 만들고 게임을 이어서 할 수 있게 하려고. 결제한 상품을 주고 환불을 처리하려고. (이용자와 맺은 약속을 지키는 데 필요합니다.)',
        '부정한 이용을 막고 오류와 장애를 고치려고. (게임을 안전하고 공정하게 운영할 정당한 이익이 있습니다.)',
        '세금 기록을 남기려고. (법이 정한 의무입니다.)',
      ] },
      { h: '4. 다른 이용자에게 보이는 것', p: ['도시 이름, 도시 레벨, 순위, 장수와 전투 기록은 게임 안의 다른 이용자에게 보입니다. 이메일은 보이지 않습니다. 도시 이름에 본명이나 연락처를 쓰지 마십시오.'] },
      { h: '5. 함께 일하는 회사와 해외 보관', p: ['아래 회사가 저희를 대신해 맡은 일에 필요한 정보만 다룹니다.'], cards: [
        { name: 'Supabase Pte. Ltd.', rows: [['연락처', 'privacy@supabase.com'], ['나라', '싱가포르 회사, 일본(도쿄)에 저장'], ['맡긴 일', '로그인, 게임 기록 보관'], ['정보', '이메일, 알아볼 수 없게 바꾼 비밀번호, 접속 기록, 게임 기록, 주문과 동의 기록'], ['기간', '6절의 기간']] },
        { name: 'Oracle Corporation', rows: [['연락처', 'oracle.com/legal/data-privacy-inquiry-form'], ['나라', '미국 회사, 일본(도쿄)에서 처리'], ['맡긴 일', '게임 서버'], ['정보', '인터넷 주소(IP), 서버에 보낸 요청, 게임하는 동안 오가는 정보'], ['기간', '접속 기록 {logs}일']] },
        { name: 'Cloudflare, Inc.', rows: [['연락처', 'dpo@cloudflare.com'], ['나라', '미국, 접속한 곳과 가까운 나라'], ['맡긴 일', '홈페이지와 게임 파일 전송, 문의 메일 전달'], ['정보', '인터넷 주소(IP), 접속한 시각과 요청, 전달하는 메일'], ['기간', '전송과 보안에 필요한 동안, Cloudflare가 정한 기간']] },
        { name: 'Plus Five Five, Inc. (Resend)', rows: [['연락처', 'privacy@resend.com'], ['나라', '미국에 저장, 일본(도쿄)에서 발송'], ['맡긴 일', '가입 확인 메일과 비밀번호 메일 발송'], ['정보', '이메일, 메일 내용, 보낸 기록'], ['기간', '30일']] },
        { name: 'Google LLC', rows: [['연락처', 'policies.google.com/privacy'], ['나라', '미국과 Google 서버가 있는 나라'], ['맡긴 일', '문의 메일함'], ['정보', '문의한 메일의 주소와 내용'], ['기간', '문의가 끝난 뒤 {mails}년, 불만이나 다툼은 3년']] },
      ], tail: [
        '결제는 Stripe(호주에서는 Stripe Payments Australia Pty Ltd, 미국 본사 Stripe, LLC)와 그 서비스인 Link가 처리합니다. 결제할 때 적은 이름, 이메일, 나라, 카드 정보와 주문 내용을 받으며, 자기 방침에 따라 스스로 책임지고 다룹니다. 미국, 아일랜드와 그 밖의 나라에서 다룰 수 있습니다. 연락처는 dpo@stripe.com입니다.',
        '위 회사들은 지원과 보안을 위해 다른 나라에서도 정보를 다룰 수 있습니다. 이 회사들과 다른 이용자에게 보이는 것(4절)을 빼면, 법이 요구하거나 허락할 때만 다른 이에게 정보를 줍니다.',
        '한국 이용자에게: 위 정보는 가입하고, 접속하고, 결제하고, 문의할 때마다 암호화한 통신으로 해외의 이 회사들에 전해집니다. 이용자와 맺은 계약을 지키는 데 필요한 위탁과 보관입니다(개인정보 보호법 제28조의8 제1항 제3호). 원하지 않으면 가입하지 않거나 계정을 지워 거부할 수 있지만, 그때는 게임을 이용할 수 없습니다.',
      ] },
      { h: '6. 얼마나 두나', li: [
        '계정과 게임 기록: 계정을 지울 때까지',
        '지운 계정의 사본: 지운 뒤 {purge}일까지, 백업까지 포함해서. 잘못 지운 계정을 되살리고 다툼을 풀기 위한 것입니다.',
        '접속 기록: {logs}일',
        '게임 안 재화의 변화 기록: 90일. 계정마다 마지막 한 줄은 계정을 지울 때까지 둡니다.',
        '결제 기록: 5년. 호주 세법이 정한 기간입니다.',
        '문의 메일: 문의가 끝난 뒤 {mails}년. 불만이나 다툼에 관한 것은 3년',
      ] },
      { h: '7. 계정을 지우려면', p: ['게임 안의 [계정 삭제]를 누르면 계정이 지워집니다. 게임에 들어갈 수 없으면 가입한 이메일로 {mail}에 「계정 삭제」라고 보내 주십시오. 본인인지 확인한 뒤 {erase}일 안에 지웁니다.', '기간이 지난 기록은 되살릴 수 없게 지웁니다.', '남은 금화와 상품도 함께 사라지므로, 받을 환불이 있으면 먼저 청해 주십시오. 계정을 지워도 법이 주는 환불 권리는 없어지지 않습니다. 마음이 바뀌면 {purge}일 안에 알려 주십시오. 그 뒤에는 되살릴 수 없습니다.', '다른 이용자의 전투 기록과 달성 기록에 적힌 도시 이름은 남을 수 있습니다. 그것도 지우고 싶으면 {mail}로 알려 주십시오.'] },
      { h: '8. 이용자의 권리', p: ['자기 정보를 보여 달라거나, 고치거나, 지우거나, 사본을 달라거나, 쓰지 말라고 청할 수 있습니다. {erase}일 안에 답하며, 한국 이용자가 자기 정보를 보여 달라고 하면 10일 안에 답합니다. 사는 곳의 법이 더 많은 권리를 주면 그 권리도 그대로 쓸 수 있습니다.', '저희의 답이 충분하지 않으면 사는 곳의 감독기관에 알릴 수 있습니다. 한국은 개인정보보호위원회, 호주는 그 기관이 다룰 수 있는 일이면 개인정보 감독기관(OAIC)입니다.', '한국에서는 개인정보분쟁조정위원회(1833-6972, kopico.go.kr)와 개인정보침해신고센터(118, privacy.kisa.or.kr)에서도 도움을 받을 수 있습니다.'] },
      { h: '9. 어린 이용자', p: ['만 {age}세가 되지 않은 사람은 가입할 수 없습니다. 가입한 것을 알게 되면 계정을 닫고, 결제를 환불하고, 법에 따라 남겨야 하는 것을 뺀 정보를 지웁니다.'] },
      { h: '10. 기기에 저장하는 것', p: ['게임은 로그인 상태, 언어, 소리 크기 같은 설정과 마지막 게임 기록의 사본을 기기에 저장합니다. 이 홈페이지는 광고나 방문 추적용 쿠키를 쓰지 않습니다.'] },
      { h: '11. 안전과 변경', p: ['정보를 주고받을 때 암호화합니다. 계정 정보는 2단계 인증을 거친 관리자만 볼 수 있고, 관리자가 계정을 바꾸면 기록이 남습니다. 정보가 새어 나가 이용자에게 해가 될 수 있으면 법에 따라 알립니다.', '이 방침을 크게 바꿀 때는 적어도 {notice}일 전에 홈페이지나 게임에서 알립니다.'] },
    ],
  },
  contact: {
    title: '문의 · 사업자',
    intro: '궁금한 것, 불편한 것, 환불 신청을 모두 한 주소로 받습니다.',
    parts: [
      { h: '문의하는 곳', p: ['{mail}', '한국어나 영어로 보내 주십시오. 영업일 {reply}일 안에 답해 드립니다.'] },
      { h: '이렇게 적어 주시면 빨리 도와드릴 수 있습니다', li: [
        '게임 문제: 도시 이름, 문제가 생긴 때, 하던 일, 가능하면 화면 사진',
        '환불: 환불 쪽에 적힌 내용',
        '계정 삭제나 개인정보: 되도록 가입한 이메일에서 보내 주십시오. 쓸 수 없으면 다른 방법으로 본인을 확인합니다',
        '정지나 결제 막힘을 다시 살펴 달라는 요청: 도시 이름과 까닭',
      ], tail: ['비밀번호와 카드 번호는 보내지 마십시오.'] },
      { h: '사업자', li: ['운영: {seller}', '형태: 호주의 개인사업자', '주소: {address}', '전화: {phone} (메일로 보내시면 더 빨리 답해 드립니다)', '만드는 것: 만인의 삼국지, Windows PC용 게임'] },
    ],
  },
  odds: {
    title: '모집 확률',
    intro: '금화로 장수를 모집할 때 어떤 카드가 얼마나 나오는지 적었습니다.',
    how: '카드가 나오는 방식',
    howP: [
      '모든 계정은 똑같은 카드 {total}장을 받습니다. 장수 {officers}명의 카드가 {slots}장씩 들어 있습니다. 처음 모집할 때 차례를 한 번 섞고, 그 뒤에는 다시 섞지 않습니다.',
      '뽑은 카드는 다시 들어가지 않습니다. 끝까지 뽑으면 누구나 같은 카드를 갖게 되고, 다른 것은 나오는 차례뿐입니다.',
      '한 번에 여러 명을 모집해도 같은 차례에서 한 장씩 이어서 나옵니다. 한 명에 드는 값만 싸고 뽑는 방식은 같습니다.', '모두 뽑으려면 금화가 적어도 {all}냥 듭니다. 대부분은 그 가운데 일부만 뽑게 됩니다.',
    ],
    grades: '등급마다 나올 확률', cols: ['등급', '장수', '카드', '확률'], grade: '{g}급',
    first: '첫 카드를 뽑을 때의 확률입니다. 그 뒤로 장수마다의 확률은 「그 장수의 남은 카드 ÷ 남은 카드 전체」입니다. 처음에는 조금씩, 카드가 줄수록 크게 달라지며, {slots}장이 다 나온 장수는 0%가 됩니다. 지금의 확률은 게임의 모집 화면에서 볼 수 있습니다. C급과 D급은 모집에서 나오지 않습니다.',
    each: '첫 카드로 장수 한 명이 나올 확률은 등급과 상관없이 모두 {p}입니다. 카드 {total}장 가운데 {slots}장입니다.',
    cost: '모집에 드는 금화', costLi: '{n}명 모집: 금화 {gold}냥',
    surplus: '잉여 카드 모집',
    surplusP: ['가장 높은 레벨이 된 장수의 카드를 더 받으면 잉여 카드가 됩니다. 잉여 카드를 모아 등급을 골라 모집할 수 있습니다.'],
    surplusLi: '{g}급 카드 1장: 잉여 카드 {n}장',
    surplusTail: [
      '그 등급에서 이미 거느린 장수 가운데 한 명의 카드가 나옵니다. 가장 높은 레벨이 된 장수는 빠집니다. 받을 수 있는 장수가 모두 같은 확률이라, 4명이면 한 명에 25%입니다. 받을 수 있는 장수가 없으면 모집할 수 없고 잉여 카드도 들지 않습니다.',
      'E급은 헌제 한 명뿐이며, 헌제를 거느릴 때만 모집할 수 있습니다.',
    ],
    list: '모집에서 나오는 장수', count: '{n}명',
  },
};

const en: Legal = {
  draft: 'This is a draft. It is not final and has not been published.',
  seller: '[operator’s name · ABN — added on publication]', address: '[address — added on publication]', phone: '[phone number — added on publication]',
  write: 'Write a refund request',
  form: { subject: 'Refund request', lines: ['Email you signed up with', 'Email used for payment (where the receipt was sent)', 'City name', 'Date of purchase', 'Product', 'Amount and currency', 'Receipt number (if you have it)', 'Reason (optional)'] },
  blocked: 'Purchases are not available in {list}.',
  refund: {
    title: 'Refunds',
    intro: 'Within {days} days of purchase, we refund what you have not used. The same rule applies in every country.',
    parts: [
      { h: 'When you can get a refund', li: [
        'Gold: we refund the part you have not spent, in proportion to the price you paid. If you now hold less gold than you bought, we refund what is left; otherwise we refund all of it. We remove the gold we refund.',
        'Stipend Pack: we refund the gold you received and still hold, and the gold for days still to come, in proportion to the price you paid. The remaining days then end.',
        'Officer packs: you have not used any of the officers, gold or materials you received.',
        'Season pass: its {pass} paid rewards are claimed in order, one after another. We refund the rewards you have not claimed, in proportion to the price you paid, and close the pass. If you have claimed 5, you get back 15/{pass} of the price. We do not refund a pass after its season ends; paid rewards you reached but did not claim are sent to your in-game mail. A pass unlocked with gold is not refunded in money.',
      ] },
      { h: 'After {days} days, or after use', p: ['Tell us if any of these happened.'], li: [
        'You paid but did not receive the product.',
        'The product does not match its description or does not work properly.',
        'You did not make the payment.',
        'A minor made the payment without a parent’s or guardian’s permission.',
      ], tail: ['If the product never arrived, has a major problem or is significantly different from its description, you can choose a refund or a replacement. We may fix a minor problem first; if we cannot do so within a reasonable time, we refund you. If you bought it in Korea and it differs from its description, you can choose a refund straight away within the period set by law.', 'We refund payments you did not make and payments a minor made without permission. Either the minor or their parent or guardian can ask.', 'For these refunds we remove only what is still in your account. You do not have to make up for what has already been used.'] },
      { h: 'How to ask', p: ['Send these details to {mail}. The receipt number is on the “Receipt #” line of your receipt email.'], li: ['@form'], after: ['Do not send card numbers or passwords. We will never ask for them.'] },
      { h: 'What happens next', p: ['We reply within {reply} business days. For unused products within {days} days of purchase, we send the refund to the payment method you used within {reply} business days of your request and remove the product from your account. How soon it arrives depends on your bank or card issuer.'] },
      { h: 'Before you dispute a charge', p: [
        'Please contact us first; it is usually quicker. If your card issuer or the payment company returns the money, we remove what is left of that product from your account. If your card issuer rejects the dispute, we give back what we removed.',
        'You cannot buy a pack again if its payment was returned this way. You can buy it again if you asked us for the refund.',
        'If you dispute a charge with your card issuer without a valid reason and have already spent the gold, your balance may go below zero. We will tell you first and give you {days} days to respond. Gold you receive after that fills the shortfall first, and you cannot spend gold until it is filled. You will never have to repay it in money.',
        'After two disputes without a valid reason, we may block new purchases. We do not count payments you did not make, payments by a minor without permission, products that were missing or faulty, or disputes your card issuer rejects. We warn you about this rule after the first one and tell you why when we block purchases. If you ask, we review it within {reply} business days. You can keep playing.',
      ] },
      { h: 'What you agree to when you buy', p: ['Before you pay, we ask you to confirm two things:', '“I am an adult: at least 19 in Korea, 18 in Australia, or the age of majority where I live.”', '“Please add my purchase to my account as soon as I pay. I have read the refund policy. I can get a refund for what I have not used within {days} days of purchase, as set out in that policy. Agreeing to this does not reduce my rights under the law where I live.”'] },
      { h: 'Your rights under the law', p: ['This policy does not reduce the rights you have under the law where you live. If that law gives you a longer period or a wider right to a refund, that law applies.', 'For customers in Australia: Our goods and services come with guarantees that cannot be excluded under the Australian Consumer Law. For major failures with the service, you are entitled: to cancel your service contract with us; and to a refund for the unused portion, or to compensation for its reduced value. You are also entitled to choose a refund or replacement for major failures with goods. If a failure with the goods or a service does not amount to a major failure, you are entitled to have the failure rectified in a reasonable time. If this is not done you are entitled to a refund for the goods and to cancel the contract for the service and obtain a refund of any unused portion. You are also entitled to be compensated for any other reasonably foreseeable loss or damage from a failure in the goods or service.', 'To make a claim, contact {seller}, {address}, {phone}, {mail}. We do not charge you for making a claim.'] },
    ],
  },
  terms: {
    title: 'Terms of Service',
    intro: 'These are the promises you and we make to each other while you play.',
    parts: [
      { h: '1. Who we are', p: ['This game and website are run by {seller}, a sole trader in Australia. You can reach us at {mail}.'] },
      { h: '2. Age and accounts', li: [
        'You must be at least {age} years old to play. We ask you to confirm your age and agree to these terms when you sign up.',
        'Only adults can buy: from age 19 in Korea, 18 in Australia, and the age of majority elsewhere. If a minor pays without a parent’s or guardian’s permission, the minor or the parent or guardian can cancel the purchase and get a refund.',
        'Your account is for you alone. You may not sell, lend or transfer it.',
        'Keep your password safe, and tell us straight away if you think someone else has used your account.',
      ] },
      { h: '3. Gold and in-game items', li: [
        'Gold, officers, cards and items can only be used inside the game.',
        'They cannot be exchanged for cash, transferred to another account or traded outside the game.',
        'We give you permission to use them in the game. We do not sell you ownership of them.',
      ] },
      { h: '4. Purchases', p: [
        'We show the price and contents before you buy. Products are added to your account once payment is confirmed. Nothing renews automatically.',
        'Payments are processed by Stripe. Checkout and your receipt show who the seller is. You can ask us for a refund, which follows our refund policy.',
      ] },
      { h: '5. Recruiting officers', p: ['You spend gold to draw officer cards. Every account has the same {slots} cards; only the order is shuffled differently. You cannot know in advance which card you will get. Cards you draw do not go back in. The Recruitment Odds page shows the starting odds and how they are worked out; the recruitment screen in the game shows your current odds.'] },
      { h: '6. What you must not do', li: [
        'Modify the program or use automated play tools.',
        'Knowingly take advantage of a bug.',
        'Fix matches or manipulate rankings.',
        'Trade accounts or in-game items for money.',
        'Harass or impersonate others, or use an offensive city name.',
        'Attack the servers or stop other people from playing.',
      ] },
      { h: '7. If you break these rules', p: ['Depending on how serious it is, we may change your city name, remove what was gained unfairly, or suspend your account for a time or permanently. Unless we must act at once to protect other players or the game, we tell you why before a suspension and give you a chance to respond. We suspend an account permanently only for serious or repeated breaches.', 'You can ask for a review at {mail}. If we suspended you by mistake, we make up the paid time you lost. If an account is permanently suspended, we refund gold you bought and have not spent, unless it was gained unfairly.'] },
      { h: '8. Changes, maintenance and closure', li: [
        'We may change officers, skills and items to balance or repair the game. If that makes something you bought in the last {days} days significantly worse, you can ask for a refund even if you have used it.',
        'We announce maintenance in advance where we can. Urgent problems may need maintenance without notice.',
        'If we close the game, we will tell you at least {close} days before. Sales stop on the day we tell you. We will refund gold you bought and have not spent, the unused part of any stipend, and the unclaimed rewards of a pass for the open season, worked out as in our refund policy. You can ask from that day until 30 days after the game closes.',
      ] },
      { h: '9. Copyright', p: ['The art, text, sound and software belong to us or to the people who license them to us. You are welcome to share screenshots and stream the game, as long as it does not look like an official video from us.'] },
      { h: '10. Our responsibility', p: [
        'We run the game with care, but we cannot promise that it will never be interrupted or contain errors. To the extent the law allows, we are not responsible for losses we could not reasonably have foreseen.',
        'Nothing in these terms removes or limits the rights and guarantees that consumer law gives you where you live, including the consumer guarantees under the Australian Consumer Law.',
      ] },
      { h: '11. Changes to these terms', p: ['If a change is to your disadvantage, we will announce it on this website or in the game at least {notice} days before. When the terms change, we ask you to agree again as you enter the game. If you do not agree, you can stop playing and ask us to delete your account. We will then refund gold you bought and have not spent, and you do not need to accept the new terms to ask.'] },
      { h: '12. Law and language', p: ['Australian law applies to these terms. You keep the consumer protection of the law where you live and the right to go to court there. The English text is the original. If translations differ, we resolve the difference under the law where you live, including any rule that favours you.'] },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    intro: 'This explains what the game and website collect, why, how long we keep it and how to have it deleted. We do not sell personal information or use it for advertising.',
    parts: [
      { h: '1. Who is responsible', p: ['{seller}, a sole trader in Australia, is responsible for your personal information.', 'The operator is also the privacy officer. Send questions, requests and complaints to {mail} or call {phone}.'] },
      { h: '2. What we collect', li: [
        'Account: email, password, when you signed up and when you last logged in. Your password is stored in a scrambled form that we cannot read.',
        'Game records: city name, officers and items, battles and rankings, and how your gold was gained and spent.',
        'Connection records: internet (IP) address, time of access and requests sent to our servers.',
        'Payments: order number, product, amount and currency, result, and the email, name and country entered at checkout. Stripe collects card numbers directly; we never receive them.',
        'Agreements: when you confirmed your age and agreed to the terms or to a purchase, and which version you saw.',
        'Messages: the address and content of emails you send us.',
      ] },
      { h: '3. Why we collect it', li: [
        'To create your account, keep your progress, deliver what you buy and handle refunds. (Needed to keep our agreement with you.)',
        'To stop cheating and fix errors and outages. (We have a legitimate interest in running a safe and fair game.)',
        'To keep tax records. (Required by law.)',
      ] },
      { h: '4. What other players can see', p: ['Your city name, city level, rankings, officers and battle records are visible to other players. Your email is not. Do not use your real name or contact details as a city name.'] },
      { h: '5. Companies we work with and storage overseas', p: ['These companies work for us and handle only the information they need.'], cards: [
        { name: 'Supabase Pte. Ltd.', rows: [['Contact', 'privacy@supabase.com'], ['Where', 'Singapore company; stored in Japan (Tokyo)'], ['Work', 'Login and storage of game records'], ['Information', 'Email, scrambled password, connection records, game records, orders and agreements'], ['How long', 'The periods in section 6']] },
        { name: 'Oracle Corporation', rows: [['Contact', 'oracle.com/legal/data-privacy-inquiry-form'], ['Where', 'US company; handled in Japan (Tokyo)'], ['Work', 'Game servers'], ['Information', 'IP address, requests to our servers, information exchanged while you play'], ['How long', 'Connection records: {logs} days']] },
        { name: 'Cloudflare, Inc.', rows: [['Contact', 'dpo@cloudflare.com'], ['Where', 'United States and countries near where you connect'], ['Work', 'Delivery of the website and game files; forwarding of support email'], ['Information', 'IP address, time and content of requests, emails being forwarded'], ['How long', 'As long as needed for delivery and security, as set by Cloudflare']] },
        { name: 'Plus Five Five, Inc. (Resend)', rows: [['Contact', 'privacy@resend.com'], ['Where', 'Stored in the United States; sent from Japan (Tokyo)'], ['Work', 'Sign-up and password emails'], ['Information', 'Email address, message content, sending records'], ['How long', '30 days']] },
        { name: 'Google LLC', rows: [['Contact', 'policies.google.com/privacy'], ['Where', 'United States and other countries with Google servers'], ['Work', 'Our support mailbox'], ['Information', 'Address and content of emails you send us'], ['How long', '{mails} years after the matter is closed; 3 years for complaints and disputes']] },
      ], tail: [
        'Payments are processed by Stripe (Stripe Payments Australia Pty Ltd in Australia; its US parent is Stripe, LLC) and its service Link. They receive the name, email, country and card details you enter, and your order. They are responsible for that information under their own policies, and may handle it in the United States, Ireland and other countries. Contact: dpo@stripe.com.',
        'The companies above may also handle information in other countries for support and security. Apart from these companies and what other players can see (section 4), we give your information to others only when the law requires or allows it.',
        'For players in Korea: this information is sent overseas to these companies over encrypted connections whenever you sign up, connect, pay or contact us. This is processing and storage needed to perform our contract with you (Personal Information Protection Act, Article 28-8(1)3). You can refuse by not signing up or by deleting your account, but you cannot play without it.',
      ] },
      { h: '6. How long we keep it', li: [
        'Account and game records: until the account is deleted',
        'A copy of a deleted account: up to {purge} days after deletion, including backups, to reverse mistakes and settle disputes',
        'Connection records: {logs} days',
        'History of changes to in-game goods: 90 days. The latest entry for each account stays until the account is deleted.',
        'Payment records: 5 years, as Australian tax law requires',
        'Support emails: {mails} years after the matter is closed, or 3 years for complaints and disputes',
      ] },
      { h: '7. Deleting your account', p: ['Choose Delete account in the game to delete your account. If you cannot get into the game, email “Delete my account” to {mail} from the address you signed up with. We will confirm it is you and delete the account within {erase} days.', 'When a retention period ends, we delete the records so that they cannot be recovered.', 'Any remaining gold and products go with the account, so please ask for any refund first. Deleting your account does not take away refund rights the law gives you. If you change your mind, tell us within {purge} days; after that the account cannot be restored.', 'Your city name may remain in other players’ battle records and in the list of achievements. Email {mail} if you want it removed from there too.'] },
      { h: '8. Your rights', p: ['You can ask to see, correct, delete or receive a copy of your information, or object to how we use it. We reply within {erase} days, or within 10 days if you are in Korea and ask to see your information. If the law where you live gives you more rights, you keep those too.', 'If our answer does not resolve your concern, you can contact the authority where you live: in Korea, the Personal Information Protection Commission; in Australia, the Office of the Australian Information Commissioner (OAIC), where it has authority over the matter.', 'In Korea, you can also get help from the Personal Information Dispute Mediation Committee (1833-6972, kopico.go.kr) and the Privacy Infringement Report Center (118, privacy.kisa.or.kr).'] },
      { h: '9. Younger players', p: ['The game is not for anyone under {age}. If we learn that a younger person has signed up, we close the account, refund their purchases and delete their information, except what the law requires us to keep.'] },
      { h: '10. What is stored on your device', p: ['The game stores your login, settings such as language and volume, and a copy of your latest game record on your device. This website does not use cookies for advertising or tracking.'] },
      { h: '11. Security and changes', p: ['We encrypt information in transit. Only administrators who pass two-step verification can view account information, and any change they make to an account is recorded. If a leak could cause you harm, we will notify you as the law requires.', 'We announce major changes to this policy on this website or in the game at least {notice} days before.'] },
    ],
  },
  contact: {
    title: 'Contact & Business Details',
    intro: 'Questions, problems and refund requests all go to one address.',
    parts: [
      { h: 'Where to write', p: ['{mail}', 'You can write in English or Korean. We reply within {reply} business days.'] },
      { h: 'What helps us answer faster', li: [
        'A problem in the game: your city name, when it happened, what you were doing and, if possible, a screenshot',
        'A refund: the details listed on the refund page',
        'Account deletion or privacy: please write from the email address you signed up with if you can. If you no longer have it, we will confirm who you are another way',
        'A review of a suspension or payment block: your city name and why you think it is a mistake',
      ], tail: ['Please do not send passwords or card numbers.'] },
      { h: 'Business details', li: ['Operator: {seller}', 'Type: sole trader in Australia', 'Address: {address}', 'Phone: {phone} (email is usually quicker)', 'Product: Everyone’s Three Kingdoms, a game for Windows PC'] },
    ],
  },
  odds: {
    title: 'Recruitment Odds',
    intro: 'This page shows how often each card appears when you spend gold to recruit officers.',
    how: 'How cards are drawn',
    howP: [
      'Every account has the same {total} cards: {slots} for each of {officers} officers. They are shuffled once, when you first recruit, and never reshuffled.',
      'Cards you draw do not go back in. Anyone who draws them all ends up with the same cards; only the order differs.',
      'Recruiting several officers at once continues through the same order. Each card costs less, but cards are drawn the same way.', 'Drawing every card takes at least {all} gold, so most players will draw only a small part of them.',
    ],
    grades: 'Odds by grade', cols: ['Grade', 'Officers', 'Cards', 'Chance'], grade: '{g}',
    first: 'These are the odds for your first card. After that, an officer’s chance is that officer’s cards left divided by all cards left. It changes a little at first and more as the cards run out; once all {slots} cards of an officer are drawn, the chance is 0%. The recruitment screen in the game shows your current odds. Grades C and D do not appear in recruitment.',
    each: 'On your first card, every officer has the same chance of {p}, whatever their grade: {slots} cards out of {total}.',
    cost: 'Cost in gold', costLi: 'Recruit {n}: {gold} gold',
    surplus: 'Recruiting with surplus cards',
    surplusP: ['Cards you receive for an officer already at the highest level become surplus cards. You can trade them for a card of a grade you choose.'],
    surplusLi: 'One grade {g} card: {n} surplus cards',
    surplusTail: [
      'The card belongs to one of the officers of that grade you already have, leaving out those at the highest level. Each has an equal chance: with four such officers, 25% each. If there is no such officer, you cannot recruit and no surplus cards are used.',
      'Emperor Xian is the only grade E officer, and you must already have him to recruit at that grade.',
    ],
    list: 'Officers you can recruit', count: '{n}',
  },
};

const ALL: Record<Lang, Legal> = { ko, en };
export function legal(lang: Lang, mail: string) {
  const t = ALL[lang], seller = process.env['SITE_SELLER'] ?? t.seller;
  const address = process.env['SITE_ADDRESS'] ?? t.address, phone = process.env['SITE_PHONE'] ?? t.phone;
  for (const k of ['SITE_SELLER', 'SITE_ADDRESS', 'SITE_PHONE']) if (!DRAFT && !process.env[k]) throw new Error(`${k}(운영자 이름 · ABN · 주소 · 전화)가 없다 — 약관을 공개할 수 없다`);
  const v = { ...RULES, mail, seller, address, phone, pass: PASS_SLOTS, slots: gachaDeckBase().length.toLocaleString(lang) };
  const f = (s: string): string => fill(s, v);
  const doc = (d: Doc): Doc => ({ title: d.title, intro: f(d.intro), parts: d.parts.map((x) => ({ h: f(x.h), p: x.p?.map(f), cards: x.cards?.map((k) => ({ name: k.name, rows: k.rows.map((r) => r.map(f)) })), li: x.li?.flatMap((s) => (s === '@form' ? t.form.lines : [f(s)])), after: x.after?.map(f), tail: x.tail?.map(f) })) });
  const names = new Intl.DisplayNames([lang], { type: 'region' });
  return {
    draft: DRAFT ? t.draft : null, write: t.write, refund: doc(t.refund), terms: doc(t.terms), privacy: doc(t.privacy), contact: doc(t.contact), odds: t.odds, mail,
    blocked: fill(t.blocked, { list: new Intl.ListFormat(lang).format(BLOCKED.map((c) => names.of(c)!)) }),
    request: `mailto:${mail}?subject=${encodeURIComponent(t.form.subject)}&body=${encodeURIComponent(t.form.lines.map((l) => `${l}: `).join('\r\n'))}`,
  };
}
