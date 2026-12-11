/**
 * 대자보 — 메인의 게시판 자리로 들어오면 가장 먼저 뜨는 화면 (2026-10-13 기획자 지정)
 *
 * ```
 * ┌ ← 도시로        대자보 ───────┐
 * ┌ 머리 판 ─────────────────────────┐   ← 2026-12-09 기획자: 공용 머리 판(장터 · 병영의 `.mkt-status`)에 세 칸
 * │ (승리)  6위 │ (궁궐) 21위 │ (관우) —위 │   ← 칸마다 아이콘 왼쪽 · 순위 오른쪽. 제목 「랭킹」 · 점수는 뺐다
 * └─────────────────────────────────┘
 *              (게시판 그림)
 * ┌ 명령 판 ─────────────────────┐
 * │ [ 컬렉션 ]  → 컬렉션            │
 * │ [  랭킹  ]  → 랭킹 메뉴         │
 * └─────────────────────────────┘
 * ```
 *
 * 대자보는 **랭킹과 컬렉션 둘을 담는 자리**다. 랭킹은 원래 이 자리에 있던 랭킹 메뉴
 * (`RankingScreen`)가 한 걸음 안으로 들어간 것이고, 컬렉션(`CollectionScreen`, 2026-10-13)은
 * 장수 · 병기 · 아이템을 엮어 정사 · 연의의 이야기와 잇는다. 위 판의 점수는 제 프로필에서 바로 내고,
 * 순위는 서버다. 못 닿으면 「—위」, 줄에 안 서면(컬렉션 0점 · 공격대로 0판) 「—위 (0회 참전)」처럼 짧게 —
 * 숫자를 지어내 채우지 않는다.
 *
 * 머리 판의 순위는 서버(`GET /ranking/mine` 한 번에 세 분야)이고, 그 분야 줄에 안 서면(`myScore`가 `null`) 「—위」다 — 랭킹 메뉴의 줄과 같은 판정.
 * **응답이 올 때까지** 랭킹 화면과 같은 로딩 판이 덮는다 — 한 줄만 먼저 차면 판이 들썩인다.
 */

import { CmdPanel } from './CmdPanel.tsx';
import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useState } from 'react';
import { RANK_BOARDS, collectionSummary } from '@samchess/meta';
import type { MyRanks, PlayerProfile } from '@samchess/meta';
import { currentSession } from '../meta/auth.ts';
import { fetchCollectionRanking, fetchMyRanks, fetchRanking, peekMyRanks } from '../meta/ranking.ts';
import { rankingBackdrop } from './backdrop.ts';
import { stripBackArrow } from './RankingCommon.tsx';
import { RankHead } from './RankingScreen.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { RankingLoading, useRankingLoading } from './RankingLoading.tsx';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';

export function BoardScreen({ profile, onBack, onRanking, onCollection }: {
  profile: PlayerProfile;
  onBack: () => void;
  onRanking: () => void;
  onCollection: () => void;
}): React.JSX.Element {
  useLang();
  // 대자보에 들어오는 순간 안쪽 화면의 순위까지 한 번에 받는다 — 내 순위 셋 · 세 분야 표 · 컬렉션 순위. 로딩은 여기서 한 번이고,
  // 안을 오가는 동안은 받아 둔 값을 쓴다(`meta/ranking.ts`의 「한 건물에 한 번」, 2026-12-09 기획자)
  const [ranks, setRanks] = useState<MyRanks | null>(() => peekMyRanks() ?? null);
  const [settled, setSettled] = useState(() => peekMyRanks() !== undefined);
  useEffect(() => {
    let live = true;
    void Promise.allSettled([
      fetchMyRanks().then((r) => { if (live) setRanks(r); }),   // 실패하면 순위만 「—」
      ...RANK_BOARDS.map((b) => fetchRanking(b)),
      fetchCollectionRanking(collectionSummary(profile).points),
    ]).then(() => { if (live) setSettled(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 들어올 때 한 번
  }, []);
  const veil = useRankingLoading(!settled);
  const backLabel = stripBackArrow(t('place.back'));

  return (
    <ScreenChrome
      backdrop={rankingBackdrop(profile.cityLevel)}
      // 랭킹 메뉴와 같은 틀이다 — 위 정보 판 · 바닥 명령 판의 규칙을 그대로 받는다
      className="scr-ranking scr-ranking-menu scr-board"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('main.ranking')} data={{ 'data-screen': 'board' }} />

      {/* 머리 판 — 공용 머리 판(`.mkt-status`)에 세 칸: 전투 · 도시화 · 컬렉션, 칸마다 [아이콘] … 순위 (2026-12-09 기획자). 랭킹 화면과 같은 판(`RankHead`) */}
      <RankHead profile={profile} ranks={ranks} />

      <div className="place-body">

        <CmdPanel className="rk-menu">
          <button className="btn wide" data-action="collection" onClick={onCollection}>
            <span className="lbl">{t('collection.title')}</span>
          </button>
          <button className="btn wide" data-action="ranking" onClick={onRanking}>
            <span className="lbl">{t('board.ranking')}</span>
          </button>
        </CmdPanel>
      </div>
      {veil && <RankingLoading backLabel={backLabel} onBack={onBack} leaving={veil === 'leaving'} />}
    </ScreenChrome>
  );
}
