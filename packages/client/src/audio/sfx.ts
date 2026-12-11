/**
 * 효과음 — 한 번 재생하고 끝나는 짧은 소리들.
 *
 * 원본은 `assets/Audio/effects/*.mp3`이고 `tools/build_audio.py`(`npm run audio`)가
 * `public/effects/{id}.mp3`로 그대로 옮긴다 — 파일명이 이미 영문이라 `bgm.ts`의
 * 한글→id 표 같은 것이 따로 없다, 파일 이름 자체가 id다.
 *
 * `bgm.ts`와 같은 두 가지를 그대로 따른다 — 브라우저가 첫 조작 전 자동재생을
 * 막아도 오류가 아니고(여기서는 그냥 그 한 번을 놓친다, 배경음악처럼 물고 있다가
 * 다시 틀지 않는다 — 효과음 하나 놓치는 것은 무음보다 훨씬 가볍다). 크기는 환경설정의
 * 효과음(음성) 칸이다(`volume.ts`, 2026-10-23 — 옛 끔 · 켬 스위치를 배경 음악 · 효과음 두 갈래 다섯 칸으로 갈았다).
 *
 * 같은 소리가 겹쳐 날 수 있어(같은 틱에 유닛 여럿이 움직이는 등) 캐시된 엘리먼트를
 * 그대로 재생하지 않고 **틀 때마다 복제**한다 — 하나를 재사용하면 뒤에 온 소리가
 * 앞선 소리를 끊는다.
 */

import { volumeScale } from './volume.ts';
import type { VolumeChannel } from './volume.ts';

export type SfxId =
  | 'battle_attack' | 'battle_moving' | 'battle_dead' | 'battle_spell'
  | 'attack_fist' | 'attack_sword' | 'attack_arrow' | 'attack_chain'
  | 'battle_info_click' | 'battle_command_click'
  | 'enter_barraks' | 'enter_city' | 'enter_palace' | 'enter_market' | 'build_city'
  | 'hall_click' | 'select_confirm' | 'select_option'
  | 'water'
  | 'paper' | 'ring' | 'roar2'
  | 'specialskillstart'
  | 'cardx1' | 'cardx8'
  | 'dice'
  | 'battle_collection_open' | 'battle_collection_gong' | 'battle_day_start'
  | 'hammar'
  | 'volume_arrow'
  // 책략이 닿은 소리 (2026-11-02) — 회복 반짝임 · 지원책 · 환술. `walking`은 받아 두기만 했다(이동 소리는 아직 `battle_moving`)
  | 'healing' | 'buf' | 'debuf'
  // 튜토리얼 방통 판의 불길 (2026-11-02)
  | 'fire'
  // 일기토 · 설전 (2026-11-05) — 신청 소리는 응답이 오면 끊어야 해서 `duelSound.ts`가 따로 든다
  | 'duel_refuse' | 'duel_tick' | 'duel_tick_long' | 'duel_reveal' | 'duel_turnover' | 'debate_hit'
  // 대결의 처음 · 끝 (2026-11-06 기획자) — 함성 · 말발굽(일기토) · 걸음(설전, 2026-11-11 — 원본 이름 `dual_`은 그대로) → 징 · 끝나면 환호
  | 'duel_crowd' | 'duel_hooves' | 'dual_walking' | 'duel_cheer' | 'duel_gong'
  // 축하 화면이 닫히는 소리 (2026-11-20, `Celebrate.tsx`) — 받아 두기만 했던 소리
  | 'woong'
  // 축하 화면이 열리는 소리 (2026-11-20 기획자 — 원본 `assets/Audio/new/축하.mp3`를 `effects/celebrate.mp3`로 옮겼다)
  | 'celebrate'
  // 대장간 축하 도입부의 「깡」(2026-11-21 기획자 — 원본 `assets/Audio/new/망치질.mp3`를 `effects/forge_clang.mp3`로 옮겼다)
  | 'forge_clang'
  // 도시 증축 축하 도입부의 공사 소리 넷 (2026-11-23 기획자 — 원본 `assets/Audio/new/construction_톱질 · 못질 · 해머질 · 큰못질.mp3`)
  | 'construction_saw' | 'construction_nail' | 'construction_hammer' | 'construction_bignail'
  // 장수 모집 도입부의 발걸음 — 한 사람 걸음(울림 있음, 8.6초). 3 · 5명은 시간차를 두고 둘 · 셋을 겹친다 (2026-11-25 기획자)
  | 'walking_edit'
  // 전투 결과 (2026-11-26 기획자) — 두루마리 · 글자 · 보상 줄 · 캐릭터 보상이 「쿵」 튀어나올 때마다(원본 `assets/Audio/new/결과표출.mp3`),
  // 승리 곡 0.5초 뒤의 환호(원본 `assets/Audio/new/승리_환호성.mp3`)
  | 'result_pop' | 'victory_cheer'
  // 전투 아이템 구매의 금화 분수(2026-11-27 — 임시로 합성한 금속음, `Celebrate`의 `coins`)
  | 'coin_clink'
  // 전용 공격음 (2026-12-01 기획자 — 원본 `assets/Audio/new/{여포 · 관우 · 장비}_공격.mp3`, `attackSfx.ts`의 `SIGNATURE`)
  | 'signature_yeo-po' | 'signature_gwan-u' | 'signature_jang-bi'
  // 고유기술 죽간이 굴러 펼쳐지는 · 날아가는 소리 (2026-12-03, `skillFx.ts`의 `SKILL_FX_SOUNDS`) — 받아 두기만 했던 소리
  | 'battle_end_scroll' | 'whip'
  // 건물 진입 인트로 (2026-12-11 기획자, `EnterIntro.tsx`) — 첫 장이 떠오르는 순간부터 약 2.5초. 원본을 `assets/Audio/effects/intro_{건물}.mp3`로
  // 넣으면 붙는다(여덟 다 받음, 12-11). 파일이 없으면 궁궐 · 병영 · 장터는 옛 진입음(`enter_*`)으로 물러난다(`playIntroSfx`)
  | 'intro_palace' | 'intro_barracks' | 'intro_market' | 'intro_ranking'
  | 'intro_academy' | 'intro_farm' | 'intro_hospital' | 'intro_forge'
  // 입장 하늘(`EnterSky`) — 하늘로 치솟을 때 · 메인으로 떨어질 때 두 번
  | 'intro_city';

