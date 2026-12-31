/**
 * 배수진 (2026-12-28, `Design/중원_기획.md` §4-3) — 끝없이 오는 Wave를 단체 출전 부대로 막는다. 규칙은 meta `waves.ts` · `wavesRun.ts`.
 * ```
 * 상단 판   군막의 단체 출전 부대 그림만 (최고 기록 · Wave 글은 안 적는다 — 순위표에 있다)
 * 중간 판   이달의 순위 — 순위 · 도시 · Wave (날짜). 내 줄은 금빛 테, 이 쪽에 없으면 맨 아래에 붙는다
 * 하단 판   [출진하기] 하나 — 부대는 군막에서만 꾸린다
 * ```
 */
import { useEffect, useState } from 'react';
import { officerById } from '@samchess/data';
import { campTeam, canStartWaves, waveDays, wavesGrain } from '@samchess/meta';
import type { AiBattleState, PlayerProfile, WavesRankRow, WavesRanking } from '@samchess/meta';
import { startWavesOnServer, wavesRanking } from '../meta/waves.ts';
import { t } from '../i18n/index.ts';
import { reasonText } from '../i18n/reason.ts';
import { useLang } from '../i18n/useLang.ts';
import { BusyVeil } from './BusyVeil.tsx';
import { FieldScreen } from './FieldScreen.tsx';
import { PageArrow } from './PageArrow.tsx';
import { Say } from './Steward.tsx';
import { TeamStrip } from './TeamStrip.tsx';
import { useServerCall } from './market/parts.tsx';

const PAGE = 5;
const MEDAL = ['icons/medal-gold.png', 'icons/medal-silver.png', 'icons/medal-bronze.png'];

function Row({ row, mine }: { row: WavesRankRow; mine: boolean }): React.JSX.Element {
  const medal = MEDAL[row.rank - 1];
  return (
    <div className="waves-row" data-rank={row.rank} data-mine={mine ? '1' : undefined}>
      <span className="rk">{medal ? <img src={medal} alt={String(row.rank)} title={String(row.rank)} /> : row.rank}</span>
      <span className="nm">{row.cityName}</span>
      <b>{row.waves} ({waveDays(row.time)})</b>
    </div>
  );
}

export function WavesScreen({ profile, onHome, onStart }: {
  profile: PlayerProfile; onHome: () => void;
  /** 서버가 판을 굳혔다 — 받은 계정이 정본이다 */
  onStart: (p: PlayerProfile, ai: AiBattleState) => void;
}): React.JSX.Element {
  useLang();
  /** `undefined`는 아직 받는 중, `null`은 못 받았다 */
  const [board, setBoard] = useState<WavesRanking | null | undefined>(undefined);
  const [page, setPage] = useState(0);
  const { busy, note, run } = useServerCall(() => {});
  useEffect(() => { let on = true; void wavesRanking().then((r) => { if (on) setBoard(r); }); return () => { on = false; }; }, []);

  const rows = board?.rows ?? [];
  const mine = board?.mine ?? null;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
  const can = canStartWaves(profile);
  const team = campTeam(profile);

  return (
    <FieldScreen
      place="laststand"
      guide="laststand"
      onHome={onHome}
      top={(
        <TeamStrip bg="field" mine field="wavesTeam" members={team.map(({ piece, officer }) => {
          const data = officerById.get(officer)!;
          return { piece, officer, name: data.name, grade: data.grade, level: profile.roster[officer]!.level };
        })}>
          <span className="frm-stroke frm-stroke-locked frm-stroke-attack">{t('barracks.squad.unformed')}</span>
        </TeamStrip>
      )}
      actions={(
        <button className="btn wide primary" data-action="wavesGo" disabled={!can.ok || busy}
          onClick={() => run(async () => {
            const r = await startWavesOnServer();
            if (r.ai) onStart(r.profile, r.ai);
            return r.profile;
          })}>
          <span className="lbl ruins-go">{t('waves.go')}{team.length > 0 && <span className="ruins-cost"><img src="market/grain.png" alt={t('main.grain')} />{wavesGrain(profile)}</span>}</span>
        </button>
      )}
      layer={<>
        <Say text={note} who="army" level={profile.cityLevel} name="wavesNote" repeat />
        <BusyVeil busy={busy} scene="sortie" />
      </>}
    >
      <section className="place-panel waves-panel" data-field="waves" data-state={board === undefined ? 'loading' : board === null ? 'failed' : 'ready'} data-n={rows.length}>
        <PageArrow dir="prev" show={pages > 1} disabled={page === 0} onClick={() => setPage(page - 1)} />
        <div className="waves-head">
          <span>{t('collection.rank.col.rank')}</span><span>{t('collection.rank.col.city')}</span>
          <span className="waves-unit" title={t('waves.record')}><img src="jungwon/wave.png" alt="Wave" />(<img src="ui/gi/days.png" alt={t('waves.days')} />)</span>
        </div>
        <div className="waves-list">
          {shown.map((r) => <Row key={r.rank} row={r} mine={r.rank === mine?.rank} />)}
          {mine && !shown.some((r) => r.rank === mine.rank) && <Row row={mine} mine />}
          {board !== undefined && rows.length === 0 && <p className="waves-none">{t(board ? 'waves.none' : 'waves.unreachable')}</p>}
        </div>
        <PageArrow dir="next" show={pages > 1} disabled={page === pages - 1} onClick={() => setPage(page + 1)} />
      </section>
      <Say text={can.ok ? null : reasonText(can)} who="army" level={profile.cityLevel} name="wavesWhy" />
    </FieldScreen>
  );
}
