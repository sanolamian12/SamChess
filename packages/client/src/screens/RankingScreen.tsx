/**
 * 랭킹 — 전투 · 도시화 · 컬렉션 세 분야를 한 화면에서 (2026-11-20 기획자 → 2026-12-09 기획자 개편).
 *
 * ```
 * ┌ ← 대자보로          랭킹 ───────────────┐
 * ┌ 머리 판 (대자보와 같은 판 + 한 줄) ───────┐
 * │ (승리)   —위 │ (궁궐)    2위 │ (관우)   —위 │
 * │   12승 (57%) │      542 점 │      3 수집 │   ← 내 전투 승리 수(승률) · 도시화 점수 · 완성한 컬렉션 수
 * └──────────────────────────────────────┘
 * ┌ 중단 판 ──────── ︽ ───────────────────┐   ← 판 가운데 위아래 꺾쇠로 전투 → 도시화 → 컬렉션 (`PageArrow`)
 * │ 전투 랭킹                                │   ← 제목 왼쪽(용병 시장의 머리 글씨)
 * │ 어려운 승리일수록 승점이 높다              │   ← 점수 기준 한 줄(머리 판 아랫줄 글씨)
 * │ (시상대) 🏯        (승리) (수성) (승점)   │   ← 열 제목은 아이콘, 글자는 title
 * │ 🥇 낙양성   120   400   50   9,000     │
 * │ 🥈 허창     109   370   46   8,200     │   ← 1 ~ 3등만. 모자라면 「—」 줄로 자리를 잡는다
 * │ 🥉 항목 없음        —      —      —     │
 * │ [ 도시명으로 검색        ] [ 검색 ]       │   ← 7 : 3, 단추는 옥색 두루마리(`.btn.primary`)
 * │ 24 결과성   …                           │   ← 찾은 도시 하나(같은 이름 먼저). 검색 칸이 비었으면 「항목 없음」
 * └─────────────── ︾ ──────────────────────┘
 * ┌ 명령 판 ─ [ 뒤로 가기 ] ─────────────────┐
 * ```
 *
 * 옛 세 분야 화면(`RankingBoardScreen` — 1~10위 표 · 점수 셈 펼치기 · 모드 드롭다운)과 그리로 가던 단추 셋은 걷었다.
 * 표 아래의 검색은 그때그때 서버에 묻고, 나머지(내 순위 · 세 표)는 들어올 때 한 번 받아 둔 값이다(`meta/ranking.ts`의
 * 「한 건물에 한 번」 — 대자보에서 들어왔으면 대자보가 이미 받아 두었다).
 *
 * **점수는 제 프로필로, 순위만 서버에서** — 몇 등인지는 전체를 모아야 알 수 있어서다. 서버가 안 닿으면 순위 칸만 「—위」다.
 * 머리 판(`RankHead`)은 대자보(`BoardScreen`)도 쓴다 — 거기는 윗줄만(`detail` 없이).
 */

