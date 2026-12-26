/**
 * 전투 결과 — 세 결말과 보상 (GDD §6.4, 2026-08-18 개편 · 2026-10-12 화풍 · 2026-11-26 연출)
 *
 * ────────────────────────────────────────────────────────────────
 * 보상은 **이미 반영된 채로** 온다
 * ────────────────────────────────────────────────────────────────
 *
 * 승 · 무 · 패 모두 전투가 끝나는 순간 계정에 들어가 있고, 이 화면은 그것을 보여 주기만 한다.
 * 무승부의 「셋 중 택1」은 2026-10-27에 없어졌다 — 무승부는 패배와 같은 보상이다(GDD §6.4).
 *
 * ────────────────────────────────────────────────────────────────
 * 두루마리 위로 하나씩 「쿵」 튀어나온다 (2026-11-26 기획자)
 * ────────────────────────────────────────────────────────────────
 *
 * ```
 * 0초     두루마리가 번쩍하며 조금 커졌다 제 크기로 · 「결과표출」         (승리면 승리 곡 + 0.5초 뒤 환호)
 * 1초     큰 글씨 「승 리」 — 같은 강조 · 같은 소리
 * +0.7초  이긴 사유(적 전멸 · 군량고 탈취 · 적 King 격퇴 · 임무 완료 · 상대 항복 · 판정승) — 같은 강조 · 같은 소리
 * 누르면   글자가 슬며시 사라지고 → 받은 장수가 있으면 화면이 어두워지고 캐릭터 보상(장수 모집 결과와 같은 무대)
 * 닫으면   다시 밝아지며 「보 상」 · 군량 +n · 재료 +n · 받은 장수 줄이 **한꺼번에** 찍힌다(2026-11-27 기획자) — 안 준 보상은 줄째 없다
 *          → (대전이면) 전과 장
 * ```
 *
 * 줄 하나가 튀어나오는 것과 그 소리는 **같은 타이머 한 번**이 낸다(`ResultScroll`의 `popped`) — CSS 늦춤과 소리 시각을 따로 적으면
 * 둘이 갈린다. 튀어나오는 중에 누르면 남은 줄이 한꺼번에 서고(소리는 그 한 번), 다 선 뒤에 누르면 다음 장이다.
 * 캐릭터 보상이 없으면 「보상」 장은 없다 — 받은 것은 이미 첫 장에 다 적혔다.
 *
 * 두루마리는 승리 = 황금, 무승부·성립 안 함 = 비취, 패배 = 낡은 것(`SKIN`). 글자는 굵은 명조(견명조 결)다 —
 * 웹에서 어느 기기든 같게 「Nanum Myeongjo」 800을 쓰고, 한글 밖의 문자는 언어마다 세리프로 물러난다.
 *
 * **성립하지 않은 판은 결말이 아니다** — 승/무/패 제목도, 보상도, 예상 승률도, 전과도
 * 뜨지 않는다. 뜨면 「무승부를 당했다」로 읽히고, 그건 §5-68이 일부러 안 준 것이다. 그 장은 예전처럼 쓸어 입힌다(`plain`).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { officerById } from '@samchess/data';
import { grainCost, winPoints } from '@samchess/meta';
import type { BattleOutcome, BattleResult, BattleRewards, PlayerProfile, TutorialId } from '@samchess/meta';
import type { Grade, RoomClose } from '@samchess/rules';
import { currentSession } from '../meta/auth.ts';
import { OfficerActionArt, OfficerArt } from './OfficerArt.tsx';
import { GradeBadge } from './GradeBadge.tsx';
import { Halo } from './market/parts.tsx';
import { CardRewardReveal } from './market/CardRewardReveal.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { resultBackdrop } from './backdrop.ts';
import type { ResultBackdropId } from './backdrop.ts';
import { t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { pickOfficerName } from '../i18n/story.ts';
import { GameIcon } from './GameIcon.tsx';
import type { GameIconName } from '../ui/gameIcon.ts';
import { playSfx } from '../audio/sfx.ts';

/** 결말 → 메달 (`battle.outcome.*`와 같은 열쇠). 무승부는 전적의 「무」 메달 */
const OUTCOME_ICON: Record<string, GameIconName> = {
  kingDown: 'out-king', wipeOut: 'out-wipe', supplyTaken: 'out-supply', surrender: 'out-surrender',
  timeLimit: 'out-timelimit', draw: 'rec-draw', objective: 'out-objective',
};

