/**
 * 고유기술 발동 연출 — 죽간 (2026-09-15 두루마리로 전면 개편 → **2026-12-02 세로로 펼치는 죽간**, 기획자 지정)
 *
 * **2026-12-02** — 가로 두루마리는 크기가 화면 폭에 묶였다. 이제 프레임(1:2 고정)의 **가로 94% × 세로 80%,
 * 가운데**에 죽간 상자를 고정하고(어느 기기에서나 같은 모양), 죽간 위 흰 종이에 위에서부터 **라벨 → 장면 →
 * 설명 · 도장**을 겹치지 않게 쌓는다. 떠오르기 · 가라앉기는 「말린 뭉치가 위에서 아래로 굴러 내려가며 펼쳐지기 ·
 * 거꾸로 말려 올라가기」가 됐다(`reveal`). 그림은 `skills/jiandu-{mat,paper,roll}.webp`(`build_skill_jiandu`).
 * 라벨 · 설명은 **처음부터** 종이와 함께 펼쳐져 내내 떠 있고, 4번 장면이 끝나고 1초 뒤 도장, 찍히고 1초 뒤 말린다 —
 * 합계 7.8초(펼치기 0.5 + 장면 4.5 + 도장 단 2.3 + 말기 0.5).
 *
 * **2026-12-03** — 「빨리 펴졌다 접혀 옛 두루마리의 『과광-』 하는 웅장함이 없다」(기획자). 펼치기를 **1.5초**(뭉치가 떨어져 쿵 →
 * 빨라지며 굴러 펼쳐져 꽝 → 섬광 · 흔들림), 말기를 **1초**(살짝 가라앉았다 → 빨라지며 말려 올라감 → 뭉치가 위로 날아감)로 —
 * 합계 **9.3초**. 상자째 움직이는 몫은 `lift` · `shakeX/Y` · `scale` · `flash`이고 난수를 안 쓴다(시간표가 그대로 고정된다).
 * 아래 표의 「두루마리」 · 8초는 그 앞의 기록이다.
 *
 * **4단으로 이어지고, 도는 동안 내내 판이 멈춘다** — 시간도 흐르지 않고 입력도
 * 받지 않는다. 고유기술은 턴을 소비하지 않아서(GDD §3.4) 연출 직후 곧바로
 * 이동·공격이 이어지는데, 그 사이에 화면이 바뀌면 볼 겨를이 없다.
 *
 * | 단 | 무엇 | 길이 | 소리 | 원본 |
 * |---|---|---|---|---|
 * | `rise` | **다 펴진** 두루마리가 장면 1번을 얹은 채 살짝 떠오르며 나타난다 | 0.5초 | 시작 효과음 | `public/skills/scroll.webp` 띠의 끝 칸 |
 * | `action` | 종이 위 기술 장면 1 · 2 · 3 · 4 (1 / 0.5 / 0.5 / 1초), 사이사이 0.5초씩 겹쳐 바뀐다 | 4.5초 | **성우 대사** | `public/skills/action/{기술id}/{n}.jpg` |
 * | `caption` | 4번이 사라지는 1초 동안 라벨·효과 설명이 떠오르고, 1.2초에 도장이 0.3초 동안 찍히고, **찍힌 뒤 1초** | 2.5초 | — | `public/skills/{기술id}.jpg` |
 * | `sink` | 그 모습 그대로 살짝 가라앉으며 사라진다 | 0.5초 | — | — |
 *
 * 합계 **8초**. 이력 — 2026-09-15 8.2초 → 09-18 11.2초 → 같은 날 11.7초 → **2026-10-23 8초**
 * (기획자 지정: 「펴고 말기가 느려 보인다」 — 1.6초씩 걸리던 펴기 · 말기를 **다 펴진 채 0.5초 페이드 인 · 아웃**으로
 * 바꾸고, 설명은 도장이 찍히고 1초 뒤 사라진다 — 처음엔 0.5초였다가 「살짝 급하다」로 1초). 전투와 장수 일람의 [발동 영상 보기]가 같은 시간표다.
 * 대사(4~6.5초, `assets/Audio/Specialskills/`)는 2단 첫 프레임(0.5초)에 틀어 7.0초 안에 끝난다 — 그래서 대사를 트는 자리가
 * 씬(`BattleScene`)이 아니라 **이 시간표**다. 씬이 시전 즉시 틀면 앞서 나온다.
 *
 * 두루마리 띠(16칸)는 `tools/build_portraits.py`가 그대로 굽는다 — 이제는 **끝 칸 하나만** 보인다. 펴는 칸을
 * 되살릴 때는 2026-10-23 이전의 이 파일(`SCROLL_OPEN` · 펴진 폭으로 장면 자르기)을 꺼낸다.
 *
 * ────────────────────────────────────────────────────────────────
 * 옛 연출에서 걷어낸 것
 * ────────────────────────────────────────────────────────────────
 *
 * 시전자 얼굴(2초) → 기술 배너(4초) → 일회성 그림(`vfx/A..G`, 있는 기술만)이었다.
 * **일회성 그림은 고유기술에서 연결을 끊었다** — 모든 기술이 같은 두루마리로 돈다
 * (`tools/extract_data.py`의 `STATUS_FX_ONESHOT_RETIRED`). 책략의 일회성은 그대로다.
 *
 * ────────────────────────────────────────────────────────────────
 * 두루마리는 띠 한 장의 `background-position`으로 넘긴다 ★
 * ────────────────────────────────────────────────────────────────
 *
 * 0.1초마다 한 `<img>`의 `src`를 바꾸면, 캐시에 있어도 디코딩이 한 박자 늦는 칸에서
 * **빈 프레임이 비친다.** 그래서 16장을 겹쳐 두고 on/off로 넘기다가(2026-09-15)
 * 2026-09-18에 원본이 움직이는 그림 한 장(`scroll_anim.webp`)으로 바뀌며 **16칸 가로
 * 띠 한 장**이 됐다 — 액션 시트와 같은 기법이고, 받는 것도 한 번이다.
 *
 * **움직이는 그림을 그대로 틀지 않는다.** 거꾸로(말기) 못 틀고, 같은 주소로 다시
 * 틀면 처음부터 안 돌며, 안 보이는 동안 시계가 가는지가 브라우저마다 달라 이
 * 시간표와 맞출 수 없다. 원본은 도구(`tools/build_portraits.py`)만 읽는다.
 * 그래도 **처음 받는 순간**은 못 피하므로 전투를 열 때 `preload()`로 미리 받는다.
 *
 * 그림이 없으면(에셋은 리포에 없다) 그 그림만 비고 시간은 그대로 간다.
 * 라벨이 없으면 기술 이름을 글자로 대신 쓴다.
 *
 * ────────────────────────────────────────────────────────────────
 * 시스템 대화는 연출이 끝나고 나온다
 * ────────────────────────────────────────────────────────────────
 *
 * 배경이 어두워진 상태에서 말풍선이 지나가 **글자가 묻혔다**(기획자 지적 2026-08-13).
 * 그래서 `active`인 동안에는 씬이 `SystemLog`를 갱신하지 않는다.
 */

