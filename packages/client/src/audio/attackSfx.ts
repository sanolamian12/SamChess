/**
 * 평타 효과음 — 판 위 장수 그림(액션 시트 공격 칸)이 **무엇으로 때리는가**로 고른다 (2026-10-12, 기획자 지정).
 *
 * ```
 * 주먹 · 부채          → attack_fist
 * 칼 (단검 · 곡도 · 갈고리 칼 포함) → attack_sword
 * 창 (극 · 삼지창 포함)             → attack_spear
 * 대도 · 언월도 · 도끼              → attack_heavy
 * 활                   → attack_arrow
 * 유성추(감녕)         → attack_chain
 * 그 밖(두루마리 · 붓 · 지팡이 · 몽둥이 · 채찍 · 방패 · 옥새 …) → battle_attack 그대로
 * ```
 *
 * **정본은 그림이다** — 사서(史書)의 무기가 아니다. 황충은 활을 등에 메고 있지만 옛 공격 칸은 단검 둘이라
 * 칼 소리였다(새 공격 그림을 활로 받으며 2026-12-01에 활 소리로 옮겼다). 표는 공격 칸을 눈으로 하나씩 보고 적었다.
 * 칼과 창은 2026-12-15에 갈랐다(기획자) — 그때 전원을 **지금 판에 서는 그림**(`public/anims-hd/*.webp`의 평상 0 · 공격 7 · 8 · 9칸)으로
 * 다시 봐서, 새 공격 그림을 받으며 무기가 바뀐 장위 · 마연(주먹 → 칼) · 주강(→ 칼) · 왕해(칼 → 두루마리)를 옮겼다.
 * 같은 날 대도 · 도끼를 또 갈랐다(기획자 — 「장료 · 방덕 같은 대도, 서황 · 문추 같은 도끼」, 원본 `assets/Audio/new/대도_도끼_공격.mp3`).
 * 그림을 새로 구우면 이 표도 다시 본다 — 회귀(`attackSfx.test.ts`)는 「표의 id가 실제 장수인가」만 지킨다.
 *
 * 열쇠는 장수 id가 아니라 **그림 열쇠(`artKey`)**다 — 도적 다섯이 `bandit` 한 벌을 함께 쓴다.
 *
 * **전용 공격음**(2026-12-01 기획자) — 여포 · 관우 · 장비는 공격 그림이 전용 동작(번개 · 청룡 · 사자후)이라 무기 소리 대신
 * 제 소리를 낸다(`SIGNATURE`), 조운도(2026-12-15). 원본은 `assets/Audio/new/{여포 · 관우 · 장비 · 조운}_공격.mp3`이고 `effects/signature_{그림 열쇠}.mp3`로
 * 옮겼다. 트는 시각은 다른 평타와 같은 `attackHit` — 공격 마지막 칸(공격 자세)이 뜨는 순간이다(`battle/poses.ts`).
 * 다만 넷과 대도 · 도끼는 소리가 길어 **공격 동작 안의 칸에서 먼저** 튼다(`SIGNATURE_FRAME`, 2026-12-03 기획자) — 끝나는 때를 동작의 끝에 맞춘다.
 */

import { artKey } from '../ui/art.ts';
import type { SfxId } from './sfx.ts';

export type AttackWeapon = 'fist' | 'sword' | 'spear' | 'heavy' | 'arrow' | 'chain';