/** 큰 글씨 — 「승 리」처럼 한 글자씩 띄운다(한 · 중 · 일, 2026-11-26 기획자) */
const BIG: Record<BattleResult, StringKey> = {
  win: 'result.big.win', draw: 'result.big.draw', lose: 'result.big.lose',
};

/**
 * **이긴 사유** (2026-11-26 기획자) — 적 전멸(도적떼 · 사람 대전 · 공성전) · 군량고 탈취(사람 대전) · 적 King 격퇴(사람 대전 · 공성전) ·
 * 임무 완료(튜토리얼) · 상대 항복 · 판정승. **진 판 · 비긴 판은 사유 줄이 없다**(같은 날 기획자 — 옛 결말 글 「군주 격파」가
 * 진 쪽에서 내가 이긴 것처럼 읽혔고, 비긴 판의 「무승부」는 큰 글씨와 같은 말이다).
 */
const WIN_WHY: Record<string, StringKey> = {
  wipeOut: 'result.why.wipeOut', supplyTaken: 'result.why.supplyTaken', kingDown: 'result.why.kingDown', objective: 'result.why.objective',
  // 같은 날 기획자 — 상대 항복(누른 항복 · 정찰 뒤 이탈 · 턴 넘김 3번이 다 이것) · 판정승(시간 상한의 HP 합)도 사유를 붙인다
  surrender: 'result.why.surrender', timeLimit: 'result.why.timeLimit',
};

/** 이긴 사유 줄의 글 — 넷 밖이면 `null`(줄째 없다) */
export const winWhy = (kind: string | null | undefined): string | null =>
  (kind && WIN_WHY[kind] ? t(WIN_WHY[kind]!) : null);

/** 결말 → 두루마리. 성립하지 않은 판은 무승부와 같은 비취 두루마리다(기획자 지정) */
const SKIN: Record<ResultBackdropId, 'win' | 'draw' | 'lose'> = {
  win: 'win', draw: 'draw', lose: 'lose', void: 'draw',
};

/** 줄이 다 선 뒤 이만큼 머물면 저절로 다음 장 — 누르면 그 전에 넘어간다 */
export const PAGE_MS = 3500;
/** 두루마리가 번쩍하며 서는 시간 — CSS `brs-scroll-pop`과 같은 값 */
export const SCROLL_POP_MS = 600;
/** 두루마리가 선 뒤 첫 줄(큰 글씨)까지 — 「두루마리가 보인 뒤 1초 뒤」 */
export const FIRST_BEAT_MS = 1000;
/** 다음 장의 첫 줄까지 — 앞 장의 글자가 다 사라진 뒤 */
export const NEXT_BEAT_MS = 250;
/** 줄과 줄 사이 */
export const BEAT_STEP_MS = 700;
/** 승리 곡이 시작되고 환호가 얹히기까지 */
export const CHEER_DELAY_MS = 500;
/** 글자가 슬며시 사라지는 시간 — CSS `brs-fade-out`과 같은 값. 다음 장은 그 뒤에 */
export const FADE_OUT_MS = 650;
/** 두루마리째 어두워지는 시간 — 사이 연출(캐릭터 보상)은 다 어두워진 뒤에 뜬다 */
export const VEIL_IN_MS = 450;
/** 다시 밝아지는 시간 */
export const VEIL_OUT_MS = 700;
/** 밝아지기 시작하고 「보상」 장의 글자가 찍히기까지 */
const LIFT_BEAT_MS = 150;
/** 성립하지 않은 판의 장 — 예전처럼 쓸어 입히는 시간 */
const WIPE_IN_MS = 800;

type Page = 'title' | 'reward' | 'record';

/**
 * 한 장의 내용.
 * - `beats` — 차례로 「쿵」 튀어나오는 줄들(소리와 함께). 자리는 처음부터 잡혀 있어 줄이 설 때 다른 줄이 밀리지 않는다
 * - `together` — 줄을 하나씩이 아니라 **한꺼번에** 찍는다(「보상」 장 — 캐릭터 보상을 닫는 순간, 2026-11-27 기획자)
 * - `plain` — 튀어나오지 않고 쓸어 입히는 장(전과 · 성립 안 한 판)
 * - `extra` — 장에 함께 그리되 튀어나오지 않는 것(내관의 말)
 */
export interface ResultSheet {
  beats?: readonly React.ReactNode[];
  together?: boolean;
  plain?: React.ReactNode;
  extra?: React.ReactNode;
}