import { jianduUrl, sealUrl, skillActionUrl, skillArtUrl } from './art.ts';
import { currentLang } from '../i18n/index.ts';
import { fontFloorPx } from '../screens/fontFloor.ts';

/**
 * 펼치기 1.5초 (2026-12-03 기획자 — 「0.5초는 빨라 옛 두루마리의 『과광-』 하는 웅장함이 없다」, 인트로 +1초):
 * 말린 죽간이 위에서 **떨어져**(`DROP_MS`) 쿵 → 잠깐 숨 → **빨라지며 굴러 펼쳐져**(`UNROLL_MS`) 바닥에 꽝 →
 * 섬광 · 흔들림이 잦아든다(`BURST_MS`).
 */
export const DROP_MS = 350;
export const DROP_SETTLE_MS = 50;
export const UNROLL_MS = 850;
export const BURST_MS = 250;
export const RISE_MS = DROP_MS + DROP_SETTLE_MS + UNROLL_MS + BURST_MS;
/**
 * 말기 1초 (2026-12-03, 아웃트로 +0.5초): 살짝 가라앉았다가(`TENSE_MS`) **빨라지며 말려 올라가고**(`ROLLUP_MS`)
 * 다 말린 뭉치가 위로 날아가며 어둠과 함께 걷힌다(`FLY_MS`).
 */
