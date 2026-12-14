/**
 * 로딩 화면이 떠 있는가 — 떠 있는 동안은 축하 연출(`Celebrate` · `CelebrateCharge`)이 시작하지 않는다 (2026-12-14 기획자).
 *
 * 로딩 화면(서버 왕복 가리개 `BusyVeil` · 순위 불러오기 `RankingLoading` · 입성 `EnterLoading`)은 왕복이 짧아도 적어도 3초 머문다.
 * 그런데 결과(완료 축하 · 구매 축하 · 장수 모집)는 왕복이 끝나는 순간 화면에 오므로, 가리개가 덜 걷혔는데 축하 음악 · 7초 연출이
 * 밑에서 시작했다 — 화면마다 막던 것(태학 · 대장간의 `useBusyVeil`, 2026-12-14)을 여기 하나로 모았다.
 *
 * 로딩 화면은 **보이는 동안**(`'off'`가 아닌 걸음 — 끝 연출까지) `useLoadingShown(true)`로 자기를 세우고, 연출은 `useLoadClear()`가
 * 참이 된 뒤에야 시작한다. **한 번 시작한 연출은 그 뒤 로딩 화면이 떠도 멈추지 않는다**(시작만 막는다).
 */

import { useEffect, useState, useSyncExternalStore } from 'react';

let shown = 0;
const subs = new Set<() => void>();
const emit = (): void => subs.forEach((f) => f());
const subscribe = (f: () => void): (() => void) => { subs.add(f); return () => subs.delete(f); };
const snapshot = (): boolean => shown === 0;

/** 지금 떠 있는 로딩 화면이 없는가 — 검사 · 화면 밖에서 읽을 때 */
export const loadClear = snapshot;

/** 로딩 화면이 자기를 세운다 — `on`인 동안 하나로 센다 */
export function useLoadingShown(on: boolean): void {
  useEffect(() => {
    if (!on) return undefined;
    shown += 1;
    emit();
    return () => { shown -= 1; emit(); };
  }, [on]);
}

/**
 * 연출을 시작해도 되는가 — 로딩 화면이 하나도 없을 때 참이 되고, **한 번 참이 되면 그대로 참이다**.
 * 첫 그림부터 참이 아니라 다음 프레임에 그때의 값을 다시 읽어 판정한다 — 같은 커밋에 가리개가 막 서는 경우(어느 이펙트가 먼저 돌든)에도 걸리게.
 * 그래서 로딩 화면이 없어도 연출은 한 프레임 늦게 시작한다(보이지 않는 차이다).
 */
export function useLoadClear(): boolean {
  const clear = useSyncExternalStore(subscribe, snapshot);
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (go || !clear) return undefined;
    const id = requestAnimationFrame(() => { if (snapshot()) setGo(true); });
    return () => cancelAnimationFrame(id);
  }, [clear, go]);
  return go;
}
