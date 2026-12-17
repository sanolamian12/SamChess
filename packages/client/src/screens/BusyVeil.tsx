/**
 * 서버 왕복 중에 덮는 가리개 (2026-09-04 · 2026-12-08 장면으로).
 *
 * ────────────────────────────────────────────────────────────────
 * 왜 필요한가 — 「멈춘 것」과 「기다리는 것」은 다르다
 * ────────────────────────────────────────────────────────────────
 *
 * 자재 구매·도시 증축·건물 짓기는 이제 **판정을 서버가 한다**(`POST /market/materials`·
 * `/city/*`). 로컬 계산이던 시절에는 즉시 바뀌던 화면이 이제 한 왕복만큼 가만히
 * 있는데, 화면에는 **아무 신호도 없어 「눌렀는데 아무 일이 없다」로 읽힌다** —
 * 이 저장소가 「눌리는데 아무 일도 없으면 「고장인가」가 남는다」로 여러 번 적어 둔
 * 그 자리다. 단추를 잠그는 것(`busy`)은 두 번 눌리는 것만 막지 그 사실을 말하지는
 * 않는다.
 *
 * ────────────────────────────────────────────────────────────────
 * 규약
 * ────────────────────────────────────────────────────────────────
 *
 * 1. **프레임 안을 덮는다.** `.modal-back`과 같은 `position: absolute; inset: 0`이라
 *    (`ScreenChrome`의 `.scr`이 기준점) 브라우저 창이 아니라 게임 화면만 가린다.
 * 2. **입력을 막는다** — 가리개가 클릭을 먹는다. 왕복 중에 다른 단추가 눌리면
 *    「두 번 누르면 기회를 두 번 쓴다」가 다른 경로로 되살아난다.
 * 3. **자리마다 장면이 있다** (2026-12-08 기획자) — 옻칠 판 · 황금 원반 대신 그 건물의 꼬마 장수들과 금빛 붓선 위 글
 *    (`LoadScene.tsx`). 「무엇을 기다리는가」가 그림으로도 보인다.
 * 4. **부르는 쪽은 언제나 그려 두고 `busy`만 넘긴다** — 가리개가 `busy`보다 오래 살아야 해서다(아래 셋).
 *
 * 머무는 규칙은 장면마다 다르다(`TIMING`):
 * - **건물 일(⑤~⑫)은 적어도 3초** — 왕복이 짧아도 장면 한 바퀴는 보여 준다(기획자). 그동안 입력도 막는다.
 * - **매(②)는 날아드는 1초를 마친 뒤** 떠난다 — 붓선이 먼저 사라지고 매가 오른쪽 위로 날아간다.
 * - **끊긴 대전(③)도 적어도 3초** (2026-12-18 기획자) — 그 안에서 서버가 판을 데운다(AI 대전).
 * - **상대 찾기(④)는 뜸을 들여 나타난다** — 몇 초씩 걸리는 일이라 최소 시간을 걸지 않고,
 *   왕복이 짧으면 안 뜬다(번쩍임만 남는다). **막는 일은 처음부터** 하고 **보이는 것만** 늦춘다.
 */

import { useEffect, useRef, useState } from 'react';
import { LoadScene, type LoadSceneKind } from './LoadScene.tsx';
import { useLoadingShown } from './loadGate.ts';

interface VeilTiming {
  /** 이만큼 지나도 안 끝나면 그때 보인다. 그 전에는 투명한 채로 입력만 막는다 */
  showAfter: number;
  /** 한 번 보였으면 적어도 이만큼 머문다 */
  minMs: number;
  /** 끝나는 연출의 길이 — 그동안도 입력을 막는다 */
  exitMs: number;
}

/** 건물 일(⑤~⑫)이 적어도 보여 주는 시간 — 랭킹 로딩(`RankingLoading.tsx`)도 이 값을 쓴다 */
export const LOAD_MIN_MS = 3000;

