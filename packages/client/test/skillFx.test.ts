/**
 * 고유기술 연출의 시간표 회귀 (2026-09-15, 2026-09-18 11.7초로, 2026-10-23 8초로, 2026-12-02 두루마리 → 죽간,
 * 2026-12-03 펼치기 1.5초 · 말기 1초).
 *
 * 8초짜리 연출은 스크린샷으로 순서를 확인할 수 없고, 스모크는 단이 **바뀌는지**만
 * 본다(길이를 다시 적으면 낡는다 — `smoke_ui.ts`의 2026-09-07 사고). 길이·겹침·
 * 떠오르고 가라앉는 모양·소리를 트는 경계는 여기서 못 박는다. `skillFxFrame()`은 DOM을 모른다.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ACTION_MS, AFTER_SEAL_MS, BURST_MS, CROSSFADE_MS, DROP_MS, DROP_SETTLE_MS, FLY_MS, RISE_MS,
  ROLLUP_MS, SEAL_AT_MS, SEAL_MS, SINK_MS, SKILL_FX_MS, SKILL_FX_SOUNDS, TENSE_MS, UNROLL_MS, skillFxFrame,
} from '../src/ui/skillFx.ts';

/**
 * 단이 시작하는 시각 — 펼치기 1.5 · 장면 4.5(1 · ⤫.5 · .5 · ⤫.5 · .5 · ⤫.5 · 1)
 * · 도장 2.3(4번이 끝나고 1 + 꾹 0.3 + 1) · 말기 1 (2026-12-03)
 */
const ACTION_AT = 1500;
const UNROLL_AT = DROP_MS + DROP_SETTLE_MS;
const BURST_AT = UNROLL_AT + UNROLL_MS;
const CAPTION_AT = ACTION_AT + 4500;
const SINK_AT = CAPTION_AT + 2300;
const at = (ms: number) => skillFxFrame(ms)!;
/** 0보다 큰 장면 번호(1부터) */
const shown = (ms: number) => at(ms).actions.flatMap((op, i) => (op > 0 ? [i + 1] : []));

test('전체 9.3초 — 펼치기 1.5 + 장면 4.5 + 도장 2.3 + 말기 1 (2026-12-03 기획자 지정 «인트로 +1초 · 아웃트로 +0.5초»)', () => {
  assert.equal(RISE_MS, 1500);
  assert.equal(SINK_MS, 1000);
  assert.deepEqual([...ACTION_MS], [1000, 500, 500, 1000]);
  assert.equal(CROSSFADE_MS, 500);
  assert.equal(SKILL_FX_MS, 9300);
  assert.notEqual(skillFxFrame(SKILL_FX_MS - 1), null);
  assert.equal(skillFxFrame(SKILL_FX_MS), null, '9.3초에 걷힌다');
});

test('도장은 마지막 장면이 끝나고 1초 뒤에 찍히고, 찍히고 1초 뒤에 말리기 시작한다', () => {
  assert.equal(SEAL_AT_MS, 1000);
  assert.equal(AFTER_SEAL_MS, 1000);
  assert.equal(at(CAPTION_AT + SEAL_AT_MS + SEAL_MS + AFTER_SEAL_MS - 1).stage, 'caption');
  assert.equal(at(CAPTION_AT + SEAL_AT_MS + SEAL_MS + AFTER_SEAL_MS).stage, 'sink');
});