export const TENSE_MS = 150;
export const ROLLUP_MS = 600;
export const FLY_MS = 250;
export const SINK_MS = TENSE_MS + ROLLUP_MS + FLY_MS;
/** 떨어지기 시작하는 높이 · 날아가는 높이 — 죽간 상자 높이 비율(위가 −) */
const DROP_FROM = -0.55;
const FLY_TO = -0.6;
/** 가라앉는 깊이 · 꽝 할 때 부푸는 몫 · 흔들림 폭(상자 폭 비율) */
const TENSE_DIP = 0.015;
const BURST_POP = 0.035;
const LAND_SHAKE = 0.012;
const BURST_SHAKE = 0.018;
/**
 * 기술 장면 넉 장이 **온전히** 보이는 길이 (기획자 지정 «1초 · 0.5초 · 0.5초 · 1초»).
 * 떠오르고 바뀌고 사라지는 시간은 여기 들지 않는다 — 아래 둘과 떠오르기가 따로 맡는다.
 */
export const ACTION_MS = [1000, 500, 500, 1000] as const;
/** 장면 사이 겹쳐 바뀌는 시간 — 1→2 · 2→3 · 3→4 (2026-09-18 기획자 지정 «0.5초 정도») */
export const CROSSFADE_MS = 500;
/**
 * 도장 — 마지막 장면(4번)이 끝나고 `SEAL_AT_MS` 뒤에 찍히기 시작해 `SEAL_MS` 동안 「꾹」(2026-12-02 기획자 지정 «1초 뒤»).
 * `caption` 단은 이 기다림 · 도장 · 그 뒤 한 박자다. CSS(`.fx-seal`)는 이 두 값을
 * `--fx-seal-at` · `--fx-seal-ms`로 받는다 — 숫자를 CSS에 다시 적으면 한쪽만 낡는다
 */
export const SEAL_AT_MS = 1000;
export const SEAL_MS = 300;
/** 도장이 다 찍히고 말기 시작할 때까지 (2026-10-23 «0.5초» → 같은 날 «살짝 급하다» 1초 → 2026-12-02에도 1초) */
export const AFTER_SEAL_MS = 1000;

const ACTION_TOTAL_MS = ACTION_MS.reduce((a, b) => a + b, 0) + CROSSFADE_MS * (ACTION_MS.length - 1);
const CAPTION_TOTAL_MS = SEAL_AT_MS + SEAL_MS + AFTER_SEAL_MS;
/** 연출 전체 — 이만큼 판이 멈춘다 */
export const SKILL_FX_MS = RISE_MS + ACTION_TOTAL_MS + CAPTION_TOTAL_MS + SINK_MS;

export type SkillFxStage = 'rise' | 'action' | 'caption' | 'sink';

export type ActionOpacities = readonly [number, number, number, number];

export interface SkillFxFrame {
  stage: SkillFxStage;
  /**
   * 기술 장면 넉 장 각각의 불투명도(0이면 안 보인다). 겹쳐 바뀌는 동안은 **두 장**이
   * 함께 0보다 크다 — 나가는 장이 `1 − p`, 들어오는 장이 `p`.
   */
  actions: ActionOpacities;
  /** 죽간이 위에서부터 펼쳐진 몫(0 ~ 1). 펼칠 때 0 → 1, 말 때 1 → 0. 그 경계에 말린 뭉치가 선다 */
  reveal: number;
  /**
   * 효과 설명 칸의 불투명도 — 2026-12-02부터 처음부터 1(첫 장면과 함께 펼쳐져 내내 떠 있다, 기획자 지정).
   * 도장은 이 칸 안에 있되 제 애니메이션(`caption` 단)으로만 나타난다
   */
  caption: number;
  /** 라벨의 불투명도 — 2026-12-02부터 처음부터 1(종이와 함께 펼쳐진다, 기획자 지정). 그 전에는 설명과 함께 떠올랐다 */
  label: number;
  /** 연출 전체의 불투명도. `rise`에서 0 → 1, `sink`에서 1 → 0 */
  opacity: number;
  /** 죽간 상자의 세로 밀림 — 상자 높이 비율, 아래가 +. 떨어지기 · 가라앉기 · 날아가기 */
  lift: number;
  /** 흔들림 — 상자 폭 비율. 떨어져 닿을 때와 다 펼쳐져 꽝 할 때만 0이 아니다 */
  shakeX: number;
  shakeY: number;
  /** 상자의 크기 배율 — 꽝 할 때 부풀었다 돌아온다 */
  scale: number;
  /** 섬광(0 ~ 1) — 다 펼쳐지는 순간 1에서 잦아든다 */
  flash: number;
}

/** 바깥 몫(`lift` · `shake` · `scale` · `flash`)이 가만히 있는 값 */
const STILL = { lift: 0, shakeX: 0, shakeY: 0, scale: 1, flash: 0 } as const;

