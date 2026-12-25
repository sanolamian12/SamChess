/**
 * 수성 기록 팝업 — 머리 줄의 방패 단추(우편함 왼쪽)를 누르면 어느 화면에서든 뜬다 (2026-12-17 기획자)
 *
 * ```
 *   ╔══[ 수성 기록 ]══╗     방패 판(`ui/panel-defense-shield.png`) · 명패(`ui/plate-settings.png`)
 *   ║        ⌃         ║
 *   ║ 낙양                  ║  ← 네 변이 흐린 종이(`ui/paper-defense.png`) 위에 다섯 줄
 *   ║ 12.17 14:02  ⚔ 843  ◎ 👁 ║     공격한 도시 · 끝난 시각 | 적의 전투력(더 셌으면 그 밑에 「우리보다 +n」) | 결말 그림 | 다시 보기
 *    ╲       ⌄       ╱
 *      ╲___________╱
 *         [닫기]
 * ```
 *
 * 옛 대자보의 [방어 기록 보기] 화면(2026-10-28, 2026-11-20에 걷음)을 팝업으로 되살렸다 — 줄은 서버가 읽어 준 것 그대로다(`GET /defense`,
 * 최근 `DEFENSE_LIST_LIMIT`판). **여는 것이 곧 「다 봤다」**(`HeadTools`가 적는다)이고, 이번에 연 동안은 새 줄의 붉은 점이 남는다.
 * 눈 단추는 그 판을 다시 본다(`DefenseReplayScreen`). 규칙이 바뀌어 다시 볼 수 없는 판에는 눈 단추가 없다(2026-12-17 기획자).
 */

import { useRef, useState } from 'react';
import { DEFENSE_PAGE_SIZE, outmatched, powerGap } from '@samchess/meta';
import type { DefenseReplayData, DefenseResult, DefenseRow } from '@samchess/meta';
import { fetchDefenseReplay } from '../meta/defense.ts';
import type { DefenseBook } from '../meta/defense.ts';
import { t } from '../i18n/index.ts';
import type { GameIconName } from '../ui/gameIcon.ts';
import { GameIcon } from './GameIcon.tsx';
import { PageArrow } from './PageArrow.tsx';
import { Say } from './Steward.tsx';
import { useFitText } from './useFitText.ts';
import { useSteadyPage } from './useSteadyPage.ts';