/**
 * 결말 제목의 글자 크기(cqw). 다른 언어는 글자 수가 많고 키릴 · 로마자는 넓어 종이를 넘친다(「Ялагдал」 실측).
 * 종이 안쪽 폭(약 70cqw)의 85%에 들게 줄인다 — 한자 · 가나 · 한글은 한 글자가 1em, 나머지(띄어쓰기 포함)는 약 0.65em.
 */
export function titleSize(text: string): number {
  const em = [...text].reduce((n, ch) => n + (/[ᄀ-ᇿ぀-ヿ㐀-鿿가-힯]/.test(ch) ? 1 : 0.65), 0);
  return Math.min(15, 60 / Math.max(em, 1));
}

const reducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

/** 큰 글씨 한 줄 — 「승 리」 · 「보 상」 자리 */
export function BigLine({ text, max = 15, field }: { text: string; max?: number; field?: string }): React.JSX.Element {
  return <h1 className="brs-ttl" data-field={field} style={{ fontSize: `${Math.min(max, titleSize(text))}cqw` }}>{text}</h1>;
}

/** 사유 한 줄 — 메달이 있으면 앞에 */
function WhyLine({ text, kind, field }: { text: string; kind?: string | undefined; field?: string }): React.JSX.Element {
  const icon = kind ? OUTCOME_ICON[kind] : undefined;
  return (
    <p className="brs-lede" data-outcome={kind} data-field={field}>
      {icon ? <GameIcon name={icon} label={text} text /> : text}
    </p>
  );
}

/**
 * 받은 군량 · 재료 줄 — **준 것만**(0이면 줄째 없다, 2026-11-26 기획자). 받은 장수는 그 아래 꼬마 줄(`RewardCards`)이 보여 준다.
 */
export function gainBeats(given: BattleRewards | null, points: number | null = null, pass = 0): React.ReactNode[] {
  if (!given) return [];
  const out: React.ReactNode[] = [];
  if (given.grain > 0) {
    out.push(
      <p className="brs-gain" data-field="gain-grain">
        <img src="market/grain.png" alt="" />
        <span className="k">{t('result.grain')}</span> <b className="v" data-field="grain">+{given.grain}</b>
      </p>,
    );
  }
  if (given.materials > 0) {
    out.push(
      <p className="brs-gain" data-field="gain-materials">
        <img src="market/materials.png" alt="" />
        <span className="k">{t('result.materials')}</span> <b className="v" data-field="materials">+{given.materials}</b>
      </p>,
    );
  }
  // 승점 — 랭킹의 점수 아이콘 + 수, 글자 없이(2026-12-09 기획자 — 출정하기 보상 줄과 같은 꼴). 사람 · 사람이 세운 수성군을 이긴 판만(`pointsOf`)
  if (points !== null) {
    out.push(
      <p className="brs-gain" data-field="gain-points">
        <img src="icons/record/rec-points.png" alt={t('ranking.col.total')} title={t('ranking.col.total')} />
        <b className="v" data-field="points">+{points}</b>
      </p>,
    );
  }
  // 출정록 점수(2026-12-26) — 시즌 중에 센 만큼만(`passGain`)
  if (pass > 0) {
    out.push(
      <p className="brs-gain" data-field="gain-pass">
        <img src="ui/scroll.png" alt="" />
        <span className="k">{t('pass.title')}</span> <b className="v" data-field="pass">+{pass}</b>
      </p>,
    );
  }
  return out;
}

/** 이 판으로 쌓인 승점 — 이긴 판 중 전적에 세는 판(야전 · 공성전)만, 정산(`applyBattleResult`)과 같은 셈. 아니면 `null` */
export const pointsOf = (record: BattleOutcome | null): number | null =>
  record && record.result === 'win' && record.opponent !== 'ai' ? winPoints(record.power) : null;

/** 받은 것이 하나라도 있는가 — 없으면 「보상」 장이 없다 */
export const hasRewards = (given: BattleRewards | null | undefined): given is BattleRewards =>
  !!given && (given.grain > 0 || given.materials > 0 || given.cards.length > 0);

/**
 * 「보상」 장 (2026-11-27 기획자) — 캐릭터 보상 연출(있으면)이 **먼저** 뜨고, 닫는 순간 두루마리에 「보 상」 · 군량 · 재료 · 받은 장수가
 * **한꺼번에** 찍힌다. 캐릭터 보상이 없으면 장이 열리자마자 한꺼번에.
 */