import { CmdPanel } from './CmdPanel.tsx';
import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useState } from 'react';
import { RANK_BOARDS, attackTally, battleRankRow, cityRankRow, collectionPoints, collectionSummary } from '@samchess/meta';
import type { MyRank, MyRanks, PlayerProfile, RankBoard } from '@samchess/meta';
import { currentSession } from '../meta/auth.ts';
import { fetchMyRanks, fetchRanking, peekMyRanks, peekRanking } from '../meta/ranking.ts';
import type { BoardRows } from '../meta/ranking.ts';
import { rankingBackdrop } from './backdrop.ts';
import { stripBackArrow, useRankingBoard } from './RankingCommon.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { GameIcon } from './GameIcon.tsx';
import { PageArrow } from './PageArrow.tsx';
import { BlinkGlow } from './BlinkGlow.tsx';
import { t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import type { GameIconName } from '../ui/gameIcon.ts';
import { RankingLoading, useRankingLoading } from './RankingLoading.tsx';

/** 서버가 준 순위를 글자로 — 없으면(오프라인 · 줄에 안 섬) 숫자 자리만 「—」다(「—위」) */
export const rankText = (r: MyRank | null | undefined): string => t('ranking.sum.rank', { n: r ? r.rank : '—' });

/** 분야마다 아이콘 · 이름 — 둥근 메달 셋(2026-11-20 기획자) — 전투 = 승리 메달 · 도시화 = 궁궐 메달 · 컬렉션 = 관우 꼬마 얼굴 메달 */
export const BOARD_ICON: Record<RankBoard, GameIconName> = { battle: 'rec-win', city: 'bld-palace', collection: 'rec-collection' };
export const BOARD_TITLE: Record<RankBoard, StringKey> = {
  battle: 'ranking.tab.battle', city: 'ranking.tab.city', collection: 'ranking.tab.collection',
};

/** 내 점수 — 제 프로필로 낸다(서버가 안 닿아도 뜬다). 그 분야 줄에 안 서면 `null` */
export function myScore(profile: PlayerProfile, board: RankBoard): number | null {
  if (board === 'battle') {
    const row = battleRankRow(profile);
    return row.tally.plays > 0 ? row.total : null;
  }
  if (board === 'city') return cityRankRow(profile).total;
  const n = collectionPoints(profile);
  return n > 0 ? n : null;
}

/** 머리 판 아랫줄 — 「12승 (57%)」 · 「542 점」 · 「3 수집」 (2026-12-09 기획자). 승률은 병영의 전적 줄과 같은 셈(승 ÷ 판) */
function detailText(profile: PlayerProfile, board: RankBoard): string {
  if (board === 'battle') {
    const tally = attackTally(profile);
    return t('ranking.sum.wins', { w: tally.wins, p: tally.plays > 0 ? Math.round((tally.wins / tally.plays) * 100) : '—' });
  }
  if (board === 'city') return t('ranking.sum.total', { total: cityRankRow(profile).total.toLocaleString() });
  return t('ranking.sum.collected', { n: collectionSummary(profile).done });
}

/**
 * 머리 판 — 공용 머리 판(장터 · 병영의 `.mkt-status`)에 세 칸, 칸마다 [메달] … 순위 (2026-12-09 기획자).
 * 대자보는 이 한 줄, 랭킹은 `detail`로 아랫줄(내 기록)을 하나 더 단다.
 */
export function RankHead({ profile, ranks, detail = false }: {
  profile: PlayerProfile; ranks: MyRanks | null; detail?: boolean;
}): React.JSX.Element {
  return (
    <section className={`place-panel mkt-status brd-head${detail ? ' brd-head-2' : ''}`} data-field="board">
      {RANK_BOARDS.map((b) => (
        <span key={b} className="brd-cell" data-mine={b}>
          <span className="brd-line">
            <GameIcon name={BOARD_ICON[b]} label={t(BOARD_TITLE[b])} />
            <b className="brd-rank" data-field="rank">{rankText(myScore(profile, b) === null ? null : ranks?.[b])}</b>
          </span>
          {detail && <span className="brd-sub" data-field="detail">{detailText(profile, b)}</span>}
        </span>
      ))}
    </section>
  );
}

/**
 * 표의 세 칸(순위 · 도시 뒤) — 열 제목 아이콘 · 이름(title) (2026-12-09 기획자). 격파 · 성숙도 · 등록 아이템 칸을 걷어
 * 남은 한 칸은 도시 이름 칸이 넓게 쓴다. 컬렉션의 「등록」은 장수 카드 + 아이템을 함께 센다.
 */
const COLS: Record<RankBoard, readonly { icon: GameIconName; label: StringKey }[]> = {
  battle: [
    { icon: 'rec-win', label: 'ranking.col.wins' },
    { icon: 'tut-next', label: 'ranking.col.held' },
    { icon: 'rec-points', label: 'ranking.col.total' },
  ],
  city: [
    { icon: 'city-upgrade', label: 'ranking.col.level' },
    { icon: 'tab-officer', label: 'ranking.col.officerCount' },
    { icon: 'rec-points', label: 'ranking.col.score' },
  ],
  collection: [
    { icon: 'rec-collection', label: 'collection.sum.done' },   // 대자보 머리 판의 컬렉션 메달(관우)과 같은 그림
    { icon: 'res-card', label: 'ranking.col.registered' },
    { icon: 'rec-points', label: 'ranking.col.score' },
  ],
};

/** 한 줄의 세 값 — `COLS`와 같은 차례 */
function valuesOf(board: RankBoard, row: BoardRows[RankBoard]): (number | string)[] {
  if (board === 'battle' && 'tally' in row) return [row.tally.wins, row.held, row.total.toLocaleString()];
  if (board === 'city' && 'maturity' in row) return [row.cityLevel, row.officers, row.total.toLocaleString()];
  if ('points' in row) return [row.done, row.cards === undefined ? '—' : row.cards + (row.items ?? 0), row.points.toLocaleString()];
  return ['—', '—', '—'];
}

/** 표에 서는 줄 수 — 1 ~ 3등. 나머지는 검색으로 (2026-12-09 기획자) */
const SHOW_TOP = 3;
const MEDAL = ['icons/medal-gold.png', 'icons/medal-silver.png', 'icons/medal-bronze.png'];

function RankRow({ board, row, mine }: { board: RankBoard; row: BoardRows[RankBoard]; mine: boolean }): React.JSX.Element {
  const medal = MEDAL[row.rank - 1];
  return (
    <div className="rkm-row" data-city={row.cityName} data-rank={row.rank} data-mine={mine ? '1' : undefined}>
      {/* 금 · 은 · 동 메달 뒤 금빛 섬광(`blink_gold`, 2026-12-09 기획자) */}
      <span className="rkm-rk">{medal ? <><BlinkGlow tone="gold" className="rkm-medal-glow" /><img src={medal} alt={String(row.rank)} title={String(row.rank)} /></> : row.rank}</span>
      <span className="rkm-nm">{row.cityName}</span>
      {valuesOf(board, row).map((v, i) => <span key={i} className="rkm-n">{v}</span>)}
    </div>
  );
}

/** 빈 줄 — 자리는 잡고 도시 칸에 「항목 없음」, 값 칸마다 「—」 (2026-12-09 기획자) */
function EmptyRow({ board, rank }: { board: RankBoard; rank?: number }): React.JSX.Element {
  const medal = rank ? MEDAL[rank - 1] : undefined;
  return (
    <div className="rkm-row rkm-empty" data-empty="1">
      <span className="rkm-rk">{medal ? <img src={medal} alt="" /> : '—'}</span>
      <span className="rkm-nm rkm-none">{t('ranking.none')}</span>
      {COLS[board].map((c) => <span key={c.icon} className="rkm-n">—</span>)}
    </div>
  );
}

/** 표 제목 밑 한 줄 — 점수를 매기는 기준(머리 판 아랫줄과 같은 글씨, 2026-12-09 기획자) */
const BASIS: Record<RankBoard, StringKey> = {
  battle: 'ranking.basis.battle', city: 'ranking.basis.city', collection: 'ranking.basis.collection',
};

/** 중단 판의 한 쪽 — 제목 · 열 제목 · 1 ~ 3등 · 검색 줄 · 한 줄(내 줄 또는 찾은 도시) */
function RankBoardPage({ board, profile }: { board: RankBoard; profile: PlayerProfile }): React.JSX.Element {
  const { rows } = useRankingBoard(board, '');
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  /** 찾은 줄 — 검색 칸이 비었거나 못 찾았으면 「항목 없음」 줄(2026-12-09 기획자 — 내 줄은 머리 판에 있다) */
  const [found, setFound] = useState<BoardRows[RankBoard] | null | undefined>(undefined);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (!q) { setFound(undefined); return; }
    let alive = true;
    setSearching(true);
    fetchRanking(board, q)
      .then((r) => {
        if (!alive) return;
        // 이름이 같은 도시를 먼저, 없으면 그 글자가 든 첫 도시(서버가 등수 차례로 준다)
        const low = q.toLowerCase();
        setFound(r.rows.find((x) => x.cityName.toLowerCase() === low) ?? r.rows[0] ?? null);
      })
      .catch(() => { if (alive) setFound(null); })
      .finally(() => { if (alive) setSearching(false); });
    return () => { alive = false; };
  }, [board, q]);
  const top = rows.slice(0, SHOW_TOP);
  const one = draft.trim() && q ? found : null;
  const submit = (): void => setQ(draft.trim());

  return (
    <div className="rkm-page" data-board={board}>
      <h3 className="rkm-ttl" data-field="boardTitle">{t(BOARD_TITLE[board])}</h3>
      <p className="rkm-basis" data-field="basis">{t(BASIS[board])}</p>
      <div className="rkm-row rkm-thead">
        <span className="rkm-rk"><GameIcon name="rank-podium" label={t('ranking.col.rank')} /></span>
        <span className="rkm-nm"><GameIcon name="tab-city" label={t('ranking.col.city')} /></span>
        {COLS[board].map((c) => <span key={c.icon} className="rkm-n"><GameIcon name={c.icon} label={t(c.label)} /></span>)}
      </div>
      {Array.from({ length: SHOW_TOP }, (_, i) => top[i]
        ? <RankRow key={i} board={board} row={top[i]!} mine={top[i]!.cityName === profile.cityName} />
        : <EmptyRow key={i} board={board} rank={i + 1} />)}
      <div className="rkm-search">
        <input className="field rk-search rkm-input" data-field="search" value={draft} placeholder={t('ranking.search.city')}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} />
        <button type="button" className="btn primary rkm-go" data-action="search" onClick={submit}>{t('ranking.searchBtn')}</button>
      </div>
      <div className="rkm-one" data-field="one" data-loading={searching ? '1' : undefined}>
        {one ? <RankRow board={board} row={one} mine={one.cityName === profile.cityName} /> : <EmptyRow board={board} />}
      </div>
    </div>
  );
}