const VOLUME = 0.8;

const templates = new Map<SfxId, HTMLAudioElement>();

function templateOf(id: SfxId): HTMLAudioElement {
  let el = templates.get(id);
  if (!el) {
    el = new Audio(`effects/${id}.mp3`);
    el.preload = 'auto';
    templates.set(id, el);
  }
  return el;
}

/**
 * 효과음 하나를 튼다. 음소거 중이거나(파일이 없어) 재생이 막히면 조용히 넘어간다.
 * 튼 소리(`HTMLAudioElement`)를 돌려준다 — 도중에 끊거나 줄일 자리(장수 모집의 건너뛰기)가 쥔다. 못 틀면 `null`.
 * `volume`(0~1, 기본값에 곱한다) · `rate`(재생 빠르기 — 높낮이도 함께 바뀐다)는 같은 소리를 여러 번 겹칠 때
 * 기계적으로 들리지 않게 흔드는 데 쓴다.
 */
export function playSfx(id: SfxId, opts: { volume?: number; rate?: number; channel?: VolumeChannel; from?: number } = {}): HTMLAudioElement | null {
  const scale = volumeScale(opts.channel ?? 'fx');
  if (scale === 0) return null;
  const el = templateOf(id).cloneNode(true) as HTMLAudioElement;
  // 칸은 기본이 효과음(음성)이다 — 환경설정의 과녁 소리만 배경 음악 칸으로 미리 들려준다(`channel`)
  el.volume = Math.min(1, VOLUME * (opts.volume ?? 1) * scale);
  if (opts.rate) { el.preservesPitch = false; el.playbackRate = opts.rate; }
  // 소리의 중간(초)부터 — 짧은 축하(2초 급)가 축하음의 「쾅」만 앞당겨 쓴다(2026-11-22)
  if (opts.from) el.currentTime = opts.from;
  void el.play().catch(() => { /* 자동재생이 막혔거나 파일이 없다 */ });
  return el;
}