/** 잦아드는 흔들림 — `q`(0 → 1) 동안 여섯 번 반 흔들린다. 난수 없이 정해진 모양이라 시간표가 그대로 고정된다 */
function shake(q: number, amp: number): { shakeX: number; shakeY: number } {
  const a = amp * (1 - q) * (1 - q);
  return { shakeX: a * Math.sin(q * Math.PI * 13), shakeY: a * 0.6 * Math.cos(q * Math.PI * 11) };
}

/** `n`번(0부터) 장면은 `op`, `m`번은 `op2`, 나머지 0 */
function actionsOf(n: number, op: number, m = -1, op2 = 0): ActionOpacities {
  const a = [0, 0, 0, 0];
  if (n >= 0) a[n] = op;
  if (m >= 0) a[m] = op2;
  return a as unknown as ActionOpacities;
}

/**
 * 시전 후 `elapsedMs`가 지났을 때 무엇을 보여 주나. 끝났으면 `null`.
 *
 * **시간표는 이 함수 하나가 정한다** — DOM을 모르므로 `test/skillFx.test.ts`가
 * 8초를 통째로 훑어 고정한다.
 */
export function skillFxFrame(elapsedMs: number): SkillFxFrame | null {
  let t = Math.max(0, elapsedMs);
  if (t < RISE_MS) {
    // 1번 장면을 얹은 죽간 — 라벨 · 설명도 종이 위에 이미 있고 펼쳐지는 만큼 드러난다
    const base = { stage: 'rise', actions: actionsOf(0, 1), caption: 1, label: 1 } as const;
    if (t < DROP_MS) {
      // 말린 뭉치가 위에서 떨어진다 — 중력처럼 빨라진다. 어둠도 이 동안 짙어진다
      const p = t / DROP_MS;
      return { ...base, ...STILL, reveal: 0, opacity: p, lift: DROP_FROM * (1 - easeIn(p)) };
    }
    if (t < DROP_MS + DROP_SETTLE_MS + UNROLL_MS) {
      // 쿵 — 닿은 흔들림이 잦아드는 동안 숨을 한 번 고르고, 빨라지며 굴러 펼쳐진다(끝에서 가장 빠르다 — 꽝)
      const land = t - DROP_MS;
      const p = Math.max(0, land - DROP_SETTLE_MS) / UNROLL_MS;
      const s = land < 200 ? shake(land / 200, LAND_SHAKE) : { shakeX: 0, shakeY: 0 };
      return { ...base, ...STILL, ...s, reveal: easeIn(p), opacity: 1 };
    }
    // 꽝 — 다 펼쳐진 순간 섬광이 터지고 상자가 부풀었다 돌아오며 흔들린다
    const q = (t - DROP_MS - DROP_SETTLE_MS - UNROLL_MS) / BURST_MS;
    const decay = (1 - q) * (1 - q);
    return { ...base, ...STILL, ...shake(q, BURST_SHAKE), reveal: 1, opacity: 1, scale: 1 + BURST_POP * decay, flash: decay };
  }
  t -= RISE_MS;
  if (t < ACTION_TOTAL_MS) {
    const frame = (actions: ActionOpacities): SkillFxFrame =>
      ({ stage: 'action', actions, reveal: 1, caption: 1, label: 1, opacity: 1, ...STILL });
    // 온전히 · 겹쳐 바뀜 · 온전히 · … 순서로 훑는다. 마지막 장 뒤에는 겹침이 없다
    let u = t;
    for (let n = 0; n < ACTION_MS.length; n++) {
      if (u < ACTION_MS[n]!) return frame(actionsOf(n, 1));
      u -= ACTION_MS[n]!;
      if (u < CROSSFADE_MS) {
        const p = u / CROSSFADE_MS;
        return frame(actionsOf(n, 1 - p, n + 1, p));
      }
      u -= CROSSFADE_MS;
    }
  }
  t -= ACTION_TOTAL_MS;
  if (t < CAPTION_TOTAL_MS) {
    // 4번 장면이 끝난 모습 그대로 1초 → 도장 → 1초. 장면 · 라벨 · 설명은 **남는다**(2026-12-02 — 죽간은 칸이 따로라
    // 4번을 걷으면 종이 한가운데가 빈다. 그 전 두루마리는 같은 칸이라 4번이 사라지며 설명과 맞바뀌었다)
    return { stage: 'caption', actions: actionsOf(ACTION_MS.length - 1, 1), reveal: 1, caption: 1, label: 1, opacity: 1, ...STILL };
  }
  t -= CAPTION_TOTAL_MS;
  if (t < SINK_MS) {
    // 설명 · 도장 · 라벨까지 **그 모습 그대로** 말린다
    const base = { stage: 'sink', actions: actionsOf(ACTION_MS.length - 1, 1), caption: 1, label: 1 } as const;
    if (t < TENSE_MS) {
      // 살짝 가라앉으며 힘을 모은다
      return { ...base, ...STILL, reveal: 1, opacity: 1, lift: TENSE_DIP * easeOut(t / TENSE_MS) };
    }
    if (t < TENSE_MS + ROLLUP_MS) {
      // 아래에서 위로 말려 올라간다 — 떠날 때 느리다가 빨라진다. 가라앉았던 자리는 그 사이 돌아온다
      const p = (t - TENSE_MS) / ROLLUP_MS;
      return { ...base, ...STILL, reveal: 1 - easeIn(p), opacity: 1, lift: TENSE_DIP * (1 - p) };
    }
    // 다 말린 뭉치가 위로 날아가며 어둠과 함께 걷힌다
    const q = (t - TENSE_MS - ROLLUP_MS) / FLY_MS;
    return { ...base, ...STILL, reveal: 0, opacity: 1 - q, lift: FLY_TO * easeIn(q) };
  }
  return null;
}