test('펼치기 — 뭉치가 떨어져 쿵 → 빨라지며 굴러 펼쳐져 꽝 → 섬광 · 흔들림이 잦아든다', () => {
  assert.equal(at(0).stage, 'rise');
  assert.equal(at(0).opacity, 0, '시작 프레임엔 아직 투명');
  assert.equal(at(0).reveal, 0, '시작은 말려 있다');
  assert.ok(at(0).lift < -0.3, '위에서 시작한다');
  for (let ms = 50; ms < RISE_MS; ms += 50) {
    assert.equal(at(ms).stage, 'rise', `${ms}ms`);
    assert.deepEqual(shown(ms), [1], `${ms}ms — 1번 장면이 이미 얹혀 있다`);
    assert.equal(at(ms).label, 1, `${ms}ms — 라벨도 종이와 함께 펼쳐진다`);
    assert.equal(at(ms).caption, 1, `${ms}ms — 설명도 종이와 함께 펼쳐진다`);
    assert.ok(at(ms).reveal >= at(ms - 50).reveal, `${ms}ms에서 도로 말렸다`);
    assert.ok(at(ms).opacity >= at(ms - 50).opacity, `${ms}ms에서 옅어졌다`);
  }
  // 떨어지기 — 말린 채 내려오며 빨라진다
  for (let ms = 50; ms < DROP_MS; ms += 50) {
    assert.equal(at(ms).reveal, 0, `${ms}ms — 떨어지는 동안은 말려 있다`);
    assert.ok(at(ms).lift > at(ms - 50).lift, `${ms}ms에서 안 내려왔다`);
  }
  assert.equal(at(DROP_MS).lift, 0, '닿았다');
  assert.equal(at(DROP_MS).opacity, 1, '어둠은 닿을 때 다 짙어졌다');
  assert.ok(Math.abs(at(DROP_MS + 30).shakeX) > 0, '닿으면 흔들린다');
  // 굴러 펼쳐지기 — 끝으로 갈수록 빠르다(꽝)
  const step = (ms: number) => at(ms).reveal - at(ms - 50).reveal;
  assert.ok(step(BURST_AT - 1) > step(UNROLL_AT + 100), '끝에서 더 빨리 펼쳐진다');
  // 꽝 — 다 펼쳐진 순간 섬광 1 · 부풀었다 돌아온다
  assert.equal(at(BURST_AT).reveal, 1);
  assert.equal(at(BURST_AT).flash, 1, '다 펼쳐진 순간 섬광');
  assert.ok(at(BURST_AT).scale > 1, '부푼다');
  assert.equal(at(BURST_AT - 1).flash, 0, '그 전에는 섬광이 없다');
  for (let ms = BURST_AT + 50; ms < RISE_MS; ms += 50) {
    assert.ok(at(ms).flash < at(ms - 50).flash, `${ms}ms 섬광이 잦아든다`);
    assert.ok(at(ms).scale < at(ms - 50).scale, `${ms}ms 부푼 것이 돌아온다`);
  }
  assert.equal(at(ACTION_AT).stage, 'action', '성우가 나는 경계 — 섬광이 다 잦아든 바로 그 프레임');
  assert.equal(at(ACTION_AT).opacity, 1);
  assert.equal(at(ACTION_AT).reveal, 1, '다 펼쳐졌다');
  assert.deepEqual([at(ACTION_AT).lift, at(ACTION_AT).shakeX, at(ACTION_AT).scale, at(ACTION_AT).flash], [0, 0, 1, 0], '장면 동안은 가만히 있다');
  assert.equal(BURST_MS + UNROLL_AT + UNROLL_MS, RISE_MS);
});

test('장면은 1 · 0.5 · 0.5 · 1초 온전히, 사이사이 0.5초 겹쳐 바뀐다', () => {
  const seq: [number, number[]][] = [
    [0, [1]], [999, [1]],                // 1번 온전히 1초
    [1000, [1]], [1250, [1, 2]], [1499, [1, 2]],   // 1→2 (1000ms 프레임은 2번이 아직 0)
    [1500, [2]], [1999, [2]],            // 2번 0.5초
    [2250, [2, 3]],                      // 2→3
    [2500, [3]], [2999, [3]],            // 3번 0.5초
    [3250, [3, 4]],                      // 3→4
    [3500, [4]], [4499, [4]],            // 4번 온전히 1초
  ];
  for (const [ms, want] of seq) {
    assert.deepEqual(shown(ACTION_AT + ms), want, `장면 +${ms}ms`);
    assert.equal(at(ACTION_AT + ms).reveal, 1, '장면 동안 죽간은 다 펼쳐져 있다');
    assert.equal(at(ACTION_AT + ms).caption, 1, '장면 동안 설명이 내내 떠 있다');
  }
  // 겹치는 동안 나가는 장은 줄고 들어오는 장은 늘며, 둘의 합은 1이다
  for (const [from, start] of [[0, 1000], [1, 2000], [2, 3000]] as const) {
    for (let ms = start + 50; ms < start + CROSSFADE_MS; ms += 50) {
      const a = at(ACTION_AT + ms).actions;
      const b = at(ACTION_AT + ms - 50).actions;
      assert.ok(a[from] < b[from] && a[from + 1] > b[from + 1], `+${ms}ms`);
      assert.ok(Math.abs(a[from] + a[from + 1] - 1) < 1e-9, `+${ms}ms 합`);
    }
  }
});

