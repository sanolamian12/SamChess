/**
 * 결과 화면 눈 확인 — 로그인 · 전투 없이 결과 두루마리만 (2026-11-26).
 *
 *   ?result=win                사람 대전 승리(적 King 격퇴 · 군량 +2 · 재료 +1 · 캐릭터 1명)
 *   ?result=win&why=wipeOut    사유만 바꿔 — wipeOut · supplyTaken · kingDown · surrender
 *   ?result=siege              공성전 승리(적 전멸 · 캐릭터 1명)
 *   ?result=lose · draw        패배 · 무승부(캐릭터 1명)
 *   ?result=raid               도적떼 막아 냄(적 전멸 · 군량 +1 · 캐릭터 1명)
 *   ?result=raidLost           도적떼에 약탈당함
 *   ?result=tutorial           튜토리얼 승리(임무 완료)
 *   &n=5                       전과 장의 장수 수(3 ~ 5, 기본 3)
 *   &pass=45                   출정록 점수 줄
 *   &lang=en                   언어
 *
 * 계정은 만들기만 하고 저장하지 않는다. [도시로]는 처음부터 다시 튼다.
 */

import { useRef, useState } from 'react';
import { createProfile } from '@samchess/meta';
import type { BattleOutcome, BattleRewards, PlayerProfile } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { ResultScreen, TutorialResultScreen } from './ResultScreen.tsx';
import { RaidResultScreen } from './RaidBattleScreen.tsx';
import { useFrameFit } from './useFrameFit.ts';
import { setLang, t } from '../i18n/index.ts';
import type { Lang, StringKey } from '../i18n/index.ts';

const O = (id: string): OfficerId => id as OfficerId;

export function ResultDemo({ params }: { params: URLSearchParams }): React.JSX.Element {
  const frameRef = useRef<HTMLDivElement>(null);
  useFrameFit(frameRef);
  const [round, setRound] = useState(0);
  const lang = params.get('lang');
  if (lang) setLang(lang as Lang);
  const kind = params.get('result') ?? 'win';
  const profile = createProfile('결과성', 1);
  const again = (): void => setRound((r) => r + 1);
  const n = Math.min(5, Math.max(3, Number(params.get('n') ?? 3) || 3));

  const field: BattleRewards = { grain: 2, materials: 1, cards: [{ officer: O('gan-ong'), grade: 'B' }] };
  const one: BattleRewards = { grain: 1, materials: 0, cards: [{ officer: O('gyeong-mu'), grade: 'D' }] };
  const record: BattleOutcome = {
    result: 'win', opponent: 'field', at: 0, power: { mine: 600, theirs: 600 },
    picks: Object.keys(profile.roster).slice(0, n).map((officer, i) => ({ piece: (['King', 'Rock', 'Bishop', 'Knight', 'Pawn'] as const)[i]!, officer: O(officer) })),
    kills: { [Object.keys(profile.roster)[0]!]: 2 },
    // 퇴각만 한 장수(마지막) · 퇴각하며 다친 장수(끝에서 둘째) — 전과 장의 퇴각 · 부상 아이콘 확인
    fallen: Object.keys(profile.roster).slice(n - 2, n).map(O),
    injuries: [{ officer: O(Object.keys(profile.roster)[n - 2]!), wounds: { overkill: true } }],
  };

  let body: React.JSX.Element;
  if (kind === 'raid' || kind === 'raidLost') {
    const won = kind === 'raid';
    const p: PlayerProfile = {
      ...profile,
      raid: { ...(profile.raid ?? {}), status: won ? 'won' : 'lost', loot: won ? 0 : 4, ...(won ? { rewards: one } : {}) } as NonNullable<PlayerProfile["raid"]>,
    };
    body = <RaidResultScreen key={round} profile={p} banditsLeft={won ? 0 : 2} outcomeKind={won ? (params.get('why') ?? 'wipeOut') : 'wipeOut'} error={null} onFarm={again} />;
  } else if (kind === 'tutorial') {
    body = <TutorialResultScreen key={round} id="basic-1" rewards={{ grain: 1, materials: 1, cards: [one.cards[0]!] }} onBack={again} />;
  } else {
    const result = kind === 'lose' ? 'lose' : kind === 'draw' ? 'draw' : 'win';
    const why = params.get('why') ?? (kind === 'siege' ? 'wipeOut' : result === 'win' ? 'kingDown' : result === 'draw' ? 'draw' : 'kingDown');
    body = (
      <ResultScreen key={round} profile={profile} size={n} result={result} outcome={t(`battle.outcome.${why}` as StringKey)} outcomeKind={why}
        rewards={result === 'win' && kind !== 'siege' ? field : one} record={{ ...record, result }} voided={null} passPoints={Number(params.get('pass') ?? 0)} onHome={again} />
    );
  }
  return <div id="frame" className="meta" ref={frameRef}>{body}</div>;
}
