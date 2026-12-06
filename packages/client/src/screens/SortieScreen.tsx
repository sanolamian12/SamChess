/**
 * 출정하기 — 대전 상대 고르기 (2026-12-06 기획자, 부대 통합 5단계 — 옛 「구성 고르기 → 부대 고르기 → 도시 목록 → 매칭」을 한 화면으로)
 *
 * ```
 * [← 도시로]          출 정 하 기
 * ┌ 머리 판 ─────────────────────────────────────┐
 * │ ⚔ (King) ♜ 5  💪 903  ✔   🏅 12 (57%)        │  ← 병영 메인의 공격대 한 줄(`ForceLine`) 그대로. 누르면 공격대 편집
 * └──────────────────────────────────────────────┘
 * ┌ 목록 판 ─────────────── ︽ ───────────────────┐  ← 위아래 가운데 쌍꺾쇠(`PageArrow`)로 쪽 셋
 * │ 야전 — 선전포고할 공격대                      │     1쪽 야전(접속 중인 사람의 공격대, 가까운 다섯 — `GET /war/targets`)
 * │ (얼굴) 도시   인원  전투력  승률              │     2쪽 공성전(칠 수 있는 수성군, 가까운 다섯 — `GET /siege/targets`)
 * │ …다섯 줄…                                    │     3쪽 AI 챌린지(야전 · 공성전 단계전 — `POST /ladder/match`)
 * └─────────────────────── ︾ ───────────────────┘
 * ┌ 명령 판(공용 `CmdPanel`) ─────────────────────┐
 * │ [ 대전상대 다시 찾기 ]  [ 뒤로 가기 ]          │
 * └──────────────────────────────────────────────┘
 * ```
 *
 * - **들어오는 순간 상대를 찾는다** — 야전 · 공성전 목록을 함께 부르고, 그동안 서버 왕복 가리개(`BusyVeil`)가 덮는다.
 *   [대전상대 다시 찾기]가 같은 일을 다시 한다.
 * - 줄을 누르면 **상대 군세 팝업**(`FoePopup`) — 장수 · 기물 · 등급 · 레벨 · 전투력 · 예상 승률.
 *   야전은 상대의 동의가 필요해 [선전포고], 공성전 · AI 챌린지는 [전투준비](참가비 = 내 공격대 인원).
 * - 선전포고를 건 뒤에는 **답이 올 때까지 정관정요 로딩**(`WarWait` — 격언 두루마리 `QuoteScroll`, 남은 초, [취소]).
 *   수락되면 방에 붙어 전투로(`onWar`), 거절 · 시간 초과면 무관이 까닭을 말하고 목록을 다시 받는다.
 * - 공성전 목록에서는 **접속 중인 도시를 뺀다** — 그 도시는 공성전으로 못 친다(서버가 `siege.online`으로 거절, 야전 목록에 선다).
 * - AI 챌린지는 갈래마다 지금 단계 · 상대 전투력(`profile.ladder`). 처음이면 「D급 다섯」 — 누르는 순간 서버가 상대를 굳힌다.
 *
 * 판 크기는 쪽 · 언어 · 줄 수와 무관하다 — 목록 판은 머리 판과 명령 판 사이를 꽉 채우고 칸 다섯이 높이를 똑같이 나눈다
 * (튜토리얼 목록과 같은 틀, 덜 찬 쪽은 빈 칸으로 채운다).
 */