const FIST = [
  'ak-chwi', 'bang-tong', 'bi-gwan', 'bi-wi', 'bong-gi', 'cho-chok', 'dong-ryang', 'dong-tak',
  'du-seup', 'eom-gang', 'ga-hu', 'gam-taek', 'gan-ong', 'gim-seon', 'go-chang', 'go-ong', 'go-ram',
  'go-sun', 'goe-wol', 'gong-ji', 'gwak-do', 'gwak-ga', 'gwak-jeok', 'gwak-sa', 'gwan-sun',
  'ha-hu-deok', 'ha-hu-geol', 'ha-hu-sang', 'hak-so', 'han-ho', 'han-hyeon', 'han-maeng', 'han-seom',
  'heo-sa', 'heon-je', 'ho-jin', 'hu-ru', 'hwang-gwon', 'i-eom', 'i-gak', 'i-i', 'i-jeok', 'i-pung',
  'i-suk', 'i-yu', 'jang-gi', 'jang-heum', 'jang-mak', 'jang-nam', 'jang-ro', 'jang-so', 'jang-song',
  'jang-wan', 'jang-yeon', 'je-gal-geun', 'je-gal-ryang', 'jeo-su', 'jeon-pung', 'jeong-bong',
  'jeong-uk', 'jin-deung', 'jin-gung', 'jin-rim', 'jin-sik', 'jo-beom', 'jo-bi', 'jo-sun', 'ma-ryang',
  'maeng-dal', 'neung-tong', 'no-so', 'o-ban', 'po-ryung', 'seo-seo', 'seo-seong', 'seol-jong',
  'sim-bae', 'son-geon', 'son-gwan', 'son-gwon', 'son-hwan', 'son-yu', 'sun-sang', 'sun-uk', 'sun-yu',
  'u-chik', 'wang-chan', 'wang-chung', 'wang-ru', 'wang-wi', 'wi-sok', 'won-yun', 'yang-an', 'yang-hoe',
  'yang-hyeon', 'yang-im', 'yang-ryeong', 'yeo-geon', 'yeom-po', 'yu-bong', 'yu-do', 'yu-gi', 'yu-goe',
  'yu-hyeon', 'yu-jang', 'yu-jong', 'yu-seon', 'yuk-jeok',
];

const SWORD = [
  'ban-jang', 'bandit', 'chae-yang', 'eom-jun', 'eom-ssang', 'gyeong-mu', 'ha-hu-eun', 'ha-hu-ran',
  'hak-maeng', 'han-yeong', 'i-gyu', 'i-myeong', 'i-ung', 'jang-hoek', 'jang-mu', 'jang-su', 'jang-wi',
  'jang-yun', 'jeong-bo', 'jeong-deok', 'jin-eung', 'jin-gi', 'jin-jang', 'jin-jin', 'jin-mu', 'jin-son',
  'jo-ha', 'jo-in', 'jo-jam', 'jo-jo', 'jo-pyo', 'ju-gang', 'ju-ryeong', 'ma-yeon', 'naeng-po', 'o-ui',
  'sa-jeong', 'sa-ma-ga', 'sa-ma-ui', 'sun-u-gyeong', 'u-geum', 'wang-cheol', 'wang-pyeong', 'won-so',
  'yang-ang', 'yang-su', 'yeo-gwang', 'yeo-sang', 'yu-bi', 'yu-byeok',
];

/** 긴 자루에 찌르는 날 — 창 · 극 · 삼지창. 언월도는 `HEAVY`다. 관우 · 여포 · 장비 · 조운은 전용음이 앞선다 */
const SPEAR = [
  'ak-jin', 'an-myeong', 'beon-gung', 'chae-mo', 'chuk-yung', 'dong-so', 'gang-yu', 'gi-ryeong', 'guk-ui',
  'gwan-hae', 'gwan-u', 'ha-hu-don', 'han-dang', 'hwang-gae', 'hyeong-do-yeong', 'i-hoe', 'i-jeon',
  'jang-bi', 'jang-hap', 'jang-im', 'jang-po', 'jo-hong', 'jo-hyu', 'jo-jin', 'jo-seong', 'jo-un',
  'ju-yeon', 'ma-cho', 'ma-dae', 'ma-deung', 'mi-bang', 'mo-gae', 'mun-bing', 'noe-dong', 'o-ran',
  'seo-yeong', 'song-heon', 'tae-sa-ja', 'yeo-po', 'yu-sun',
];