export function rewardSheet(given: BattleRewards, points: number | null = null, pass = 0): ResultSheet {
  const gains = gainBeats(given, points, pass);
  return {
    together: true,
    beats: [
      <BigLine key="t" text={t('result.rewards')} max={11} field="rewardsTitle" />,
      ...gains,
      ...(given.cards.length > 0 ? [<RewardCards key="c" cards={given.cards} />] : []),
    ],
  };
}

export function ResultScreen({
  profile, size, result, outcomeKind, rewards, record, voided, passPoints = 0, onHome,
}: {
  profile: PlayerProfile;
  /** 이 판의 규모 — 환불액(참가비)이 여기서 나온다 */
  /** 내 부대 인원 — 성립하지 않은 판의 환불 군량(= 참가비) */
  size: number;
  result: BattleResult;
  /** 결말 글 — 지금은 안 그린다(사유 줄은 `outcomeKind`에서 낸다). 부르는 자리가 여럿이라 받기는 한다 */
  outcome: string;
  /** 결말 판정값 — 사유 줄의 글 · 메달(`WIN_WHY` · `OUTCOME_ICON`) */
  outcomeKind?: string | undefined;
  /** 이미 반영된 보상. 성립하지 않은 판은 `null`이다 */
  rewards: BattleRewards | null;
  /** 판의 기록 — 전과 장이 보여 준다. 성립하지 않은 판은 `null` */
  record: BattleOutcome | null;
  /**
   * **성립하지 않은 판**이다 (GDD §3.9) — 결말도 보상도 전적도 없고 정산만 있다.
   *
   * 화면을 따로 만들지 않고 이 화면을 재사용한다: 나가는 길([도시로])이
   * 이미 여기 있고, 「무슨 일이 있었는지」를 팝업 하나에만 남기면 되짚을 수 없다.
   */
  voided?: { reason: RoomClose['reason']; refunded: boolean } | null;
  /** 이 판으로 오른 출정록 점수 */
  passPoints?: number;
  onHome: () => void;
}): React.JSX.Element {
  useLang();
  const cards = !voided && rewards ? rewards.cards : [];
  const pages: Page[] = voided ? ['title', 'reward'] : hasRewards(rewards) || passPoints > 0 ? ['title', 'reward', 'record'] : ['title', 'record'];
  const bg: ResultBackdropId = voided ? 'void' : result;
  const why = result === 'win' ? winWhy(outcomeKind) : null;

  const render = (page: Page): ResultSheet => {
    if (voided) {
      return {
        plain: page === 'title' ? (
          <>
            <h1 className="brs-ttl small">{t('result.void')}</h1>
            <p className="brs-lede" data-field="voidWhy">{t(`result.void.${voided.reason}`)}</p>
          </>
        ) : (
          <div className="brs-refund" data-field="voidSettle">
            <img src="market/grain.png" alt="" />
            <p data-field="refund">
              {voided.refunded ? t('result.void.refunded', { n: grainCost(record?.picks.length ?? size) }) : t('result.void.kept')}
            </p>
          </div>
        ),
      };
    }
    if (page === 'title') {
      return {
        beats: [
          <BigLine key="big" text={t(BIG[result])} field="verdict" />,
          ...(why ? [<WhyLine key="why" text={why} kind={outcomeKind} field="why" />] : []),
        ],
      };
    }
    if (page === 'reward') return rewardSheet(rewards ?? { grain: 0, materials: 0, cards: [] }, pointsOf(record), passPoints);
    return { plain: <RecordPage record={record!} cityName={profile.cityName} /> };
  };

  return (
    <ResultScroll
      bg={bg}
      pages={pages}
      // 받은 장수 카드는 「보상」 장에 들어서자마자 화면을 어둡게 하고 장수 모집 결과와 같은 무대로 — 닫으면 두루마리에 보상이 찍힌다 (2026-11-27 기획자)
      interlude={cards.length > 0
        ? { at: 'reward', render: (done) => <CardRewardReveal cards={cards} onDone={done} /> }
        : null}
      render={render}
      attrs={{ 'data-screen': 'result', 'data-result': voided ? 'void' : result, 'data-void': voided?.reason }}
      acts={(
        // 나가는 길은 [도시로] 하나 — 폭 전체 (2026-10-12 기획자 지정. [다시 편성]은 걷었다)
        <button className="btn primary wide" data-action="home" onClick={onHome}>
          <span className="lbl">{t('result.home')}</span>
        </button>
      )}
    />
  );
}

