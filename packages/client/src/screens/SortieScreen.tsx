/**
 * 출정하기 — 대전 상대 고르기 (2026-12-06 기획자, 부대 통합 5단계 — 옛 「구성 고르기 → 부대 고르기 → 도시 목록 → 매칭」을 한 화면으로)
 *
 * ```
 * [← 도시로]          출 정 하 기
 * ┌ 머리 판 ─────────────────────────────────────┐
 * │ ⚔ (King) ♜ 5  💪 903  ✔   🏅 12 (57%)        │  ← 병영 메인의 공격대 한 줄(`ForceLine`) 그대로. 누르면 공격대 편집
 * └──────────────────────────────────────────────┘
 * ┌ 지도 판 ─────────────── ︽ ───────────────────┐  ← 위아래 가운데 쌍꺾쇠(`PageArrow`)로 쪽 둘
 * │ 온라인 전투 — 설명 두 줄                      │     1쪽 온라인 전투(야전 — 접속 중인 사람의 공격대, 가까운 다섯 — `GET /war/targets`)
 * │ ╔ 두루마리 · 옅은 지도 ═══════════════════╗   │     2쪽 오프라인 전투(공성전 — 칠 수 있는 수성군, 가까운 다섯 — `GET /siege/targets`)
 * │ ║  ⚑ ⚑ / ⚑ / ⚑ ⚑  (군세 · 도시 다섯)       ║   │
 * └─────────────────────── ︾ ───────────────────┘
 * ┌ 명령 판(공용 `CmdPanel`) ─────────────────────┐
 * │ [ 대전상대 다시 찾기 ]  [ 뒤로 가기 ]          │
 * └──────────────────────────────────────────────┘
 * ```
 *
 * - **들어오는 순간 상대를 찾는다** — 야전 · 공성전 목록을 함께 부르고, 그동안 서버 왕복 가리개(`BusyVeil`)가 덮는다.
 *   [대전상대 다시 찾기]가 같은 일을 다시 한다.
 * - **사람이 다섯이 안 차면 모자란 수만큼 AI 상대**(2026-12-07 기획자 — 「AI 챌린지」 쪽을 걷었다). 갈래마다 서버가 굳힌 다섯 칸
 *   (`profile.ladder`, meta `ladder.ts`)에서 `ladderShown`이 고른 칸이 선다 — 지도에서는 사람과 같은 꼴이고 상세의 이름 옆 AI 표(`opp-ai-badge`)로 알린다. 이긴 칸은 다시 찾아도
 *   **「격파」로 제자리에 남는다**(야전 `rec-lose` · 공성전 `out-wipe-badge`, 못 누른다) — 다섯을 다 깨면 서버가 다음 다섯을 연다.
 * - 자리를 누르면 **상대 군세 팝업**(`FoePopup`) — 장수 · 기물 · 등급 · 레벨 · 전투력 · 예상 승률. AI 상대는 이름 오른쪽에 AI 표.
 *   사람 야전은 상대의 동의가 필요해 [선전포고], 공성전 · AI 상대는 [전투준비](참가비 = 내 공격대 인원).
 * - 선전포고를 건 뒤에는 **답이 올 때까지 정관정요 로딩**(`WarWait` — 격언 두루마리 `QuoteScroll`, 남은 초, [취소]).
 *   수락되면 방에 붙어 전투로(`onWar`), 거절 · 시간 초과면 무관이 까닭을 말하고 목록을 다시 받는다.
 * - 공성전 목록에서는 **접속 중인 도시를 뺀다** — 그 도시는 공성전으로 못 친다(서버가 `siege.online`으로 거절, 야전 목록에 선다).
 *
 * 판 크기는 쪽 · 언어 · 상대 수와 무관하다 — 지도 판은 머리 판과 명령 판 사이를 꽉 채운다.
 */

import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useRef, useState } from 'react';
import { officerById } from '@samchess/data';
import {
  LADDER_SET, attackSquadOf, grainCost, ladderOf, ladderShown, opponentMembers, rewardTier, rosterPower, sumTally, toRosterEntries, winChance,
} from '@samchess/meta';
import type {
  AiBattleState, FieldTarget, LadderFoe, LadderKind, MatchOpponent, PlayerProfile, SiegeListRow, Squad, SquadRole, WarView,
} from '@samchess/meta';
import { hash32 } from '@samchess/rules';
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
import type { GameIconName } from '../ui/gameIcon.ts';
import { useLang } from '../i18n/useLang.ts';
import { pickOfficerName, pickOfficerNameById } from '../i18n/story.ts';