/** 무거운 날 — 도끼(위 줄) · 언월도와 큰 대도(아래). 관우의 청룡언월도는 전용음이라 안 온다 */
const HEAVY = [
  'gwak-jun', 'hu-seong', 'maeng-suk', 'mun-chu', 'seo-hwang', 'yo-hwa', 'yeo-mong',
  'an-ryang', 'bang-deok', 'eom-an', 'gong-son-chan', 'gwan-heung', 'hwa-ung', 'jang-ryo', 'jo-chang', 'ju-chang',
  'ju-tae', 'son-gyeon', 'wi-yeon',
];

// 황충은 2026-12-01 칼 → 활 (기획자) — 새 공격 그림을 활 쏘기(뽑기 > 먹이기 > 쏜 직후)로 받는다
const ARROW = ['ha-hu-yeon', 'ju-yu', 'ma-chung', 'hwang-chung'];

const CHAIN = ['gam-nyeong'];

export const ATTACK_WEAPON: ReadonlyMap<string, AttackWeapon> = new Map<string, AttackWeapon>([
  ...FIST.map((k) => [k, 'fist'] as const),
  ...SWORD.map((k) => [k, 'sword'] as const),
  ...SPEAR.map((k) => [k, 'spear'] as const),
  ...HEAVY.map((k) => [k, 'heavy'] as const),
  ...ARROW.map((k) => [k, 'arrow'] as const),
  ...CHAIN.map((k) => [k, 'chain'] as const),
]);

/** 무기 소리 대신 제 소리를 내는 장수 — 그림 열쇠 → 효과음 */
export const SIGNATURE: ReadonlyMap<string, SfxId> = new Map<string, SfxId>([
  ['yeo-po', 'signature_yeo-po'],
  ['gwan-u', 'signature_gwan-u'],
  ['jang-bi', 'signature_jang-bi'],
  ['jo-un', 'signature_jo-un'],   // 2026-12-15
]);

/**
 * 전용 공격음을 트는 칸 — 공격 동작(`ANIM.windup` — 칸 1 · 2 · 3을 두 번)의 **몇째 칸이 뜰 때**인가(0부터, 2026-12-03 기획자).
 * 장비는 첫 동작의 첫 칸, 관우는 첫 동작의 둘째 칸, 여포 · 조운(둘 다 2초 남짓)은 첫 동작의 셋째 칸. 표에 없으면 공격 자세가 뜨는 순간(`hitAt`) 그대로다.
 * 열쇠는 `SIGNATURE`와 같은 그림 열쇠다.
 */
export const SIGNATURE_FRAME: ReadonlyMap<string, number> = new Map<string, number>([
  ['jang-bi', 0],
  ['gwan-u', 1],
  ['yeo-po', 2],
  ['jo-un', 2],
]);

/**
 * 대도 · 도끼 소리(3.2초)는 휘두르는 바람이 길고 「쾅」이 2.3초에 있다 — 맞는 순간(1.5초)에 「쾅」이 오고 동작(2.3초)과 함께 끝나게
 * 앞의 바람을 이만큼 덜고 첫 칸부터 튼다. 그대로 틀면 맞은 뒤 0.8초에 터진다.
 */
const HEAVY_FROM_S = 0.8;

const isHeavy = (key: string): boolean => !SIGNATURE.has(key) && ATTACK_WEAPON.get(key) === 'heavy';

/** 소리의 몇 초부터 트는가 */
export const attackSfxFrom = (officerId: string): number => (isHeavy(artKey(officerId)) ? HEAVY_FROM_S : 0);

/** 이 장수의 평타 소리를 공격 동작의 몇째 칸에서 트는가 — `null`이면 공격 자세가 뜨는 순간 */
export function attackSfxFrame(officerId: string): number | null {
  const key = artKey(officerId);
  return SIGNATURE_FRAME.get(key) ?? (isHeavy(key) ? 0 : null);
}

/** 이 장수가 평타를 칠 때 낼 소리. 전용 소리가 먼저, 표에 없으면 예전 소리(`battle_attack`)다. */
export function attackSfxFor(officerId: string): SfxId {
  const key = artKey(officerId);
  const own = SIGNATURE.get(key);
  if (own) return own;
  const w = ATTACK_WEAPON.get(key);
  return w ? `attack_${w}` : 'battle_attack';
}