test('도장 단 2.3초 — 4번 장면 · 라벨 · 설명이 그대로 남는다(죽간은 칸이 따로다)', () => {
  assert.equal(at(CAPTION_AT - 1).stage, 'action');
  assert.equal(at(CAPTION_AT).stage, 'caption');
  for (let ms = 0; ms < 2300; ms += 100) {
    const f = at(CAPTION_AT + ms);
    assert.deepEqual(shown(CAPTION_AT + ms), [4], `+${ms}ms — 4번 장면이 그대로 있다`);
    assert.equal(f.label, 1, '라벨은 처음부터 떠 있다');
    assert.equal(f.caption, 1, '설명은 처음부터 떠 있다');
  }
  assert.equal(at(SINK_AT - 1).stage, 'caption');
  assert.equal(at(SINK_AT).stage, 'sink');
});

test('말기 — 살짝 가라앉았다 빨라지며 말려 올라가고, 다 말린 뭉치가 위로 날아가며 어둠과 함께 걷힌다', () => {
  const ROLLUP_AT = SINK_AT + TENSE_MS;
  const FLY_AT = ROLLUP_AT + ROLLUP_MS;
  assert.equal(at(SINK_AT).reveal, 1);
  assert.ok(at(SINK_AT + TENSE_MS - 1).lift > 0, '가라앉는다');
  for (let ms = ROLLUP_AT + 50; ms < FLY_AT; ms += 50) {
    assert.ok(at(ms).reveal < at(ms - 50).reveal, `${ms}ms에서 안 말렸다`);
    assert.equal(at(ms).opacity, 1, '말리는 동안 어둠은 그대로');
  }
  assert.ok(at(FLY_AT - 1).reveal < 0.01, '날아가기 전에 다 말렸다');
  for (let ms = FLY_AT + 50; ms < SKILL_FX_MS; ms += 50) {
    assert.equal(at(ms).reveal, 0);
    assert.ok(at(ms).lift < at(ms - 50).lift, `${ms}ms 위로 날아간다`);
    assert.ok(at(ms).opacity < at(ms - 50).opacity, `${ms}ms 걷힌다`);
  }
  assert.ok(at(SKILL_FX_MS - 1).opacity < 0.01);
  assert.equal(at(ROLLUP_AT + 250).label, 1, '라벨은 제 불투명도를 유지하고 전체와 함께 말린다');
  assert.equal(at(ROLLUP_AT + 250).caption, 1, '설명 · 도장도 그대로 함께 말린다');
  assert.deepEqual(shown(ROLLUP_AT + 250), [4]);
  assert.equal(TENSE_MS + ROLLUP_MS + FLY_MS, SINK_MS);
});

test('성우 대사가 연출 안에서 끝난다 — 가장 긴 6.5초도', () => {
  // 대사는 `action` 단 첫 프레임(0.5초)에 튼다. 원본 최장 6.49초(KR 기준 실측).
  assert.ok(ACTION_AT + 6500 <= SKILL_FX_MS);
});

test('효과음은 그림의 그 순간에 맞춘다 — 쿵 · 굴러감 · 꽝 · 말림 · 날아감 (2026-12-03)', () => {
  const at = Object.fromEntries(SKILL_FX_SOUNDS.map((s) => [s.id, s.at]));
  const sorted = SKILL_FX_SOUNDS.map((s) => s.at);
  assert.deepEqual(sorted, [...sorted].sort((a, b) => a - b), '시각 순서로 적는다(차례로 튼다)');
  assert.ok(SKILL_FX_SOUNDS.every((s) => s.at >= 0 && s.at < SKILL_FX_MS));
  // 트는 시각 + 소리의 가장 큰 자리(실측) = 그림의 순간
  assert.equal(at.result_pop! + 50, DROP_MS, '쿵 — 떨어져 닿는 순간');
  assert.equal(at.battle_end_scroll, UNROLL_AT, '굴러가기 시작할 때');
  assert.equal(at.specialskillstart! + 250 - 150, BURST_AT, '꽝 — 다 펼쳐지는 순간(0.15초부터 튼다)');
  assert.equal(at.paper, SINK_AT + TENSE_MS, '말리기 시작할 때');
  assert.equal(at.whip! + 150, SINK_AT + TENSE_MS + ROLLUP_MS, '날아가기 시작할 때');
});