import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useRef, useState } from 'react';
import { officerById } from '@samchess/data';
import {
  LADDER_SIZE, attackSquadOf, grainCost, ladderOf, opponentMembers, rewardTier, rosterPower, sumTally, toRosterEntries, winChance,
} from '@samchess/meta';
import type {
  AiBattleState, FieldTarget, LadderKind, MatchOpponent, PlayerProfile, SiegeListRow, Squad, SquadRole, WarView,
} from '@samchess/meta';
import type { OfficerId, PieceType, RosterEntry } from '@samchess/rules';
import { currentSession } from '../meta/auth.ts';
import { matchLadderOnServer, openLaddersOnServer, startAiOnServer } from '../meta/aiBattle.ts';
import { fetchSiegeTargets, matchSiegeOnServer } from '../meta/siege.ts';
import { declareWar, fetchFieldTargets } from '../meta/war.ts';
import { placeBackdrop } from './backdrop.ts';
import { BusyVeil } from './BusyVeil.tsx';
import { CmdPanel } from './CmdPanel.tsx';
import { GameIcon } from './GameIcon.tsx';
import { GradeBadge } from './GradeBadge.tsx';
import { GrainCost } from './GrainCost.tsx';
import { LevelBadge } from './LevelBadge.tsx';
import { OfficerArt } from './OfficerArt.tsx';
import { PageArrow } from './PageArrow.tsx';
import { ForceLine } from './PlaceScreen.tsx';
import { QuoteScroll } from './QuoteScroll.tsx';
import { stripBackArrow } from './RankingCommon.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { Say } from './Steward.tsx';
import { WarOutbox } from './WarPanel.tsx';
import type { WarBattle } from './WarPanel.tsx';
import { pieceArtUrl } from '../ui/pieceIcon.ts';
import { t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { pickOfficerName, pickOfficerNameById } from '../i18n/story.ts';

/** 한 쪽에 다섯 줄 — 야전 · 공성전 목록 모두 가까운 다섯까지 */
const PAGE_ROWS = 5;
const PAGES = ['field', 'siege', 'ai'] as const;
type Page = typeof PAGES[number];

/** 선전포고를 서버가 거절한 까닭 → 문구. 모르는 코드는 「걸지 못했다」 */
const WAR_ERRORS: Record<string, StringKey> = {
  'war.busy': 'war.err.busy', 'war.engaged': 'war.err.engaged', 'war.pending': 'war.err.pending',
  'war.cooldown': 'war.err.cooldown', 'war.noGrain': 'war.err.noGrain', 'war.offline': 'sortie.err.offline',
};

/** 서버 거절 코드 → 그 언어 글. 규칙의 문구(`reason.*`)가 없으면 `fallback` */
function codeText(code: string, fallback: StringKey): string {
  const key = `reason.${code}` as StringKey;
  const v = t(key);
  return v === key ? t(fallback) : v;
}

/** 받아 온 목록 — 실패와 빈 목록은 다른 말이다 */
type Got<T> = { state: 'ok'; rows: T[] } | { state: 'failed' };

/** 상대 군세 팝업에 띄울 것 */
type Foe =
  | { kind: 'field'; row: FieldTarget }
  | { kind: 'siege'; row: SiegeListRow }
  | { kind: 'ai'; ladder: LadderKind; stage: number; opponent: MatchOpponent };

export function SortieScreen({ profile, onBack, onEditSquad, onProfile, onReady, onWar }: {
  profile: PlayerProfile;
  onBack: () => void;
  /** 머리 판의 공격대 줄 — 병영 메인과 같이 그 칸의 편집으로 */
  onEditSquad: (role: SquadRole) => void;
  /** 서버가 쓴 계정(AI 챌린지의 단계가 열렸다) — `PUT`으로 되올리지 않는다 */
  onProfile: (p: PlayerProfile) => void;
  /** 서버가 시작을 굳혔다(공성전 · AI 챌린지) — 참가비가 빠진 계정 · 상대 · 굳힌 판 · 나가는 부대 */
  onReady: (spent: PlayerProfile, opponent: MatchOpponent, ai: AiBattleState, squad: Squad) => void;
  /** 선전포고가 수락돼 대전 방에 붙었다 — 야전 */
  onWar: WarBattle;
}): React.JSX.Element {
  useLang();
  const squad = attackSquadOf(profile);
  /** 내 전투력 — 시각 없이(목록의 전투력과 같은 눈금) */
  const myPower = squad ? rosterPower(toRosterEntries(profile, squad.picks)) : null;

  const [page, setPage] = useState(0);
  const [field, setField] = useState<Got<FieldTarget> | null>(null);
  const [siege, setSiege] = useState<Got<SiegeListRow> | null>(null);
  const [nonce, setNonce] = useState(0);
  const [foe, setFoe] = useState<Foe | null>(null);
  /** 서버 왕복 중(AI 챌린지 상대 정하기) — 가리개 */
  const [working, setWorking] = useState(false);
  /** 걸어 둔 선전포고 — 있으면 정관정요 로딩이 화면을 덮는다 */
  const [war, setWar] = useState<WarView | null>(null);
  /** 무관이 할 말 — 선전포고가 끝난 까닭 · AI 챌린지 실패 */
  const [said, setSaid] = useState<string | null>(null);

  // 들어오는 순간 안 연 AI 챌린지 갈래의 1단계를 서버가 연다 — 처음부터 진짜 상대의 등급 · 전투력이 보인다 (2026-12-06 기획자 (가))
  useEffect(() => {
    if (!squad || (profile.ladder?.field && profile.ladder?.siege)) return;
    let live = true;
    void openLaddersOnServer().then((p) => { if (live && p) onProfile(p); });
    return () => { live = false; };
  }, []);

  // 들어오는 순간(그리고 [대전상대 다시 찾기]마다) 두 목록을 함께 받는다
  useEffect(() => {
    let live = true;
    setField(null);
    setSiege(null);
    void fetchFieldTargets().then((r) => { if (live) setField(r.ok ? { state: 'ok', rows: r.rows } : { state: 'failed' }); });
    void Promise.all([fetchSiegeTargets('recommended'), fetchSiegeTargets('upper')]).then(([a, b]) => {
      if (!live) return;
      if (!a && !b) { setSiege({ state: 'failed' }); return; }
      // 접속 중인 도시는 공성전으로 못 친다(야전 목록에 선다). 내 전투력에 가까운 차례로 다섯
      const mine = myPower ?? 0;
      const rows = [...(a ?? []), ...(b ?? [])]
        .filter((r, i, all) => !r.online && all.findIndex((x) => x.defenderId === r.defenderId) === i)
        .sort((x, y) => Math.abs(x.power - mine) - Math.abs(y.power - mine) || x.cityName.localeCompare(y.cityName))
        .slice(0, PAGE_ROWS);
      setSiege({ state: 'ok', rows });
    });
    return () => { live = false; };
  }, [nonce]);
  const loading = field === null || siege === null;

  const atk = sumTally(squad?.record ?? {});
  const shown = PAGES[page]!;

  const openLadder = async (kind: LadderKind): Promise<void> => {
    if (working) return;
    setWorking(true);
    setSaid(null);
    const r = await matchLadderOnServer(kind);
    setWorking(false);
    if (!r.ok) { setSaid(codeText(r.code, 'siege.err.start')); return; }
    onProfile(r.profile);
    setFoe({ kind: 'ai', ladder: kind, stage: ladderOf(r.profile, kind).stage, opponent: r.opponent });
  };

  return (
    <ScreenChrome
      backdrop={placeBackdrop('barracks', profile.cityLevel)}
      className="scr-place scr-place-barracks scr-march"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('barracks.sortie')} data={{ 'data-screen': 'sortie', 'data-page': shown, 'data-load': loading ? 'loading' : 'ok' }} />

      {/* 머리 판 — 병영 메인의 공격대 한 줄 그대로(같은 부품 · 같은 격자) */}
      <section className="place-panel bar-status mch-head" data-field="attack">
        <div className="bar-forces">
          <ForceLine profile={profile} role="attack" iconLabel={t('records.result.win')} open onEdit={onEditSquad}
            n={atk.wins} rate={atk.plays === 0 ? null : atk.wins / atk.plays} />
        </div>
      </section>

      <section className="place-panel mch-list" data-page={shown}>
        <PageArrow dir="prev" show disabled={page <= 0} onClick={() => setPage(page - 1)} />
        <p className="mch-ttl" data-field="pageTitle">{t(`sortie.page.${shown}` as StringKey)}</p>
        {shown !== 'ai' && <p className="mch-desc" data-field="pageDesc">{t(`sortie.desc.${shown}` as StringKey)}</p>}
        {shown === 'field' && (
          <ListBody
            got={field} empty={squad ? t('sortie.empty.field') : t('reason.ladder.noSquad')} last="rate"
            rows={(field?.state === 'ok' ? field.rows : []).map((r) => ({
              key: r.uid, city: r.cityName, king: r.king, size: r.size, power: r.power,
              last: r.plays === 0 ? '—%' : `${Math.round((r.wins / r.plays) * 100)}%`,
              dim: r.cooldownSec !== null,
              tier: myPower === null ? null : rewardTier({ mine: myPower, theirs: r.power }),
              open: () => { setSaid(null); setFoe({ kind: 'field', row: r }); },
            }))}
          />
        )}
        {shown === 'siege' && (
          <ListBody
            got={siege} empty={t('sortie.empty.siege')} last="score"
            rows={(siege?.state === 'ok' ? siege.rows : []).map((r) => ({
              key: r.defenderId, city: r.cityName, level: r.cityLevel, king: kingOf(r.entries), size: r.entries.length, power: r.power,
              last: r.score.toLocaleString(), dim: false,
              tier: myPower === null ? null : rewardTier({ mine: myPower, theirs: r.power }),
              open: () => { setSaid(null); setFoe({ kind: 'siege', row: r }); },
            }))}
          />
        )}
        {shown === 'ai' && (
          <div className="mch-rows mch-ai-rows" data-field="rows">
            {(['field', 'siege'] as const).map((k) => {
              const { stage, foe: f } = ladderOf(profile, k);
              // 상대 등급 다섯 — 단계가 아직 안 열렸으면(서버에 못 닿았다) 1단계 상대(D급 다섯)
              const grades = f ? f.entries.map((e) => officerById.get(e.officer)?.grade ?? 'D') : Array.from({ length: LADDER_SIZE }, () => 'D');
              return (
                <div key={k} className="mch-ai-sec" data-ladder={k}>
                  <p className="mch-ai-sub" data-field="ladderTitle">{t(`sortie.ai.${k}` as StringKey)}</p>
                  <button type="button" className="mch-row mch-ai" data-action="ladder" data-ladder={k} data-stage={stage}
                    data-power={f?.power ?? ''} disabled={!squad || working} onClick={() => { void openLadder(k); }}
                    aria-label={`${t(`sortie.ai.${k}` as StringKey)} · ${t('sortie.ai.stage', { n: stage })}`}>
                    <span className="mch-stage" data-field="stage" title={t('sortie.ai.stage', { n: stage })}>
                      <GameIcon name="stat-morale" label={t('sortie.ai.stage', { n: stage })} />
                      <b>{stage}</b>
                    </span>
                    <span className="mch-ai-info">
                      <span className="mch-ai-foe" data-field="foePower">
                        <GameIcon name="stat-power-badge" label={t('squads.col.power')} className="mch-pw-ic" />
                        <b>{f ? f.power.toLocaleString() : '—'}</b>
                      </span>
                      <span className="mch-ai-grades" data-field="foeGrades">{grades.map((g, i) => <GradeBadge key={i} grade={g} />)}</span>
                    </span>
                    <span className="mch-go" aria-hidden="true">
                      <GameIcon name="cel-levelup" label="" className="mch-go-ic" />
                      <span className="mch-go-t">{t('sortie.ai.go')}</span>
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <PageArrow dir="next" show disabled={page >= PAGES.length - 1} onClick={() => setPage(page + 1)} />
      </section>

      <div className="place-body">
        <CmdPanel className="mch-cmd" extra={<Say text={said} who="army" level={profile.cityLevel} name="sortie" repeat />}>
          <button className="btn primary wide" data-action="reseek" disabled={loading} onClick={() => { setSaid(null); setNonce((n) => n + 1); }}>
            <span className="lbl">{t('sortie.reseek')}</span>
          </button>
          <button className="btn wide" data-action="backBottom" onClick={onBack}>
            <span className="lbl">{stripBackArrow(t('match.back'))}</span>
          </button>
        </CmdPanel>
      </div>

      {foe && squad && myPower !== null && (
        <FoePopup
          profile={profile} foe={foe} squad={squad} myPower={myPower}
          onClose={() => setFoe(null)}
          onGone={() => { setFoe(null); setNonce((n) => n + 1); }}
          onDeclared={(w) => { setFoe(null); setWar(w); }}
          onReady={onReady}
        />
      )}

      {war && squad && myPower !== null && (
        <WarWait
          war={war} squad={squad} myPower={myPower} grain={profile.grain} onWar={onWar}
          onEnd={(why) => { setWar(null); setSaid(t(`war.end.${why}` as StringKey)); setNonce((n) => n + 1); }}
        />
      )}

      {(loading || working) && !war && <BusyVeil label={t('sortie.searching')} />}
    </ScreenChrome>
  );
}

const kingOf = (entries: readonly RosterEntry[]): OfficerId | null => entries.find((e) => e.piece === 'King')?.officer ?? null;

/** 목록 한 줄 — 야전 · 공성전이 같은 꼴 */
interface Line {
  key: string; city: string; level?: number; king: OfficerId | null; size: number; power: number;
  /** 끝 칸 — 야전은 승률, 공성전은 도시 점수 */
  last: string;
  /** 쿨다운 중(다시 걸 수 없다) — 흐리게, 안 눌린다 */
  dim: boolean;
  tier: 'strong' | 'weak' | null;
  open: () => void;
}

function ListBody({ got, rows, empty, last }: {
  got: Got<unknown> | null; rows: Line[]; empty: string; last: 'rate' | 'score';
}): React.JSX.Element {
  return (
    <div className="mch-table">
      <div className="mch-thead" aria-hidden="true">
        <span className="c-city">{t('sortie.col.city')}</span>
        <GameIcon name="mode-3v3" label={t('sortie.col.size')} />
        <GameIcon name="stat-power-badge" label={t('squads.col.power')} />
        <GameIcon name={last === 'rate' ? 'rec-win' : 'rec-points'} label={t(last === 'rate' ? 'sortie.col.rate' : 'siege.col.score')} />
      </div>
      <div className="mch-rows" data-field="rows" data-count={rows.length}>
        {got === null ? null : got.state === 'failed' || rows.length === 0 ? (
          <p className="gpl-paper mch-empty" data-field="listState" data-state={got.state === 'failed' ? 'failed' : 'empty'}>
            {got.state === 'failed' ? t('sortie.failed') : empty}
          </p>
        ) : (
          <>
            {rows.map((r) => (
              <button key={r.key} type="button" className="mch-row" data-action="openFoe" data-target={r.key} data-tier={r.tier ?? ''}
                data-dim={r.dim ? '1' : '0'} disabled={r.dim} onClick={r.open}>
                <span className="mch-face">{r.king && <OfficerArt officer={r.king} primary="portrait" className="mch-face-img" />}</span>
                <span className="mch-city" data-field="city">{r.city}{r.level !== undefined && <small> Lv{r.level}</small>}</span>
                <span className="mch-num" data-field="size">{r.size}</span>
                <span className="mch-num mch-pw" data-field="power" data-power={r.power}>
                  {r.tier === 'weak' && <GameIcon name="mk-warn" label={t('siege.weak')} />}{r.power.toLocaleString()}
                </span>
                <span className="mch-num" data-field="last">{r.last}</span>
              </button>
            ))}
            {Array.from({ length: Math.max(0, PAGE_ROWS - rows.length) }, (_, i) => <div key={`gap-${i}`} className="mch-gap" aria-hidden />)}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * 상대 군세 팝업 — 장수마다 기물 · 사진 · 이름 · 레벨 배지 · 등급, 그 밑에 전투력 · 예상 승률.
 * 야전은 [선전포고](걸리면 `onDeclared` — 화면이 정관정요 로딩으로 덮는다), 공성전 · AI 챌린지는 [전투준비](상대 정하기 → 시작).
 */
function FoePopup({ profile, foe, squad, myPower, onClose, onGone, onDeclared, onReady }: {
  profile: PlayerProfile; foe: Foe; squad: Squad; myPower: number;
  onClose: () => void;
  /** 그 상대가 사라졌다(수비군을 지웠다 · 방금 접속했다) — 목록을 다시 받는다 */
  onGone: () => void;
  onDeclared: (w: WarView) => void;
  onReady: (spent: PlayerProfile, opponent: MatchOpponent, ai: AiBattleState, squad: Squad) => void;
}): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const entries = foe.kind === 'field' ? foe.row.entries : foe.kind === 'siege' ? foe.row.entries : foe.opponent.entries;
  const power = foe.kind === 'field' ? foe.row.power : foe.kind === 'siege' ? foe.row.power : foe.opponent.power;
  const title = foe.kind === 'field' ? foe.row.cityName : foe.kind === 'siege' ? foe.row.cityName
    : `${t(`sortie.ai.${foe.ladder}` as StringKey)} · ${t('sortie.ai.stage', { n: foe.stage })}`;
  const weak = rewardTier({ mine: myPower, theirs: power }) === 'weak';
  const cost = grainCost(squad.picks.length);

  const declare = async (): Promise<void> => {
    if (busy || foe.kind !== 'field') return;
    setBusy(true);
    setErr(null);
    const r = await declareWar(foe.row.uid);
    if (!alive.current) return;
    setBusy(false);
    if (r.ok) { onDeclared(r.war); return; }
    if (r.code === 'war.noFoeSquad') { onGone(); return; }
    setErr(t(WAR_ERRORS[r.code] ?? 'war.err.other', { sec: r.params?.['sec'] ?? 0 }));
  };

  const ready = async (): Promise<void> => {
    if (busy || foe.kind === 'field') return;
    setBusy(true);
    setErr(null);
    let opponent: MatchOpponent;
    if (foe.kind === 'siege') {
      const m = await matchSiegeOnServer(foe.row.defenderId, squad.picks, squad.id);
      if (!alive.current) return;
      if (!m.ok) {
        setBusy(false);
        if (m.code === 'siege.noTarget' || m.code === 'siege.online') { onGone(); return; }
        setErr(codeText(m.code, 'siege.err.start'));
        return;
      }
      opponent = m.opponent;
    } else {
      opponent = foe.opponent;
    }
    const started = await startAiOnServer();
    if (!alive.current) return;
    if (!started) { setBusy(false); setErr(t('siege.err.start')); return; }
    onReady(started.profile, opponent, started.ai, squad);
  };

  return (
    <div className="modal-back" data-modal="foe" data-kind={foe.kind} onClick={busy ? undefined : onClose}>
      <div className="srt-peek-wrap" onClick={(e) => e.stopPropagation()}>
        <section className="place-panel sqv-panel srt-peek mch-foe" data-power={power}>
          <button className="srt-peek-x" data-action="foeX" disabled={busy} onClick={onClose} aria-label={t('sortie.peek.close')}>
            <img className="srt-peek-x-icon" src="icons/close.png" alt="" />
          </button>
          <h2 className="cap sqv-head" data-field="foeTitle">{title}</h2>
          <FoeRoster entries={entries} />
          <p className="mch-odds" data-field="odds">
            {t('match.odds', { mine: myPower.toLocaleString(), theirs: power.toLocaleString(), pct: Math.round(winChance(myPower, power) * 100) })}
          </p>
          {weak && <p className="note mch-weak" data-field="weak"><GameIcon name="mk-warn" label={t('siege.weak')} text /></p>}
          {foe.kind === 'siege' && <p className="hint mch-rule" data-field="siegeRule">{t('siege.rule')}</p>}
          {foe.kind === 'field' && <p className="mch-ask" data-field="declareAsk">{t('sortie.declareAsk', { city: foe.row.cityName })}</p>}
          <Say text={err} who="army" level={profile.cityLevel} name="foeError" repeat />
          <div className="mch-foe-acts">
            {foe.kind === 'field' ? (
              <button className="btn primary wide" data-action="declare" disabled={busy} onClick={() => { void declare(); }}>
                <span className="lbl">{t('siege.declare')}</span>
              </button>
            ) : (
              <button className="btn primary wide" data-action="foeReady" disabled={busy} onClick={() => { void ready(); }}>
                <span className="lbl"><GameIcon name="cmd-ready" label={t('match.readyLbl')} text /></span>
                <GrainCost n={cost} have={profile.grain} />
              </button>
            )}
            <button className="btn wide" data-action="foeClose" disabled={busy} onClick={onClose}>
              <span className="lbl">{t('sortie.peek.close')}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

/** 상대 명단 — 부대 현황 표(`SquadRoster`)와 같은 줄 꼴: 기물 · 사진 + 이름 + 레벨 배지 · 등급 */
function FoeRoster({ entries }: { entries: readonly RosterEntry[] }): React.JSX.Element {
  const rows = opponentMembers({ kind: 'ai', id: null, squadName: null, entries: [...entries], power: 0 });
  return (
    <>
      <div className="sqv-row sqv-thead mch-foe-row" aria-hidden="true">
        <span className="pc">{t('squad.col.piece')}</span>
        <span className="who">{t('officers.col.name')}</span>
        <span className="gr-cell">{t('officers.col.grade')}</span>
      </div>
      <div className="sqv-rows" data-field="foeMembers">
        {rows.map((m) => {
          const data = officerById.get(m.officer);
          return (
            <div key={m.piece} className="sqv-row mch-foe-row" data-piece={m.piece} data-officer={m.officer} data-level={m.level} data-grade={m.grade}>
              <span className="pc"><PieceImg piece={m.piece} /></span>
              <span className="who">
                <OfficerArt officer={m.officer} className="thumb" />
                <span className="nm">{data ? pickOfficerName(data) : pickOfficerNameById(m.officer, m.name)}</span>
                <LevelBadge level={m.level} />
              </span>
              <span className="gr-cell"><GradeBadge grade={m.grade} /></span>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** 기물 아이콘 — 상대 쪽 그림(붉은 기물) */
function PieceImg({ piece }: { piece: PieceType }): React.JSX.Element {
  return <img className="sqv-piece" src={pieceArtUrl(piece, false)} alt={piece} title={piece} draggable={false} data-field="piece" />;
}

/**
 * 선전포고의 답을 기다리는 화면 — **정관정요 로딩** (2026-12-06 기획자). 화면 전체를 덮는다.
 * 위는 상태 판(누구의 회신을 기다리는가 · 남은 초 · [취소] — 걸음은 `WarOutbox`가 지켜본다), 가운데는 격언 두루마리.
 * 수락되면 `WarOutbox`가 방에 붙어 `onWar`, 거절 · 시간 초과 · 취소면 `onEnd`.
 */
function WarWait({ war, squad, myPower, grain, onWar, onEnd }: {
  war: WarView; squad: Squad; myPower: number; grain: number; onWar: WarBattle;
  onEnd: (why: 'declined' | 'expired' | 'cancelled' | 'noShow' | 'failed') => void;
}): React.JSX.Element {
  return (
    <div className="mch-wait" data-modal="warWait" role="status" aria-live="polite">
      <section className="mtc-wait mch-wait-box">
        <WarOutbox initial={war} squad={squad} myPower={myPower} grain={grain} onBattle={onWar} onEnd={onEnd} />
        <span className="busy-spin" aria-hidden="true" />
      </section>
      <QuoteScroll />
    </div>
  );
}