const easeOut = (p: number): number => 1 - (1 - p) * (1 - p);

/**
 * 효과음 — 쿵 · 굴러감 · 꽝 · 말림 · 날아감에 맞춘다 (2026-12-03 기획자 «효과음도 애니메이션에 맞춰»).
 * `at`은 **트는** 시각이다 — 소리마다 가장 큰 자리가 앞머리에서 떨어져 있어(실측, 50ms 창의 RMS) 그만큼 앞당겨 튼다.
 * 그 전에는 `specialskillstart` 하나를 첫 프레임에 틀었다.
 */
export interface SkillFxSound {
  at: number;
  id: 'result_pop' | 'battle_end_scroll' | 'specialskillstart' | 'paper' | 'whip';
  /** 소리의 이 자리(초)부터 */
  from?: number;
  volume?: number;
}
const LAND_AT = DROP_MS;
const BURST_AT = DROP_MS + DROP_SETTLE_MS + UNROLL_MS;
const SINK_AT = RISE_MS + ACTION_TOTAL_MS + CAPTION_TOTAL_MS;
export const SKILL_FX_SOUNDS: readonly SkillFxSound[] = [
  // 쿵 — 가장 큰 자리가 50ms
  { at: LAND_AT - 50, id: 'result_pop', volume: 0.9 },
  // 굴러 펼쳐짐 — 처음 0.2초에 감기는 소리, 0.8초부터 커진다 → 빨라지는 끝(꽝)과 겹친다
  { at: DROP_MS + DROP_SETTLE_MS, id: 'battle_end_scroll', volume: 0.8 },
  // 꽝 — 기술 시작음. 가장 큰 자리가 250ms라 0.15초부터 틀어 100ms 앞당긴다
  { at: BURST_AT - 100, id: 'specialskillstart', from: 0.15 },
  // 말려 올라감 — 가장 큰 자리 400ms가 말림 한가운데에
  { at: SINK_AT + TENSE_MS, id: 'paper' },
  // 날아감 — 가장 큰 자리 150ms가 날아가기 시작하는 자리에
  { at: SINK_AT + TENSE_MS + ROLLUP_MS - 150, id: 'whip', volume: 0.7 },
];
/** 이보다 늦게 닿은 소리는 버린다 — 탭이 잠들었다 깨어 몇 초를 건너뛰면 밀린 소리가 한꺼번에 터진다 */
const SOUND_GRACE_MS = 150;
/** 다 펼쳐질 때 뭉치의 굵기(처음 대비) · 사라지기 시작하는 남은 몫 */
const ROLL_MIN = 0.35;
const ROLL_FADE = 0.12;
const easeIn = (p: number): number => p * p;

/** 단이 바뀌는 순간 씬이 소리를 틀 자리 */
export interface SkillFxCues {
  /** 1단(`rise`) 첫 프레임 — 배경음악을 붙든다 */
  start(skillId: string): void;
  /** 효과음 하나 — `SKILL_FX_SOUNDS`의 시각에 (2026-12-03) */
  sound(sound: SkillFxSound): void;
  /** 2단 첫 프레임 — 성우 대사 */
  action(skillId: string): void;
  /** 4단이 끝나 연출이 걷히는 프레임 — 붙들어 둔 배경음악을 다시 튼다 */
  end(skillId: string): void;
}