/** `MM.DD HH:mm` — 언어와 무관한 꼴(좁은 칸이 언어마다 무너지지 않게) */
export function formatDefenseAt(ms: number): string {
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 결말의 그림 — 막아 냄(적 이탈도 막은 것) · 뚫림 · 무승부. 글자는 그림의 이름으로만 남는다(2026-12-17 기획자) */
const RESULT_ICON = { held: 'rec-win', abandoned: 'rec-win', fell: 'out-wipe-badge', draw: 'rec-draw' } as const satisfies Record<DefenseResult, string>;
/**
 * 중과부적으로 뚫린 판의 그림 (2026-12-25, 격차 완화) — **그림이 아직 없어 「뚫림」 그대로다.** `assets/icons/ui/record/ic_rec_outmatched.png`이
 * 오면 `npm run ui`로 굽고 여기를 `rec-outmatched`로 바꾼다(프롬프트는 `Design/공성전_격차완화.html` §14)
 */
const OUTMATCHED_ICON: GameIconName = 'out-wipe-badge';

export function DefenseModal({ book, level, page, onPage, onReplay, onClose }: {
  /** 서버가 읽어 준 기록 — `null`이면 읽는 중, `'failed'`면 못 닿았다 */
  book: DefenseBook | 'failed' | null;
  level: number;
  /** 쪽은 부르는 쪽이 쥔다 — 다시 보기에서 돌아오면 보던 쪽이다 */
  page: number;
  onPage: (page: number) => void;
  /** 그 판의 기록을 받았다 — 리플레이로. 없으면 눈 단추를 안 세운다 */
  onReplay: (data: DefenseReplayData, row: DefenseRow) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const titleRef = useFitText<HTMLSpanElement>(t('defense.title'));
  const ok = book && book !== 'failed' ? book : null;
  const rows = ok?.rows ?? [];
  const pageCount = Math.max(1, Math.ceil(rows.length / DEFENSE_PAGE_SIZE));
  const listRef = useRef<HTMLDivElement>(null);
  const current = Math.min(page, pageCount - 1);
  const view = useSteadyPage(listRef, current, pageCount, [rows.map((r) => r.id).join()]);
  const shown = rows.slice(view * DEFENSE_PAGE_SIZE, (view + 1) * DEFENSE_PAGE_SIZE);

  const replay = async (row: DefenseRow): Promise<void> => {
    if (busy) return;
    setErr(null);
    setBusy(true);
    const r = await fetchDefenseReplay(row.id);
    setBusy(false);
    if (r && r !== 'stale') onReplay(r, row);
    else setErr(t(r === 'stale' ? 'defense.stale' : 'defense.err.replay'));
  };

  return (
    <>
      <div className="modal-back" onClick={onClose}>
        <div className="modal dfs-modal" data-modal="defense" data-total={ok?.summary.total ?? ''} data-held={ok?.summary.held ?? ''}
          onClick={(e) => e.stopPropagation()}>
          <div className="dfs-shield">
            <h2 className="modal-ttl"><span ref={titleRef}>{t('defense.title')}</span></h2>
            <PageArrow dir="prev" show={pageCount > 1} disabled={current === 0} onClick={() => onPage(current - 1)} />
            <div className="dfs-paper">
              <div ref={listRef} className="dfs-list" data-field="defenseList">
                {shown.length === 0 ? (
                  <p className="dfs-none" data-field="listState">{t(book === null ? 'defense.loading' : book === 'failed' ? 'defense.failed' : 'defense.empty')}</p>
                ) : shown.map((row) => {
                  const gap = powerGap(row);
                  const beaten = row.result === 'fell' && outmatched(row);
                  const result = t(beaten ? 'defense.result.outmatched' : `defense.result.${row.result}`);
                  return (
                  <div key={row.id} className="dfs-row" data-defense={row.id} data-result={row.result}
                    data-replayable={row.replayable ? '1' : '0'} data-seen={row.seen ? '1' : '0'} data-outmatched={outmatched(row) ? '1' : '0'}>
                    <div className="dfs-who">
                      <b className="dfs-city">{row.attackerCity}</b>
                      <span className="dfs-at">{formatDefenseAt(row.at)}</span>
                    </div>
                    <span className="dfs-pw" data-field="attackPower"><GameIcon name="mode-attack-badge" label={t('sortie.foe.power')} />{row.attackerPower.toLocaleString()}</span>
                    {gap !== null && <span className="dfs-gap" data-field="gap">{t('defense.gap', { n: gap.toLocaleString() })}</span>}
                    <span className="dfs-out" title={result}><GameIcon name={beaten ? OUTMATCHED_ICON : RESULT_ICON[row.result]} label={result} /></span>
                    {row.replayable && (
                      <button className="dfs-view" data-action="defenseReplay" disabled={busy} aria-label={t('defense.replay')} title={t('defense.replay')}
                        onClick={() => { void replay(row); }}>
                        <GameIcon name="mk-view" label={t('defense.replay')} />
                      </button>
                    )}
                  </div>
                  );
                })}
              </div>
            </div>
            <PageArrow dir="next" show={pageCount > 1} disabled={current >= pageCount - 1} onClick={() => onPage(current + 1)} />
          </div>
          <button className="btn primary" data-action="defenseClose" onClick={onClose}>{t('settings.close')}</button>
        </div>
      </div>
      {/* 가리개 밖에 — 말풍선을 누르면 팝업이 닫히지 않게 */}
      <Say text={err} level={level} name="defenseError" repeat />
    </>
  );
}
