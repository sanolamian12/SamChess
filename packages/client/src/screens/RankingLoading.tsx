/**
 * 랭킹 화면의 전용 로딩 화면 (2026-09-22).
 *
 * 랭킹은 들어가는 순간 서버를 부른다 — 메뉴는 `GET /ranking/mine`(내 순위 셋), 세 판은
 * `GET /ranking`(상위 목록). 그동안 화면은 이미 그려져 있는데 순위 칸은 「—위」, 표는
 * 비어 있다가 **한 박자 늦게 툭 채워져** 「덜 그려진 화면」으로 읽혔다. 그래서 첫 응답이
 * 올 때까지 화면 전체를 이 판으로 덮는다.
 *
 * 규약 넷 — `BusyVeil`(서버 왕복 가리개)과 같은 생각이고, 다른 점만 적는다.
 *
 * 1. **첫 응답까지만 덮는다.** 필터·검색으로 다시 부를 때는 표가 이미 있으므로 덮지 않고
 *    표만 옅어진다(`.rk-table-wrap[data-loading]`). 검색마다 화면이 통째로 가려지면 그게
 *    더 고장처럼 보인다.
 * 2. **들어가는 순간 뜨고, 적어도 3초는 머문다** — `useRankingLoading()` (2026-12-08 기획자 — 건물 일의 로딩과 같은
 *    `LOAD_MIN_MS`). 왕복이 짧아도 시상대 장면 한 바퀴는 보여 준다.
 * 3. **가두지 않는다** — `BusyVeil`은 입력을 막지만 이 판에는 [뒤로]가 있다. 서버가
 *    멈추면 사람이 여기 갇히는데, 랭킹은 기다리지 않아도 잃는 것이 없는 화면이다.
 *    다만 **곧장 띄우지 않는다** — `BACK_AFTER_MS`(5초) 뒤에야 선다(2026-10-13 기획자 지정).
 *    보통은 그 전에 판이 걷히므로, 단추는 「오래 걸린다」는 때에만 나오는 비상구다.
 *    **걷힐 때는 흐려진다**(`LEAVE_MS`, 2026-12-11 기획자) — 툭 사라지지 않고 밑의 화면이 밝게 떠오른다. 건물 진입 인트로가
 *    검게 가라앉은 뒤 이 판이 떠오르고, 순위를 다 받으면 이 판이 걷히며 대자보가 드러나는 흐름이다(`EnterIntro`의 `dark`).
 * 4. **실패해도 걷힌다** — 응답이 오든 오류든 「끝났다」면 판은 물러나고, 순위 「—」·
 *    「불러오지 못했다」 안내는 원래 화면이 그대로 말한다.
 *
 * 그림은 시상대 위 검은 실루엣 셋(1등 학맹 · 2등 정보 · 3등 조운)에 무대 조명이 왔다 갔다 하는 장면이다
 * (`LoadScene`의 `ranking`, 2026-12-08 기획자 — 옻칠 판 · 황금 원반 · 메달을 걷었다).
 */

import { useEffect, useRef, useState } from 'react';
import { LoadScene } from './LoadScene.tsx';
import { LOAD_MIN_MS } from './BusyVeil.tsx';
import { useLoadingShown } from './loadGate.ts';

/** [뒤로]는 판이 뜨고 이만큼 지나야 선다 — 규약 3 */
const BACK_AFTER_MS = 5000;

/** 걷히는 길이(ms) — `.rk-loading[data-leaving]`의 애니메이션 길이와 같은 값 */
const LEAVE_MS = 700;

/** 기다리는 중(`waiting`)을 「지금 로딩 화면을 보여야 하는가」로 바꾼다 — 규약 2. `'leaving'`은 흐려지며 걷히는 중 */
export function useRankingLoading(waiting: boolean): 'on' | 'leaving' | null {
  // 들어오는 순간 기다리는 중이면 첫 그림부터 덮는다 — 한 프레임이라도 덜 그려진 화면이 비치지 않게
  const [shown, setShown] = useState(waiting);
  const shownAt = useRef(waiting ? performance.now() : 0);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (waiting) {
      if (shown) return;
      shownAt.current = performance.now();
      setShown(true);
      return;
    }
    if (!shown || leaving) return;
    const left = LOAD_MIN_MS - (performance.now() - shownAt.current);
    const id = setTimeout(() => setLeaving(true), Math.max(0, left));
    return () => clearTimeout(id);
  }, [waiting, shown, leaving]);

  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => { setShown(false); setLeaving(false); }, LEAVE_MS);
    return () => clearTimeout(id);
  }, [leaving]);

  return shown ? (leaving ? 'leaving' : 'on') : null;
}

export function RankingLoading({ backLabel, onBack, leaving = false }: {
  backLabel: string;
  /** 흐려지며 걷히는 중 */
  leaving?: boolean;
  onBack: () => void;
}): React.JSX.Element {
  useLoadingShown(true);   // 걷히는 연출까지 — 축하 연출은 그 뒤에 시작한다(`loadGate.ts`)
  const [backShown, setBackShown] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setBackShown(true), BACK_AFTER_MS);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className="rk-loading" data-modal="rankingLoading" data-leaving={leaving ? '' : undefined} role="status" aria-live="polite">
      <LoadScene kind="ranking" />
      {/* 금빛 두루마리(`ui/btn-alert.png`, 농지 [도적단 퇴치]와 같은 그림). `.btn`을 안 붙인다 — 목판 규칙이 덮는다.
          판 아래 고정 자리에 선다 — 흐름에 넣으면 단추가 나타나는 순간 판이 위로 밀린다 */}
      {backShown && (
        <button className="rk-loading-back" data-action="rankingLoadingBack" onClick={onBack}>{backLabel}</button>
      )}
    </div>
  );
}
