/**
 * 상대 군세 상세의 판 (2026-12-07 기획자 — 출정하기의 상대 상세에서 떼어 냄, 2026-12-08). 출정하기(`SortieScreen`의 `FoePopup`)와
 * 받은 선전포고(`WarPanel`의 `WarInbox`)가 같은 판을 본다 — 받는 사람도 「누가 · 얼마나 센 부대로 · 무엇을 걸고」를 같은 눈으로 본다.
 *
 * 위에서부터 머리(상대 이름 + 표) · 「적군」(전투력 + 부대 그림 띠) · 승리 · 패배 조건 · 보상 두 줄(승리 쪽 끝에 승점), 그 밑은 자리마다 다른 것(`children`).
 */
import type { BattleResult, LadderKind, RewardSpec, WinKind } from '@samchess/meta';
import { opponentMembers, rewardKey, rewardSpecOf } from '@samchess/meta';
import type { RosterEntry } from '@samchess/rules';
import { GameIcon } from './GameIcon.tsx';
import { GradeBadge } from './GradeBadge.tsx';
import { TeamStrip } from './TeamStrip.tsx';
import { pieceArtUrl } from '../ui/pieceIcon.ts';
import { t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import type { GameIconName } from '../ui/gameIcon.ts';

/**
 * 승리 · 패배 조건 한 줄 — 그림 + 한 낱말(2026-12-07 기획자). 「적 King」 · 「아군 King」은 그림의 색(북군 붉은 · 남군 푸른 King)이 말하고,
 * 글은 일어나는 일 하나(격퇴 · 점령 · 퇴각 · 함락)만 — 그래서 승리 · 패배를 두 단으로 나란히 놓는다
 */
type CondIcon = GameIconName | { king: 'foe' | 'mine' };
interface CondLine { icon: CondIcon; key: StringKey }

/**
 * 판의 승패 조건 — 엔진의 결말(`kingDown` · `supplyTaken`)을 옮긴 것. 야전은 양쪽 다 군량고가 있고, 수성전은 북군(수비)의 군량고 대신 성채가 선다.
 * 수성전의 60일 `timeLimit`(수비 승)은 적지 않는다 — 단마다 두 줄로 맞춘다 (2026-12-07 기획자)
 */
const CONDITIONS: Record<LadderKind, { win: CondLine[]; lose: CondLine[] }> = {
  field: {
    win: [{ icon: { king: 'foe' }, key: 'sortie.cond.defeat' }, { icon: 'out-supply', key: 'sortie.cond.capture' }],
    lose: [{ icon: { king: 'mine' }, key: 'sortie.cond.retreat' }, { icon: 'out-supply', key: 'sortie.cond.fall' }],
  },
  siege: {
    win: [{ icon: { king: 'foe' }, key: 'sortie.cond.defeat' }],
    lose: [{ icon: { king: 'mine' }, key: 'sortie.cond.retreat' }, { icon: 'out-supply', key: 'sortie.cond.fall' }],
  },
};

/** 조건 줄마다 밑에 까는 붓 획 (2026-12-07 기획자) — 승리 쪽빛 · 옥색, 패배 주홍 · 녹슨 갈색(`era-stroke-b-{n}` ← `era-stroke-{색}`) */
const COND_STROKES: Record<'win' | 'lose', readonly string[]> = {
  win: ['ui/era-stroke-b-7.png', 'ui/era-stroke-b-5.png'],
  lose: ['ui/era-stroke-b-4.png', 'ui/era-stroke-b-2.png'],
};

function CondItem({ c, stroke }: { c: CondLine; stroke: string }): React.JSX.Element {
  return (
    <li data-cond={c.key} className="mch-cond">
      {typeof c.icon === 'string'
        ? <GameIcon name={c.icon} label={t(c.key)} className="mch-cond-ic" />
        : <img className="mch-cond-ic mch-cond-king" src={pieceArtUrl('King', c.icon.king === 'mine')} alt="King" title="King" draggable={false} data-king={c.icon.king} />}
      <span className="mch-cond-word" style={{ borderImageSource: `url(${stroke})` }}>{t(c.key)}</span>
    </li>
  );
}

const GRADE_ORDER = ['S', 'A', 'B', 'C', 'D', 'E'];

/**
 * 보상 한 단 — 카드 줄(그 카드가 나올 수 있는 등급 배지들 + 카드 × n), 그 밑 한 줄에 자재 · 군량(두루마리 종이에는 두 줄이 든다 — 석 줄이던 야전 승리는 넘쳤다).
 * 같은 풀의 카드는 한 줄로 모은다. 정산이 주는 줄(`rewardSpecOf`)에서 내고 0인 칸은 안 적는다
 */
/** 보상 줄 — 두루마리 종이 안의 목록. 도적단 퇴치 화면(`RaidPrepScreen`)도 같은 줄을 쓴다 */
export function RewardLines({ spec, points }: { spec: RewardSpec; points?: number | null | undefined }): React.JSX.Element {
  const cards: { grades: string[]; n: number }[] = [];
  for (const c of spec.cards) {
    const grades = GRADE_ORDER.filter((g) => (c.owned as readonly string[]).includes(g) || (c.fresh as readonly string[]).includes(g));
    const same = cards.find((x) => x.grades.join() === grades.join());
    if (same) same.n += 1; else cards.push({ grades, n: 1 });
  }
  return (
    <ul>
      {cards.map((c) => (
        <li key={c.grades.join()} className="mch-rw" data-kind="cards" data-grades={c.grades.join('')} data-n={c.n}>
          <span className="mch-rw-grades">{c.grades.map((g) => <GradeBadge key={g} grade={g} />)}</span>
          <GameIcon name="res-card" label={t('market.status.cards')} />
          <span className="mch-rw-n">× {c.n}</span>
        </li>
      ))}
      {(spec.materials > 0 || spec.grain > 0 || points != null) && (
        <li className="mch-rw" data-kind="goods">
          {spec.materials > 0 && <span className="mch-rw-part" data-kind="materials" data-n={spec.materials}><GameIcon name="res-materials" label={t('city.materials')} /><span className="mch-rw-n">+{spec.materials}</span></span>}
          {spec.grain > 0 && <span className="mch-rw-part" data-kind="grain" data-n={spec.grain}><GameIcon name="res-grain" label={t('main.grain')} /><span className="mch-rw-n">+{spec.grain}</span></span>}
          {/* 승점 — 랭킹의 점수 아이콘(2026-12-09 기획자). 사람 · 사람이 세운 수성군을 이길 때만 쌓이므로 AI 상대에게는 없다 */}
          {points != null && <span className="mch-rw-part" data-kind="points" data-n={points}><GameIcon name="rec-points" label={t('ranking.col.total')} /><span className="mch-rw-n">+{points}</span></span>}
        </li>
      )}
    </ul>
  );
}

/** 「적군」 — 부대 그림 띠(`TeamStrip`, 부대 관리와 같은 꼴). 기물은 북군 색, 띠는 판의 갈래 */
function FoeTeam({ entries, board }: { entries: readonly RosterEntry[]; board: LadderKind }): React.JSX.Element {
  const members = opponentMembers({ kind: 'ai', id: null, squadName: null, entries: [...entries], power: 0 });
  return <TeamStrip members={members} bg={board} mine={false} field="foeMembers" />;
}

/** 판 하나 — `top`은 판 맨 위(닫기 단추 · 머리표), `children`은 보상 밑(말 · 단추) */
export function FoeCard({ title, mark, markLabel, ai, power, entries, board, tier, winKind, points, top, children, className }: {
  title: string; mark: GameIconName; markLabel: string; ai: boolean;
  power: number; entries: readonly RosterEntry[];
  /** 판의 갈래 — 야전 판 · 수성전 판 (조건 · 띠 배경) */
  board: LadderKind;
  /** 이 상대가 센가 약한가 — 보상표의 줄 */
  tier: 'strong' | 'weak';
  /** 이긴 판의 카드 갈래 */
  winKind: WinKind;
  /** 이기면 받는 승점(`winPoints`) — AI 상대는 승점이 없어 `null` */
  points: number | null;
  top?: React.ReactNode; children?: React.ReactNode; className?: string;
}): React.JSX.Element {
  const reward = (result: BattleResult): RewardSpec => rewardSpecOf(rewardKey(result, tier), winKind);
  const cond = CONDITIONS[board];
  return (
    <section className={`place-panel sqv-panel srt-peek mch-foe${className ? ' ' + className : ''}`} data-power={power}>
      {top}
      <h2 className="mch-foe-head" data-field="foeTitle" data-ai={ai ? '1' : '0'}>
        <span className="mch-foe-nm">{title}</span>
        <GameIcon name={mark} label={markLabel} className="mch-foe-mark" />
      </h2>
      {/* 세 장(적군 · 조건 · 보상)은 같은 높이 — 머리 줄(그림) + 몸 */}
      <div className="mch-foe-ch" data-field="army">
        <div className="mch-foe-chead">
          <span className="mch-foe-pw" data-field="foePower">
            <GameIcon name="stat-power-badge" label={t('barracks.force.power')} />
            <span className="mch-foe-chname">{t('sortie.foe.power')}</span>
            <b>{power.toLocaleString()}</b>
          </span>
        </div>
        <FoeTeam entries={entries} board={board} />
      </div>
      <div className="mch-foe-ch mch-foe-duo" data-field="conditions">
        {(['win', 'lose'] as const).map((r) => (
          <div key={r} className="mch-foe-sec" data-field={r}>
            <div className="mch-foe-chead">
              <GameIcon name={r === 'win' ? 'rec-win' : 'rec-lose'} label={t(r === 'win' ? 'sortie.foe.win' : 'sortie.foe.lose')} />
              <span className="mch-foe-chname">{t(r === 'win' ? 'result.win' : 'result.lose')}</span>
            </div>
            <ul>{cond[r].map((c, i) => <CondItem key={c.key} c={c} stroke={COND_STROKES[r][i] ?? COND_STROKES[r][0]!} />)}</ul>
          </div>
        ))}
      </div>
      <div className="mch-foe-ch mch-foe-duo" data-field="reward" data-tier={tier}>
        {(['win', 'lose'] as const).map((r) => (
          <div key={r} className="mch-foe-sec" data-result={r}>
            <div className="mch-foe-chead" title={t(r === 'win' ? 'sortie.foe.winReward' : 'sortie.foe.loseReward')}>
              <span className="mch-foe-chname">{t(r === 'win' ? 'sortie.foe.onWin' : 'sortie.foe.onLose')}</span>
            </div>
            <RewardLines spec={reward(r)} points={r === 'win' ? points : null} />
          </div>
        ))}
      </div>
      {children}
    </section>
  );
}