const TIMING: Record<LoadSceneKind, VeilTiming> = {
  hawk: { showAfter: 0, minMs: 1000, exitMs: 1400 },
  // 끊긴 판으로 다시 — 적어도 3초(2026-12-18 기획자, 다른 로딩과 같게). AI 대전은 그 안에서 서버가 판을 데운다
  rejoin: { showAfter: 0, minMs: LOAD_MIN_MS, exitMs: 250 },
  // 최소 시간은 화면이 센다 — 판이 뜬 뒤에도 덮고 있으면 첫 안내가 가리개 밑에서 시작한다 (`TutorialBattleScreen`)
  tutorial: { showAfter: 0, minMs: 0, exitMs: 250 },
  sortie: { showAfter: 180, minMs: 600, exitMs: 250 },
  market: { showAfter: 0, minMs: LOAD_MIN_MS, exitMs: 250 },
  upgrade: { showAfter: 0, minMs: LOAD_MIN_MS, exitMs: 250 },
  collection: { showAfter: 0, minMs: LOAD_MIN_MS, exitMs: 250 },
  levelup: { showAfter: 0, minMs: LOAD_MIN_MS, exitMs: 250 },
  academy: { showAfter: 0, minMs: LOAD_MIN_MS, exitMs: 250 },
  forge: { showAfter: 0, minMs: LOAD_MIN_MS, exitMs: 250 },
  hospital: { showAfter: 0, minMs: LOAD_MIN_MS, exitMs: 250 },
  ranking: { showAfter: 0, minMs: LOAD_MIN_MS, exitMs: 250 },
};

/** `hidden` — 입력만 막고 안 보인다 · `on` — 보인다 · `leaving` — 끝나는 연출 */
export type VeilPhase = 'off' | 'hidden' | 'on' | 'leaving';

/** 기다리는 중(`busy`)을 가리개의 걸음으로 바꾼다 — 뜸 · 최소 시간 · 끝 연출을 여기 하나가 센다 */
export function useVeilPhase(busy: boolean, { showAfter, minMs, exitMs }: VeilTiming): VeilPhase {
  const [phase, setPhase] = useState<VeilPhase>(busy ? 'hidden' : 'off');
  const shownAt = useRef(0);
  useEffect(() => {
    if (busy) {
      if (phase === 'off' || phase === 'leaving') { setPhase('hidden'); return undefined; }
      if (phase === 'hidden') {
        const id = setTimeout(() => { shownAt.current = performance.now(); setPhase('on'); }, showAfter);
        return () => clearTimeout(id);
      }
      return undefined;
    }
    if (phase === 'hidden') { setPhase('off'); return undefined; }
    if (phase === 'on') {
      const left = Math.max(0, minMs - (performance.now() - shownAt.current));
      const id = setTimeout(() => setPhase(exitMs > 0 ? 'leaving' : 'off'), left);
      return () => clearTimeout(id);
    }
    if (phase === 'leaving') {
      const id = setTimeout(() => setPhase('off'), exitMs);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [busy, phase, showAfter, minMs, exitMs]);
  return phase;
}

/**
 * 화면이 가리개의 걸음을 직접 쥔다 — 가리개가 **다 걷힌 뒤에**(`'off'`) 띄울 것(완료 축하)이 있는 화면용 (2026-12-14 기획자 —
 * 「연구 중」 장면이 덜 걷혔는데 축하 음악 · 7초 연출이 시작됐다). 돌려준 값을 `BusyVeil`의 `phase`로 넘기면 둘이 같은 걸음이다
 */
export const useBusyVeil = (busy: boolean, scene: LoadSceneKind): VeilPhase => useVeilPhase(busy, TIMING[scene]);

export function BusyVeil({ busy, phase: given, scene }: {
  /** 서버를 기다리는 중인가 — 끝나도 가리개는 제 규칙만큼 더 머문다 */
  busy?: boolean;
  /** 화면이 `useBusyVeil`로 쥔 걸음 — 주면 `busy`는 안 본다 */
  phase?: VeilPhase;
  /** 어느 자리의 장면인가 */
  scene: LoadSceneKind;
}): React.JSX.Element | null {
  const own = useVeilPhase(given === undefined && busy === true, TIMING[scene]);
  const phase = given ?? own;
  // 떠 있는 동안(끝 연출까지) 축하 연출은 시작하지 않는다 — `loadGate.ts`
  useLoadingShown(phase !== 'off');
  if (phase === 'off') return null;
  return (
    <div
      className="busy-veil"
      data-modal="busy"
      data-scene={scene}
      data-phase={phase}
      role="status"
      aria-live="polite"
      onClick={(e) => e.stopPropagation()}
    >
      {phase !== 'hidden' && <LoadScene kind={scene} leaving={phase === 'leaving'} />}
    </div>
  );
}