/** 지도의 자리 다섯 — 야전 · 공성전 모두 가까운 다섯까지, 모자라면 AI 상대 */
const PAGE_ROWS = 5;
const PAGES = ['field', 'siege'] as const;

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
  | { kind: 'ai'; ladder: LadderKind; stage: number; foe: LadderFoe };

/** AI 상대의 이름 — 지명 */
const townName = (town: string): string => t(`sortie.town.${town}` as StringKey);

/** 지도의 그림 — 야전은 군세(깃발 금테 메달), 공성전은 도시(궁궐). 격파한 AI 상대는 야전 `rec-lose` · 공성전 `out-wipe-badge` */
const PIN_ICON: Record<LadderKind, { live: GameIconName; beaten: GameIconName }> = {
  field: { live: 'goal-convert-badge', beaten: 'rec-lose' },
  siege: { live: 'bld-palace', beaten: 'out-wipe-badge' },
};

export function SortieScreen({ profile, onBack, onEditSquad, onProfile, onReady, onWar }: {
  profile: PlayerProfile;
  onBack: () => void;
  /** 머리 판의 공격대 줄 — 병영 메인과 같이 그 칸의 편집으로 */
  onEditSquad: (role: SquadRole) => void;
  /** 서버가 쓴 계정(AI 상대가 열렸다) — `PUT`으로 되올리지 않는다 */
  onProfile: (p: PlayerProfile) => void;
  /** 서버가 시작을 굳혔다(공성전 · AI 상대) — 참가비가 빠진 계정 · 상대 · 굳힌 판 · 나가는 부대 */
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
  /** 걸어 둔 선전포고 — 있으면 정관정요 로딩이 화면을 덮는다 */
  const [war, setWar] = useState<WarView | null>(null);
  /** 무관이 할 말 — 선전포고가 끝난 까닭 */
  const [said, setSaid] = useState<string | null>(null);

  // 들어오는 순간 AI 상대 두 갈래의 다섯 칸을 서버가 연다 · 채운다 — 처음부터 진짜 상대가 지도에 선다 (2026-12-06 기획자 (가))
  // 여는 동안은 가리개를 그대로 — 사람 목록이 먼저 와도 빈자리의 AI 상대가 늦게 들어서지 않게
  const [opening, setOpening] = useState(() =>
    Boolean(squad) && !(['field', 'siege'] as const).every((k) => (ladderOf(profile, k)?.foes.length ?? 0) >= LADDER_SET));
  useEffect(() => {
    if (!opening) return;
    let live = true;
    void openLaddersOnServer().then((p) => { if (!live) return; if (p) onProfile(p); setOpening(false); });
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
  const loading = field === null || siege === null || opening;

  const atk = sumTally(squad?.record ?? {});
  const shown = PAGES[page]!;

  /** 그 갈래의 지도 줄 — 사람(가까운 차례)이 먼저, 빈자리는 AI 상대(안 깬 칸 먼저, 벌의 순서) */
  const linesOf = (kind: LadderKind, real: Line[]): Line[] => {
    const set = ladderOf(profile, kind);
    const ai = squad ? ladderShown(set, PAGE_ROWS - Math.min(PAGE_ROWS, real.length)) : [];
    return [...real.slice(0, PAGE_ROWS), ...ai.map((i): Line => {
      const f = set!.foes[i]!;
      const stage = set!.stage + i;
      return {
        key: `ai-${kind}-${stage}`, city: townName(f.town), size: f.entries.length, power: f.power,
        dim: false, ai: true, beaten: Boolean(f.beaten),
        icon: f.beaten ? PIN_ICON[kind].beaten : PIN_ICON[kind].live,
        tier: myPower === null ? null : rewardTier({ mine: myPower, theirs: f.power }),
        open: () => { setSaid(null); setFoe({ kind: 'ai', ladder: kind, stage, foe: f }); },
      };
    })];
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
        <p className="mch-desc" data-field="pageDesc">{t(`sortie.desc.${shown}` as StringKey)}</p>
        {shown === 'field' && (
          <MapBody
            got={field} empty={squad ? t('sortie.empty.field') : t('reason.ladder.noSquad')} mine={myPower} layout="penta"
            rows={linesOf('field', (field?.state === 'ok' ? field.rows : []).map((r) => ({
              key: r.uid, city: r.cityName, size: r.size, power: r.power,
              dim: r.cooldownSec !== null, ai: false, beaten: false, icon: PIN_ICON.field.live,
              tier: myPower === null ? null : rewardTier({ mine: myPower, theirs: r.power }),
              open: () => { setSaid(null); setFoe({ kind: 'field', row: r }); },
            })))}
          />
        )}
        {shown === 'siege' && (
          <MapBody
            got={siege} empty={squad ? t('sortie.empty.siege') : t('reason.ladder.noSquad')} mine={myPower} layout="cross"
            rows={linesOf('siege', (siege?.state === 'ok' ? siege.rows : []).map((r) => ({
              key: r.defenderId, city: r.cityName, size: r.entries.length, power: r.power,
              dim: false, ai: false, beaten: false, icon: PIN_ICON.siege.live,
              tier: myPower === null ? null : rewardTier({ mine: myPower, theirs: r.power }),
              open: () => { setSaid(null); setFoe({ kind: 'siege', row: r }); },
            })))}
          />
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

      {loading && !war && <BusyVeil label={t('sortie.searching')} />}
    </ScreenChrome>
  );
}

/** 지도 위 자리 하나 — 야전 · 공성전 · AI 상대가 같은 꼴 */
interface Line {
  key: string; city: string; size: number; power: number;
  /** 쿨다운 중(다시 걸 수 없다) — 흐리게, 안 눌린다 */
  dim: boolean;
  /** AI 상대 — 지도에서는 표시하지 않고 상세(`FoePopup`)의 이름 옆에 AI 표 */
  ai: boolean;
  /** 격파한 AI 상대 — 격파 그림으로 제자리에, 안 눌린다 */
  beaten: boolean;
  icon: GameIconName;
  tier: 'strong' | 'weak' | null;
  open: () => void;
}

/**
 * 아이콘 지름 — **내 전투력과 같으면 `PIN_EQ_REM`**, 나보다 셀수록 크게 · 약할수록 작게(비율의 `PIN_GAIN`제곱 — 10% 차이도 눈에 띄게),
 * `PIN_MIN_REM` ~ `PIN_MAX_REM` 안에서. 내 전투력을 모르면(공격대 없음) 모두 같은 크기
 */
const PIN_EQ_REM = 2.1;
const PIN_MIN_REM = 1.7;
const PIN_MAX_REM = 2.8;
const PIN_GAIN = 2.5;
const pinRem = (power: number, mine: number | null): number =>
  mine ? Math.min(PIN_MAX_REM, Math.max(PIN_MIN_REM, PIN_EQ_REM * (power / mine) ** PIN_GAIN)) : PIN_EQ_REM;

/** 지도의 자리 순서 — 내 전투력에 가장 가까운 상대가 0번(온라인 오각형의 꼭대기 · 오프라인의 한가운데), 나머지는 이름표(`key`)로 섞은 차례.
 *  섞음은 키의 해시라 다시 그려도 · 다시 찾아도 같은 상대는 같은 자리다 */
function placeOrder(rows: readonly Line[], mine: number | null): Line[] {
  if (rows.length === 0) return [];
  const m = mine ?? 0;
  const near = rows.reduce((best, r) => (Math.abs(r.power - m) < Math.abs(best.power - m) ? r : best));
  const rest = rows.filter((r) => r !== near).sort((x, y) => hash32(0x5ad, keyNum(x.key)) - hash32(0x5ad, keyNum(y.key)));
  return [near, ...rest];
}
const keyNum = (key: string): number => [...key].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);

/**
 * 상대 지도 (2026-12-06 · 12-07 기획자) — 펼친 두루마리(`ui/scroll.png`) 위에 옅은 지도(`ui/chessmap.png`, 가장자리를 흐린다),
 * 그 위 다섯 자리에 아이콘(온라인 군세 깃발 · 오프라인 궁궐) + 아래 이름(두 줄까지) + 오른쪽 위 전투력 · 오른쪽 아래 인원 수.
 * 자리는 **온라인이 오각형**(꼭대기 · 위 양옆 · 아래 둘), **오프라인이 가운데 + 네 귀퉁이**(`layout`). AI 상대는 지도에서 표시하지 않는다 — 상세에서 알린다
 */
function MapBody({ got, rows, empty, mine, layout }: {
  got: Got<unknown> | null; rows: Line[]; empty: string; mine: number | null; layout: 'penta' | 'cross';
}): React.JSX.Element {
  return (
    <div className="mch-map" data-field="rows" data-count={rows.length} data-layout={layout}>
      <div className="mch-map-in">
        {got === null ? null : rows.length === 0 ? (
          <p className="gpl-paper mch-empty" data-field="listState" data-state={got.state === 'failed' ? 'failed' : 'empty'}>
            {got.state === 'failed' ? t('sortie.failed') : empty}
          </p>
        ) : placeOrder(rows.slice(0, PAGE_ROWS), mine).map((r, i) => {
          const d = pinRem(r.power, mine);
          return (
            <button key={r.key} type="button" className="mch-pin" data-action="openFoe" data-target={r.key} data-slot={i}
              data-tier={r.tier ?? ''} data-power={r.power} data-dim={r.dim ? '1' : '0'} data-ai={r.ai ? '1' : '0'}
              data-beaten={r.beaten ? '1' : '0'} disabled={r.dim || r.beaten} onClick={r.open}
              style={{ '--pin': `${d.toFixed(2)}rem`, '--pin-pad': `${(PIN_MAX_REM - d).toFixed(2)}rem` } as React.CSSProperties}
              aria-label={`${r.city}${r.beaten ? ` · ${t('sortie.beaten')}` : ''} · ${t('squads.col.power')} ${r.power.toLocaleString()} · ${t('sortie.col.size')} ${r.size}`}>
              <span className="mch-pin-ic">
                <GameIcon name={r.icon} label="" />
                <b className="mch-pin-pw" data-field="power">{r.power.toLocaleString()}</b>
                <b className="mch-pin-n" data-field="size">{r.size}</b>
              </span>
              <span className="mch-pin-nm" data-field="city">{r.city}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * 상대 군세 팝업 — 장수마다 기물 · 사진 · 이름 · 레벨 배지 · 등급, 그 밑에 전투력 · 예상 승률.
 * 사람 야전은 [선전포고](걸리면 `onDeclared` — 화면이 정관정요 로딩으로 덮는다), 공성전 · AI 상대는 [전투준비](상대 정하기 → 시작).
 * AI 상대는 이름(지명) 오른쪽에 AI 표.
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

  const entries = foe.kind === 'ai' ? foe.foe.entries : foe.row.entries;
  const power = foe.kind === 'ai' ? foe.foe.power : foe.row.power;
  const title = foe.kind === 'ai' ? townName(foe.foe.town) : foe.row.cityName;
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
      // AI 상대 — 서버가 그 칸(단계)의 상대로 판을 굳힌다. 그새 깼거나 벌이 바뀌었으면 목록을 다시
      const m = await matchLadderOnServer(foe.ladder, foe.stage);
      if (!alive.current) return;
      if (!m.ok) {
        setBusy(false);
        if (m.code === 'ladder.beaten' || m.code === 'ladder.gone') { onGone(); return; }
        setErr(codeText(m.code, 'siege.err.start'));
        return;
      }
      opponent = m.opponent;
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
          <h2 className="cap sqv-head mch-foe-head" data-field="foeTitle">
            <span className="mch-foe-nm">{title}</span>
            {foe.kind === 'ai' && <GameIcon name="opp-ai-badge" label={t('sortie.aiMark')} className="mch-foe-ai" />}
          </h2>
          <FoeRoster entries={entries} />
          <p className="mch-odds" data-field="odds">
            {t('match.odds', { mine: myPower.toLocaleString(), theirs: power.toLocaleString(), pct: Math.round(winChance(myPower, power) * 100) })}
          </p>
          {weak && <p className="note mch-weak" data-field="weak"><GameIcon name="mk-warn" label={t('siege.weak')} text /></p>}
          {(foe.kind === 'siege' || (foe.kind === 'ai' && foe.ladder === 'siege')) && <p className="hint mch-rule" data-field="siegeRule">{t('siege.rule')}</p>}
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