/**
 * **튜토리얼 승리** (2026-11-11 기획자) — 대전 · 도적떼를 이겼을 때와 같은 승리 두루마리: 「승 리」 → 「임무 완료」 → 보상.
 * 보상은 처음 끝낸 판만이다(군량 1 · 자재 1 · C~D급 카드 1장, 서버가 이미 반영해 보낸다 — `meta/tutorial.ts`의
 * `completeTutorial`). 다시 한 판이면 보상 줄 대신 「이미 받았다」고 적는다. 전과 장은 없다(전적에 안 센다).
 * 나가는 길은 튜토리얼 목록이다 — 다음 판을 고르러 간다.
 */
export function TutorialResultScreen({ id, rewards, onBack }: {
  id: TutorialId;
  rewards: BattleRewards | null;
  onBack: () => void;
}): React.JSX.Element {
  useLang();
  const cards = rewards?.cards ?? [];
  const pages: ('title' | 'reward')[] = hasRewards(rewards) ? ['title', 'reward'] : ['title'];
  const render = (page: 'title' | 'reward'): ResultSheet => page === 'title' ? {
    beats: [
      <BigLine key="big" text={t('result.big.win')} field="verdict" />,
      <WhyLine key="why" text={t('result.why.objective')} kind="objective" field="tutorial" />,
      ...(rewards ? [] : [<p key="already" className="brs-lede brs-already" data-field="rewards" data-already="1">{t('tut.result.already')}</p>]),
    ],
  } : rewardSheet(rewards!);
  return (
    <ResultScroll
      bg="win"
      pages={pages}
      interlude={cards.length > 0
        ? { at: 'reward', render: (done) => <CardRewardReveal cards={cards} onDone={done} /> }
        : null}
      render={render}
      attrs={{ 'data-screen': 'tutorialResult', 'data-result': 'win', 'data-tutorial': id }}
      acts={(
        <button className="btn primary wide" data-action="tutorials" onClick={onBack}>
          <span className="lbl">{t('tut.result.back')}</span>
        </button>
      )}
    />
  );
}

/**
 * 두루마리 껍데기 — 결말별 배경 · 번쩍 서기 · 줄마다 「쿵」 · 장 넘기기 · 사이 연출 · 마지막 장의 나가는 단추.
 *
 * 대전 결과(`ResultScreen`) · 도적떼 방어전 결과(`RaidResultScreen`) · 튜토리얼 결과가 함께 쓴다.
 * 장의 차례와 내용만 부르는 쪽이 정하고, 시간표(줄 사이 · 머무는 시간 · 사이 연출)는 여기 하나다 —
 * 세 화면이 따로 들고 있으면 한쪽만 낡는다.
 */
