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
 * - 선전포고를 건 뒤에는 **답이 올 때까지 정관정요 로딩**(`WarOutbox` — 검은 바탕 · 격언 두루마리 · 「○○○ 의 응답을 기다리는 중」 · 남은 시간 · 바닥 판 [취소]).
 *   수락되면 방에 붙어 전투로(`onWar`), 거절 · 시간 초과면 무관이 까닭을 말하고 목록을 다시 받는다.
 * - 공성전 목록에서는 **접속 중인 도시를 뺀다** — 그 도시는 공성전으로 못 친다(서버가 `siege.online`으로 거절, 야전 목록에 선다).
 *
 * - **오늘(UTC) 이미 친 도시**는 흐리게 남고(둘까지 — `siegeMapRows`), 누르면 상세는 보이되 [전투]가 꺼지고 무관이 까닭을 말한다(2026-12-25).
 *
 * 판 크기는 쪽 · 언어 · 상대 수와 무관하다 — 지도 판은 머리 판과 명령 판 사이를 꽉 채운다.
 */

import { PlaceBar } from './PlaceBar.tsx';
import { useGuide } from './useGuide.tsx';
import { useEffect, useRef, useState } from 'react';
import {
  LADDER_SET, attackSquadOf, guideSeen, squadGrainCost, ladderOf, ladderShown, pendingGuide, rewardTier, rosterPower,
  siegeMapRows, sumTally, toRosterEntries, winPoints,
} from '@samchess/meta';
import type {
  AiBattleState, FieldTarget, LadderFoe, LadderKind, MatchOpponent, PlayerProfile, SiegeListRow, Squad, SquadRole,
  WarView, WinKind,
} from '@samchess/meta';
import { hash32 } from '@samchess/rules';
import { currentSession } from '../meta/auth.ts';
import { matchLadderOnServer, openLaddersOnServer, startAiOnServer } from '../meta/aiBattle.ts';
import { fetchSiegeTargets, matchSiegeOnServer } from '../meta/siege.ts';
import { declareWar, fetchFieldTargets } from '../meta/war.ts';
import { placeBackdrop } from './backdrop.ts';
import { BusyVeil } from './BusyVeil.tsx';
import { CmdPanel } from './CmdPanel.tsx';
import { GameIcon } from './GameIcon.tsx';
import { FoeCard } from './FoeCard.tsx';
import { GrainCost } from './GrainCost.tsx';
import { PageArrow } from './PageArrow.tsx';
import { ForceLine } from './PlaceScreen.tsx';
import { stripBackArrow } from './RankingCommon.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { Say } from './Steward.tsx';
import { WarOutbox } from './WarPanel.tsx';
import type { WarBattle } from './WarPanel.tsx';
import { t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import type { GameIconName } from '../ui/gameIcon.ts';
import { useLang } from '../i18n/useLang.ts';

/** 지도의 자리 다섯 — 야전 · 공성전 모두 가까운 다섯까지, 모자라면 AI 상대 */
const PAGE_ROWS = 5;
const PAGES = ['field', 'siege'] as const;

/** 선전포고를 서버가 거절한 까닭 → 문구. 모르는 코드는 「걸지 못했다」 */
const WAR_ERRORS: Record<string, StringKey> = {
  'war.busy': 'war.err.busy', 'war.engaged': 'war.err.engaged', 'war.pending': 'war.err.pending',
  'war.cooldown': 'war.err.cooldown', 'war.noGrain': 'war.err.noGrain', 'war.offline': 'sortie.err.offline',
  'war.foeUnready': 'war.err.foeUnready', 'maintenance.soon': 'reason.maintenance.soon',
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

export function SortieScreen({ profile, onBack, onEditSquad, onProfile, onChange, onReady, onWar }: {
  profile: PlayerProfile;
  onBack: () => void;
  /** 머리 판의 공격대 줄 — 병영 메인과 같이 그 칸의 편집으로 */
  onEditSquad: (role: SquadRole) => void;
  /** 서버가 쓴 계정(AI 상대가 열렸다) — `PUT`으로 되올리지 않는다 */
  onProfile: (p: PlayerProfile) => void;
  /** 사람이 바꾼 계정 — 안내의 「들었다」. 서버로 올린다 */
  onChange: (p: PlayerProfile) => void;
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
      setSiege({ state: 'ok', rows: siegeMapRows([...(a ?? []), ...(b ?? [])], myPower, PAGE_ROWS) });
    });
    return () => { live = false; };
  }, [nonce]);
  const loading = field === null || siege === null || opening;

  const atk = sumTally(squad?.record ?? {});
  const shown = PAGES[page]!;
  // 오프라인 전투 쪽을 처음 열 때 (2026-12-18 기획자) — 12-07 화면을 새로 쓰며 끊겼던 것을 다시 잇는다.
  // 온라인 전투 쪽의 소개(`sortie.intro`)는 `App`의 화면 안내가 이 화면에 들어올 때 띄운다 — 그 말이 끝난 뒤에만
  const listGuide = useGuide(profile, onChange,
    shown === 'siege' && !loading && squad && guideSeen(profile, 'sortie.intro') ? pendingGuide(profile, 'siege') : null,
    'siege', {}, Boolean(foe || war));

  /** 그 갈래의 지도 줄 — 사람(가까운 차례)이 먼저, 빈자리는 AI 상대(안 깬 칸 먼저, 벌의 순서) */
  const linesOf = (kind: LadderKind, real: Line[]): Line[] => {
    const set = ladderOf(profile, kind);
    const ai = squad ? ladderShown(set, PAGE_ROWS - Math.min(PAGE_ROWS, real.length)) : [];
    return [...real.slice(0, PAGE_ROWS), ...ai.map((i): Line => {
      const f = set!.foes[i]!;
      const stage = set!.stage + i;
      return {
        key: `ai-${kind}-${stage}`, city: townName(f.town), size: f.entries.length, power: f.power,
        dim: false, fought: false, ai: true, beaten: Boolean(f.beaten),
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
              dim: r.cooldownSec !== null, fought: false, ai: false, beaten: false, icon: PIN_ICON.field.live,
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
              dim: false, fought: r.foughtToday, ai: false, beaten: false, icon: PIN_ICON.siege.live,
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
          onChange={onChange}
        />
      )}

      {war && squad && myPower !== null && (
        <WarOutbox
          initial={war} squad={squad} onBattle={onWar}
          onEnd={(why) => { setWar(null); setSaid(t(`war.end.${why}` as StringKey)); setNonce((n) => n + 1); }}
        />
      )}

      <BusyVeil busy={loading && !war} scene="sortie" />
      {listGuide.node}
    </ScreenChrome>
  );
}

/** 지도 위 자리 하나 — 야전 · 공성전 · AI 상대가 같은 꼴 */
interface Line {
  key: string; city: string; size: number; power: number;
  /** 쿨다운 중(다시 걸 수 없다) — 흐리게, 안 눌린다 */
  dim: boolean;
  /** 오늘 이미 공성전으로 친 도시 — 흐리게, 누르면 상세는 보인다 */
  fought: boolean;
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
              data-tier={r.tier ?? ''} data-power={r.power} data-dim={r.dim ? '1' : '0'} data-fought={r.fought ? '1' : '0'} data-ai={r.ai ? '1' : '0'}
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
 * 상대 군세 상세 (2026-12-07 기획자) — 위에서부터
 * 1. 머리: 상대 이름(출정하기 설명과 같은 글자 크기) + 오른쪽에 표(AI 상대는 AI 메달, 사람은 지도와 같은 군세 깃발 · 도시 궁궐)
 * 2. 「적군」 — 부대 관리 줄의 꼴에서 왼쪽 부대 메달 · 오른쪽 표지를 뺀 다섯 칸: 꼬마 왼쪽에 기물, 오른쪽에 레벨 배지
 * 3. 승리 조건 · 패배 조건 — 메달 + 짧은 글(야전 · 수성전이 다르다)
 * 4. 보상 — 승리 · 패배 두 줄(이 상대가 센가 약한가로 보상표의 줄을 고른다). 「약한 상대」 경고 · 예상 승률은 뺐다
 * 5. 사람 야전은 [선전포고], 공성전 · AI 상대는 [전투](오른쪽에 참가비) · [닫기]
 */
function FoePopup({ profile, foe, squad, myPower, onClose, onGone, onDeclared, onReady, onChange }: {
  profile: PlayerProfile; foe: Foe; squad: Squad; myPower: number;
  onClose: () => void;
  /** 그 상대가 사라졌다(수비군을 지웠다 · 방금 접속했다) — 목록을 다시 받는다 */
  onGone: () => void;
  onDeclared: (w: WarView) => void;
  onReady: (spent: PlayerProfile, opponent: MatchOpponent, ai: AiBattleState, squad: Squad) => void;
  onChange: (p: PlayerProfile) => void;
}): React.JSX.Element {
  // 처음 연 상대 — 무엇을 견줄지와 [전투] · [선전포고] (2026-12-16 기획자)
  const guide = useGuide(profile, onChange, pendingGuide(profile, 'sortieFoe'), 'foe', { war: foe.kind === 'field' });
  const [busy, setBusy] = useState(false);
  /** 오늘 이미 친 도시 — 단추를 끄고 무관이 까닭을 말한다. 낡은 목록이었으면 서버의 거절로 안다 */
  const [spent, setSpent] = useState(foe.kind === 'siege' && foe.row.foughtToday);
  const [err, setErr] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const entries = foe.kind === 'ai' ? foe.foe.entries : foe.row.entries;
  const power = foe.kind === 'ai' ? foe.foe.power : foe.row.power;
  const title = foe.kind === 'ai' ? townName(foe.foe.town) : foe.row.cityName;
  /** 판의 갈래 — 사람 야전 · AI 야전은 야전 판, 공성전 · AI 공성전은 수성전 판 */
  const board: LadderKind = foe.kind === 'ai' ? foe.ladder : foe.kind;
  const mark: GameIconName = foe.kind === 'ai' ? 'opp-ai-badge' : PIN_ICON[foe.kind].live;
  // 보상 — 이긴 판의 카드는 판의 갈래(사람 야전 = field, 그 밖 = siege — `winKindOf`), 군량 · 자재는 센가 약한가
  const tier = rewardTier({ mine: myPower, theirs: power });
  const winKind: WinKind = foe.kind === 'field' ? 'field' : 'siege';
  const cost = squadGrainCost(profile, squad.picks.map((p) => p.officer));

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
        if (m.code === 'siege.againToday') { setSpent(true); return; }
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
    if (!started.ok) { setBusy(false); setErr(codeText(started.code, 'siege.err.start')); return; }
    onReady(started.profile, opponent, started.ai, squad);
  };

  return (
    <>
    <div className="modal-back" data-modal="foe" data-kind={foe.kind} data-board={board} onClick={busy ? undefined : onClose}>
      <div className="srt-peek-wrap" onClick={(e) => e.stopPropagation()}>
        <FoeCard
          title={title} mark={mark} markLabel={foe.kind === 'ai' ? t('sortie.aiMark') : title} ai={foe.kind === 'ai'}
          power={power} entries={entries} board={board} tier={tier} winKind={winKind}
          points={foe.kind === 'ai' ? null : winPoints({ mine: myPower, theirs: power })}
          top={
            /* 닫기 — 장수 상세와 같은 붉은 체크(`icons/confirm.png`)가 둥실 (2026-12-07 기획자 — 아래 [닫기]는 걷었다) */
            <button className="srt-peek-x mch-foe-x" data-action="foeClose" disabled={busy} onClick={onClose} aria-label={t('sortie.peek.close')}>
              <img className="srt-peek-x-icon" src="icons/confirm.png" alt="" />
            </button>
          }
        >
          <Say text={spent ? t('reason.siege.againToday') : err} who="army" level={profile.cityLevel} name="foeError" repeat />
          <div className="mch-foe-acts">
            {foe.kind === 'field' ? (
              <button className="btn primary wide mch-foe-go" data-action="declare" disabled={busy} onClick={() => { void declare(); }}>
                <span className="lbl">{t('siege.declare')}</span>
              </button>
            ) : (
              <button className="btn primary wide mch-foe-go" data-action="foeReady" disabled={busy || spent} onClick={() => { void ready(); }}>
                <span className="lbl">{t('sortie.fight')}</span>
                <GrainCost n={cost} have={profile.grain} />
              </button>
            )}
          </div>
        </FoeCard>
      </div>
    </div>
    {/* 가리개 밖에 — 포털이어도 누름은 부모로 올라가, 말풍선을 누르면 팝업이 닫힌다 */}
    {guide.node}
    </>
  );
}