/** 효과 설명의 붓글씨체 — 언어마다 그 문자를 그릴 수 있는 것으로 (`style.css`의 `.fx-desc`) */
const BRUSH_FONT_PROBE = "1em 'Nanum Brush Script'";

export class SkillFx {
  private elapsedMs = 0;
  /** 다음에 틀 `SKILL_FX_SOUNDS`의 번호 */
  private nextSound = 0;
  private running = false;
  private skillId = '';
  private stage: SkillFxStage | null = null;

  private readonly stageEl: HTMLElement;
  /** 죽간 + 종이 — 위에서부터 `reveal`만큼만 잘라 보인다 */
  private readonly sheet: HTMLElement;
  /** 말린 뭉치 — 펼쳐진 경계에 선다 */
  private readonly roll: HTMLElement;
  /** 다 펼쳐지는 순간의 섬광 */
  private readonly flash: HTMLElement;
  private readonly actions: HTMLImageElement[] = [];
  /** 라벨 칸(두루마리 위) · 설명 칸(종이 위) — 불투명도를 시간표가 쥔다 */
  private readonly head: HTMLElement;
  private readonly card: HTMLElement;
  private readonly label: HTMLImageElement;
  private readonly name: HTMLElement;
  private readonly desc: HTMLElement;
  /** 미리 받아 둔 그림을 붙들어 둔다 — 참조가 없으면 브라우저가 디코딩본을 버린다 */
  private readonly warm: HTMLImageElement[] = [];

  private readonly root: HTMLElement;
  private readonly cues: SkillFxCues | undefined;

  // 파라미터 프로퍼티(`constructor(private readonly root…)`)를 안 쓴다 — Node 타입
  // 스트리핑이 막아 `test/skillFx.test.ts`가 이 파일을 못 불러온다(CLAUDE.md)
  constructor(root: HTMLElement, cues?: SkillFxCues) {
    this.root = root;
    this.cues = cues;
    root.classList.add('hidden');

    root.classList.add('fx-root');
    this.stageEl = el('div', 'fx-stage');
    // 그림이 없으면(에셋은 리포에 없다) 배경만 비고 시간은 그대로 간다 — 오류 처리가 필요 없다
    this.sheet = el('div', 'fx-sheet');
    const mat = el('div', 'fx-mat');
    mat.style.backgroundImage = `url(${jianduUrl.mat})`;
    const paper = el('div', 'fx-paper');
    paper.style.backgroundImage = `url(${jianduUrl.paper})`;
    this.roll = el('div', 'fx-roll');
    this.roll.style.backgroundImage = `url(${jianduUrl.roll})`;

    // 종이 위 세 칸 (2026-12-02) — 위 라벨 · 가운데 장면 · 아래 효과 설명(도장은 그 오른쪽 아래)
    const head = el('div', 'fx-head');
    this.head = head;
    this.label = el('img', 'fx-label');
    this.label.alt = '';
    // 라벨이 없으면 그림을 걷고 기술 이름을 글자로 쓴다 — 자리와 시간은 그대로다
    this.label.onerror = () => { head.dataset.noart = '1'; };
    this.name = el('div', 'fx-name');
    head.append(this.label, this.name);
    const scene = el('div', 'fx-scene');
    for (let n = 1; n <= ACTION_MS.length; n++) {
      const img = hideOnError(el('img', 'fx-action'));
      img.alt = '';
      img.hidden = true;
      this.actions.push(img);
    }
    scene.append(...this.actions);
    const caption = el('div', 'fx-card');
    this.card = caption;
    this.desc = el('p', 'fx-desc');
    const seal = hideOnError(el('img', 'fx-seal'));
    seal.alt = '';
    seal.src = sealUrl;
    seal.style.setProperty('--fx-seal-at', `${SEAL_AT_MS}ms`);
    seal.style.setProperty('--fx-seal-ms', `${SEAL_MS}ms`);
    caption.append(this.desc, seal);
    paper.append(head, scene, caption);
    this.sheet.append(mat, paper);

    this.flash = el('div', 'fx-flash');
    this.stageEl.append(this.sheet, this.roll, this.flash);
    root.replaceChildren(this.stageEl);
  }