export function ResultScroll<P extends string>({ bg, pages, interlude, render, attrs, acts }: {
  bg: ResultBackdropId;
  pages: readonly P[];
  /**
   * **장 사이의 연출** — `at` 장에 들어서자마자 한 번, **그 장의 글자보다 먼저** (2026-11-27 기획자: 캐릭터 보상 → 「보상」).
   * 두루마리째 어두워지고(`VEIL_IN_MS`), 다 어두워지면 `render(done)`이 뜬다. `done`이 오면 어둠이 걷히며 그 장의 줄이 찍힌다.
   */
  interlude?: { at: P; render: (done: () => void) => React.ReactNode } | null;
  render: (page: P) => ResultSheet;
  /** 틀(`.brs-frame`)에 다는 `data-*` — 스모크가 고르는 자리 */
  attrs: Record<`data-${string}`, string | undefined>;
  /** 마지막 장에서만 서는 나가는 단추 */
  acts: React.ReactNode;
}): React.JSX.Element {
  const [idx, setIdx] = useState(0);
  const [leaving, setLeaving] = useState(false);
  /** 이 장에서 선 줄의 수 — 줄이 서는 것과 그 소리를 **같은 타이머**가 낸다 */
  const [popped, setPopped] = useState(0);
  /** 장 사이 연출의 걸음 — 어두워지는 중 → 연출 → 밝아지는 중 → 끝(`null`) */
  const [veil, setVeil] = useState<'dim' | 'show' | 'lift' | null>(null);
  const [interluded, setInterluded] = useState(false);
  const timers = useRef<number[]>([]);
  const page = pages[idx]!;
  const last = idx === pages.length - 1;
  const held = veil !== null;
  const skin = SKIN[bg];
  const sheet = render(page);
  const beats = sheet.beats ?? [];
  const gated = interlude != null && interlude.at === page && !interluded;
  const settled = popped >= beats.length;
  /** 줄을 찍어도 되는가 — 사이 연출이 걸린 장은 어둠이 걷히기 시작한 뒤에 */
  const open = !gated && (veil === null || veil === 'lift');

  const clearTimers = (): void => { timers.current.forEach((id) => window.clearTimeout(id)); timers.current = []; };

  // 두루마리가 서는 소리 · 승리면 곡 0.5초 뒤 환호 (곡은 `App`이 화면을 바꾸며 이미 틀었다)
  useEffect(() => {
    playSfx('result_pop');
    const cheer = bg === 'win' ? window.setTimeout(() => playSfx('victory_cheer'), CHEER_DELAY_MS) : 0;
    return () => window.clearTimeout(cheer);
  }, [bg]);

  // 사이 연출이 걸린 장 — 들어서자마자 어두워진다(글자는 연출이 끝난 뒤)
  useEffect(() => {
    if (!gated || held || leaving) return;
    setInterluded(true);
    setVeil('dim');
  }, [gated, held, leaving]);

  // 이 장의 줄을 세운다 — 하나씩(또는 `together`면 한꺼번에), 서는 순간 「결과표출」
  useEffect(() => {
    if (leaving || !open) return undefined;
    const sh = render(pages[idx]!);
    const n = (sh.beats ?? []).length;
    const from = idx === 0 ? SCROLL_POP_MS + FIRST_BEAT_MS : veil === 'lift' ? LIFT_BEAT_MS : NEXT_BEAT_MS;
    const quick = reducedMotion();
    if (sh.together) {
      if (n > 0) timers.current.push(window.setTimeout(() => { setPopped(n); playSfx('result_pop'); }, quick ? 0 : from));
    } else {
      for (let i = 0; i < n; i++) {
        timers.current.push(window.setTimeout(() => {
          setPopped(i + 1);
          playSfx('result_pop');
        }, quick ? 0 : from + i * BEAT_STEP_MS));
      }
    }
    return clearTimers;
    // 장이 바뀌거나 찍어도 되게 될 때만 — `render`는 렌더마다 새 함수다. 밝아지는 중 → 끝(`lift` → `null`)에는 다시 돌지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, leaving, open]);

  // 어두워지기 · 밝아지기는 시간으로만 넘어간다. 연출(`show`)은 `done`이 넘긴다
  useEffect(() => {
    if (veil !== 'dim' && veil !== 'lift') return undefined;
    const ms = reducedMotion() ? 0 : veil === 'dim' ? VEIL_IN_MS : VEIL_OUT_MS;
    const id = window.setTimeout(() => setVeil(veil === 'dim' ? 'show' : null), ms);
    return () => window.clearTimeout(id);
  }, [veil]);

  const next = useCallback((): void => {
    if (last || held || leaving) return;
    setLeaving(true);
    window.setTimeout(() => {
      setIdx((i) => i + 1);
      setPopped(0);
      setLeaving(false);
    }, reducedMotion() ? 0 : FADE_OUT_MS);
  }, [last, held, leaving]);

  /** 누르기 — 줄이 서는 중이면 남은 줄을 한꺼번에, 다 섰으면 다음 장 */
  const tap = (): void => {
    if (held || leaving || !open) return;
    if (popped < beats.length) {
      clearTimers();
      setPopped(beats.length);
      playSfx('result_pop');
      return;
    }
    next();
  };

  // 다 서면 `PAGE_MS` 뒤 저절로 넘긴다
  useEffect(() => {
    if (last || held || leaving || !settled || gated) return undefined;
    // 안내 내관이 이 장을 말하는 동안은 넘기지 않는다 (2026-11-14 — 첫 결과 안내가 가리킨 보상 칸이 말하는 도중 넘어갔다).
    // 기다리는 내관(`data-phase="wait"`)은 세지 않는다 — 결말 장에서는 내관이 넘어가기를 기다린다(`Steward`의 `HOLD_SELECTOR`)
    let timer = 0;
    const tick = (): void => {
      if (document.querySelector('.stw:not([data-phase="wait"])')) timer = window.setTimeout(tick, 500);
      else next();
    };
    timer = window.setTimeout(tick, PAGE_MS);
    return () => window.clearTimeout(timer);
  }, [idx, last, held, leaving, settled, gated, next]);

  return (
    <ScreenChrome backdrop={resultBackdrop(bg)} className="scr-result" account={currentSession()?.email ?? null}>
      <div className="brs-frame" {...attrs} data-page={page} data-last={last ? '1' : '0'} data-veil={veil ?? undefined}
        data-settled={settled ? '1' : '0'}>
        <div className="brs-stage" data-action="next" onClick={tap}>
          <figure
            className="brs-scroll"
            data-skin={skin}
            style={{ '--brs-pop': `${SCROLL_POP_MS}ms`, '--brs-in': `${WIPE_IN_MS}ms`, '--brs-out': `${FADE_OUT_MS}ms` } as React.CSSProperties}
          >
            {/* 그림자는 세 겹을 **감싼 이 층**에 건다 */}
            <div className="brs-art">
              <img className="brs-paper" src={`ui/result-scroll-${skin}.png`} alt="" draggable={false} />
            </div>
            {/* 서는 순간의 번쩍 — 두루마리 위에 한 번 */}
            <span className="brs-flash" aria-hidden />
            {/* 장이 바뀌면 `key`로 새로 만든다 */}
            <div key={idx} className={`brs-sheet${sheet.plain ? ' plain' : ''}${leaving ? ' out' : ''}${idx === 0 ? ' first' : ''}`}>
              {sheet.plain ?? (
                <>
                  {/* 서기 전의 줄도 자리는 잡아 둔다 — 줄이 설 때 다른 줄이 밀리지 않게 */}
                  {beats.map((b, i) => (
                    <div key={i} className="brs-beat" data-wait={i < popped ? undefined : '1'} aria-hidden={i < popped ? undefined : true}>{b}</div>
                  ))}
                </>
              )}
              {sheet.extra}
            </div>
          </figure>
          {/* 「누르면 다음으로」는 **언제나 자리를 잡고** 보이기만 바꾼다 — 줄이 다 선 순간 생기면 가운데 맞춤인 두루마리가 그만큼 위로 밀렸다(2026-11-27 기획자) */}
          <p className="brs-tap" data-hide={!last && !held && settled ? undefined : '1'} aria-hidden={!last && !held && settled ? undefined : true}>{t('result.tap')}</p>
        </div>

        {last && !leaving && settled && <div className="brs-acts">{acts}</div>}
      </div>
      {/* 두루마리까지 배경으로 보고 어둡게 — 연출은 이 어둠 위에 뜬다(연출 제 가리개는 `.brs-gacha`가 걷는다) */}
      {veil && <div className="brs-veil" data-veil={veil} style={{ '--brs-veil-in': `${VEIL_IN_MS}ms`, '--brs-veil-out': `${VEIL_OUT_MS}ms` } as React.CSSProperties} />}
      {veil === 'show' && interlude && <div className="brs-gacha">{interlude.render(() => setVeil('lift'))}</div>}
    </ScreenChrome>
  );
}

/**
 * 받은 장수 줄 — 「보상」 장에서 캐릭터 보상 연출이 끝난 뒤 튀어나온다. 장수는 판 위의 꼬마 캐릭터로 서고 이름은 그 오른쪽이다.
 * 줄마다 `data-grade`를 단다: 스모크가 글자가 아니라 속성으로 등급을 본다.
 */
function RewardCards({ cards }: { cards: BattleRewards['cards'] }): React.JSX.Element {
  return (
    <div className="brs-rewards" data-field="rewards">
      <div className="brs-rewardrow" data-cards={cards.length}>
        {cards.map((c, i) => {
          const o = officerById.get(c.officer);
          return (
            <div key={`${c.officer}-${i}`} className="brs-card" data-field="card" data-officer={c.officer} data-grade={c.grade}>
              <span className="brs-card-fig">
                <Halo grade={c.grade as Grade} />
                <OfficerActionArt officer={c.officer} className="brs-chibi" />
              </span>
              <span className="brs-card-id">
                <GradeBadge grade={c.grade} />
                <b>{o ? pickOfficerName(o) : c.officer}</b>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * 전과 장 — 출전한 꼬마 장수(판 위의 그 그림)가 줄지어 서고 머리 위에 격파 수, 퇴각한 장수는 흑백이다.
 * 이름 아래의 장수별 통산 승 / 무 / 패(2026-10-12)는 2026-11-20에 걷었다 — 장수 전적 칸이 없어졌다(기획자: 전적은 부대로 본다).
 */
function RecordPage({ record, cityName }: { record: BattleOutcome; cityName: string }): React.JSX.Element {
  const fallen = new Set(record.fallen ?? []);
  const injured = new Set((record.injuries ?? []).map((h) => h.officer));
  // 내 쪽은 도시 이름 — `mySquad`는 칸 id(`atk`)라 글자로 찍으면 안 된다. 남에게 보이는 부대 이름이 도시 이름이고 전투 화면도 양쪽을 도시로 부른다 (2026-12-09)
  const mine = cityName;
  // AI에게는 부대가 없다 — 이력과 같은 자리에서 「AI」라고 적는다
  const theirs = record.theirSquad ?? (record.opponent === 'ai' ? t('result.ai') : t('result.squadNone'));
  const vs = vsParts(mine, theirs);
  return (
    <div className="brs-record" data-field="record">
      {/* 「대」 자리에 도적단 퇴치 대치 판의 쌍검 + 폭발(붉은 네온) — 2026-12-14 기획자. 줄 글자는 1.5배 */}
      <h2 className="brs-cap brs-vs" aria-label={t('result.vs', { mine, theirs })}>
        <span className="brs-vs-side">{vs.left}</span>
        <span className="brs-vs-mid" aria-hidden="true">
          <img className="brs-vs-hit" src="duel/hit.png" alt="" />
          <img className="brs-vs-swords" src="icons/battle.png" alt="" />
        </span>
        <span className="brs-vs-side">{vs.right}</span>
      </h2>
      <ul className="brs-units" data-n={record.picks.length}>
        {record.picks.map((p) => {
          const o = officerById.get(p.officer);
          const out = fallen.has(p.officer);
          const hurt = injured.has(p.officer);
          const kills = record.kills?.[p.officer] ?? 0;
          const name = o ? pickOfficerName(o) : p.officer;
          // 이름 자리 — 다쳤으면 부상 아이콘, 퇴각만 했으면 퇴각 아이콘, 멀쩡하면 비워 둔다(자리는 남아 줄이 안 흔들린다). 이름은 걷었다(2026-12-14 기획자)
          const mark = hurt ? { src: 'icons/officer/st-injured.png', label: t('squad.status.injured') } : out ? { src: 'icons/outcome/out-wipe.png', label: t('result.fallen') } : null;
          return (
            <li key={p.officer} className={`brs-unit${out ? ' fallen' : ''}`} data-officer={p.officer} data-kills={kills}
              data-fallen={out ? '1' : '0'} data-injured={hurt ? '1' : '0'} title={name}>
              {/* 격파는 아이콘 + 숫자 — 「0 бут цохив」·「3 derrotados」처럼 글자로 적으면 다섯 칸이 서로 겹친다 */}
              <span className="brs-kill" title={t('result.kills', { n: kills })} aria-label={t('result.kills', { n: kills })}>
                <img src="ui/cmd/attack.png" alt="" />{kills}
              </span>
              <span className="brs-fig">
                {/* 퇴각한 장수는 서 있는 그림 그대로 흑백 — 움직이는 것은 살아남은 장수뿐이다 */}
                {out
                  ? <OfficerArt officer={p.officer} className="brs-chibi" primary="portrait" />
                  : <OfficerActionArt officer={p.officer} className="brs-chibi" />}
              </span>
              <span className="brs-mark" data-mark={hurt ? 'injured' : out ? 'fallen' : 'none'}>
                {mark && <img src={mark.src} alt={mark.label} title={mark.label} />}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * 「「결과성」 대 「AI」」를 양쪽 이름으로 가른다 — 가운데 낱말(대 · vs · 対 · эсрэг …)은 그림이 갈음하고, 따옴표는 이름에 붙여 둔다.
 * 언어마다 따옴표가 달라(「」 · “” · «») 글을 직접 짜지 않고 그 언어의 문장에서 떼어 낸다.
 */
function vsParts(mine: string, theirs: string): { left: string; right: string } {
  const raw = t('result.vs', { mine: '\u0001', theirs: '\u0002' });
  const [pre = '', rest = ''] = raw.split('\u0001');
  const [mid = '', post = ''] = rest.split('\u0002');
  const m = /^\s*([」”»]?)[\s\S]*?([「“«]?)\s*$/.exec(mid);
  return { left: `${pre}${mine}${m?.[1] ?? ''}`.trim(), right: `${m?.[2] ?? ''}${theirs}${post}`.trim() };
}