export function RankingScreen({ profile, from, onBack }: {
  profile: PlayerProfile;
  /** 「뒤로」 글자와 목적지 — 궁궐(도시 관리)에서 왔으면 「도시 관리로」, 메인에서 대자보를 지나 왔으면 「대자보로」다. */
  from: 'city' | 'main';
  onBack: () => void;
}): React.JSX.Element {
  useLang();
  const [ranks, setRanks] = useState<MyRanks | null>(() => peekMyRanks() ?? null);
  /** 서버 답(성공이든 실패든)이 다 왔는가 — 그때까지 전용 로딩 화면이 덮는다(`RankingLoading.tsx`). 받아 둔 값이 있으면 곧장 */
  const [settled, setSettled] = useState(() => peekMyRanks() !== undefined && RANK_BOARDS.every((b) => peekRanking(b) !== undefined));
  useEffect(() => {
    let live = true;
    void Promise.allSettled([
      fetchMyRanks().then((r) => { if (live) setRanks(r); }),
      ...RANK_BOARDS.map((b) => fetchRanking(b)),
    ]).then(() => { if (live) setSettled(true); });
    return () => { live = false; };
  }, []);
  const veil = useRankingLoading(!settled);
  const backLabel = stripBackArrow(t(from === 'main' ? 'board.back' : 'city.records.back'));
  const [page, setPage] = useState(0);
  const board = RANK_BOARDS[page]!;

  return (
    <ScreenChrome
      backdrop={rankingBackdrop(profile.cityLevel)}
      className="scr-ranking scr-ranking-menu"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('board.ranking')} data={{ 'data-screen': 'ranking' }} />
      <RankHead profile={profile} ranks={ranks} detail />

      <div className="place-body">
        {/* 중단 판 — 판 가운데 위아래 꺾쇠로 전투 → 도시화 → 컬렉션 (장수 일람과 같은 `PageArrow`, 2026-12-09 기획자) */}
        <section className="place-panel rkm-panel" data-field="rankBoard" data-board={board}>
          <PageArrow dir="prev" show disabled={page <= 0} onClick={() => setPage(page - 1)} />
          {settled && <RankBoardPage key={board} board={board} profile={profile} />}
          <PageArrow dir="next" show disabled={page >= RANK_BOARDS.length - 1} onClick={() => setPage(page + 1)} />
        </section>

        <CmdPanel className="rk-back">
          <button className="btn wide" data-action="backRanking" onClick={onBack}>
            <span className="lbl">{stripBackArrow(t('match.back'))}</span>
          </button>
        </CmdPanel>
      </div>
      {veil && <RankingLoading backLabel={backLabel} onBack={onBack} leaving={veil === 'leaving'} />}
    </ScreenChrome>
  );
}