  /**
   * 연출 중인가 — 씬이 이 값을 보고 진행·입력·**대화**를 멈춘다.
   * 4단 전부를 포함한다. 한 단만 세면 그 사이에 판이 다시 돌아 다음 행동이 겹친다.
   */
  get active(): boolean { return this.running; }

  /** 지금 어느 단인가. 스모크가 순서를 확인하는 자리다(`#fx[data-stage]`와 같다). */
  get phase(): SkillFxStage | 'idle' { return this.stage ?? 'idle'; }

  /**
   * 이번 판에 나올 수 있는 기술의 그림을 미리 받는다. 전투를 열 때 한 번 부른다.
   *
   * 시전하는 순간에 받으면 첫 재생에서 죽간이 빈 채로 펼쳐진다.
   * 죽간 · 종이 · 뭉치는 `background-image`라 화면에 뜨기 전에는 안 받으므로 여기서 함께 받는다.
   */
  preload(skillIds: Iterable<string>): void {
    const urls = [jianduUrl.mat, jianduUrl.paper, jianduUrl.roll, sealUrl];
    for (const id of new Set(skillIds)) {
      urls.push(skillArtUrl(id));
      for (let n = 1; n <= ACTION_MS.length; n++) urls.push(skillActionUrl(id, n));
    }
    for (const url of urls) {
      const img = new Image();
      img.src = url;
      this.warm.push(img);
    }
    // 붓글씨체는 전투 전 화면에서 거의 안 쓰여 처음 뜰 때 받는다 — 3초짜리 설명이
    // 대체 글꼴로 떴다 바뀌지 않게 미리 받아 둔다(없으면 조용히 넘어간다)
    void document.fonts?.load(BRUSH_FONT_PROBE).catch(() => { /* 오프라인 */ });
  }

  /**
   * @param skillName 화면 언어의 기술 이름 — 라벨 그림이 없을 때만 보인다
   * @param skillText 화면 언어의 효과 설명 — 3단에서 라벨 아래에 쓴다
   */
  play(skillId: string, skillName: string, skillText: string): void {
    // **돌던 연출이 있으면 그 칸부터 걷는다.** 보이는 칸 번호만 0으로 되돌리면 그 칸이
    // 켜진 채 남아 두루마리가 겹쳐 그려진다 — 한 묶음의 이벤트에 고유기술이 둘이면
    // (사망 시 발동 + 시전) 실제로 이어서 불린다
    this.finish(false);
    this.skillId = skillId;
    this.elapsedMs = 0;
    this.nextSound = 0;
    this.running = true;

    this.actions.forEach((img, i) => {
      img.hidden = true;
      img.style.visibility = '';
      img.src = skillActionUrl(skillId, i + 1);
    });
    delete this.label.parentElement!.dataset.noart;
    this.label.src = skillArtUrl(skillId);
    this.label.alt = skillName;
    this.name.textContent = skillName;
    this.desc.textContent = skillText;
    // 종이는 좁고 설명 길이는 언어마다 4배까지 벌어진다(한국어 최장 60자 · 포르투갈어 147자).
    // 세 칸으로 글자를 줄여 3초 안에 한 화면에 들게 한다(`style.css`의 `.fx-desc[data-len]`)
    this.desc.dataset.len = skillText.length > 80 ? 'l' : skillText.length > 40 ? 'm' : 's';
    this.root.dataset.lang = currentLang();

    this.root.style.opacity = '0';
    this.root.classList.remove('hidden', 'play');
    void this.root.offsetWidth;          // 도장 애니메이션을 다시 재생시킨다
    this.root.classList.add('play');
    this.render();
    this.fitDesc();
  }

  /**
   * 끝까지 안 기다리고 걷는다 — 장수 일람의 미리보기에서 눌러 닫을 때만 쓴다.
   * 전투는 연출을 건너뛰지 않는다(판이 멈춰 있는 동안이 곧 연출이다).
   * 걷히는 것은 같으므로 `end`를 알린다 — 붙들어 둔 배경음악이 거기서 풀린다.
   */
  stop(): void {
    if (this.running) this.finish(true);
  }

  update(deltaMs: number): void {
    if (!this.running) return;
    this.elapsedMs += deltaMs;
    this.render();
  }

  /** 지금 시각의 칸을 화면에 맞춘다. 단이 바뀌는 **바로 그 프레임에** 소리를 튼다. */
  private render(): void {
    const f = skillFxFrame(this.elapsedMs);
    if (!f) { this.finish(true); return; }

    if (f.stage !== this.stage) {
      this.stage = f.stage;
      this.root.dataset.stage = f.stage;
      if (f.stage === 'rise') this.cues?.start(this.skillId);
      if (f.stage === 'action') this.cues?.action(this.skillId);
    }
    while (this.nextSound < SKILL_FX_SOUNDS.length && SKILL_FX_SOUNDS[this.nextSound]!.at <= this.elapsedMs) {
      const s = SKILL_FX_SOUNDS[this.nextSound++]!;
      if (this.elapsedMs - s.at <= SOUND_GRACE_MS) this.cues?.sound(s);
    }
    this.place(f.reveal);
    // 페이드는 프레임마다 이어서
    f.actions.forEach((op, i) => {
      const img = this.actions[i]!;
      img.hidden = op <= 0;
      img.style.opacity = String(op);
    });
    this.card.style.opacity = String(f.caption);
    this.head.style.opacity = String(f.label);
    this.root.style.opacity = String(f.opacity);
    // 떨어지기 · 흔들림 · 꽝 — 상자째 움직인다(`translate`의 %는 상자 자신의 폭 · 높이)
    this.stageEl.style.transform = f.lift === 0 && f.shakeX === 0 && f.shakeY === 0 && f.scale === 1 ? ''
      : `translate(${(f.shakeX * 100).toFixed(2)}%, ${((f.lift + f.shakeY * 94 / 160) * 100).toFixed(2)}%) scale(${f.scale.toFixed(4)})`;
    this.flash.style.opacity = f.flash.toFixed(3);
  }

  /**
   * 설명이 칸(장면 밑)을 넘치면 글자를 줄인다 — 하한(`fontFloorPx`)에서 멈춘다(2026-12-02). 칸 크기가 죽간 상자에
   * 고정이라 언어마다 길이(한국어 최장 63자 · 포르투갈어 170자)만 다르다. 시작 크기는 `data-len`과 언어가 정한다.
   * 연출이 뜬 뒤 칸이 자리를 잡은 상태에서 잰다 — 투명해도 자리는 차지한다.
   */
  private fitDesc(): void {
    const box = this.card;
    const desc = this.desc;
    desc.style.fontSize = '';
    const floor = fontFloorPx();
    let size = parseFloat(getComputedStyle(desc).fontSize);
    // 칸의 아래 여백은 도장 자리다 — 그 몫을 빼고 잰다
    const cs = getComputedStyle(box);
    const room = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    while (desc.offsetHeight > room && size > floor) {
      size = Math.max(floor, size * 0.94);
      desc.style.fontSize = `${size}px`;
    }
  }

  /**
   * 죽간을 위에서부터 `reveal`만큼 보이고, 그 경계에 말린 뭉치를 세운다. 뭉치는 덜 펼쳐졌을수록 굵고
   * (감긴 쪽이 많다) 다 펼쳐지는 끝에서 사라진다 — 다 펼친 죽간 그림 맨 아래에 끈 매듭이 이미 있다.
   */
  private place(reveal: number): void {
    this.sheet.style.clipPath = reveal >= 1 ? '' : `inset(0 0 ${((1 - reveal) * 100).toFixed(2)}% 0)`;
    this.roll.style.top = `${(reveal * 100).toFixed(2)}%`;
    this.roll.style.setProperty('--fx-roll-k', (ROLL_MIN + (1 - ROLL_MIN) * (1 - reveal)).toFixed(3));
    this.roll.style.opacity = String(Math.min(1, Math.max(0, (1 - reveal) / ROLL_FADE)));
  }

  /** @param notify 연출이 **끝까지 돌아** 걷힐 때만 `end`를 알린다 — 새 연출이 덮을 때는 안 알린다 */
  private finish(notify: boolean): void {
    const was = this.running;
    this.running = false;
    this.stage = null;
    this.root.classList.add('hidden');
    this.root.classList.remove('play');
    delete this.root.dataset.stage;
    this.place(1);
    this.stageEl.style.transform = '';
    this.flash.style.opacity = '0';
    for (const img of this.actions) img.hidden = true;
    if (was && notify) this.cues?.end(this.skillId);
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

/** 그림이 없으면 자리만 비운다 — `hidden`은 시간표가 쥐고 있으므로 건드리지 않는다 */
function hideOnError(img: HTMLImageElement): HTMLImageElement {
  img.onerror = () => { img.style.visibility = 'hidden'; };
  return img;
}
