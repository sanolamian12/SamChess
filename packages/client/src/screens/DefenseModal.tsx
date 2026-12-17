/**
 * 방어 기록 팝업 — 머리 줄의 성문 단추(우편함 왼쪽)를 누르면 어느 화면에서든 뜬다 (2026-12-17 기획자)
 *
 * ```
 *  ┌ 죽간 위의 종이(우편함과 같은 판) ─┐
 *  │          방어 기록             │
 *  │ 🪖 수성전에서 막은 판  9/12 (75%) │
 *  │ ──────────────────────────── │
 *  │ [막아 냄] ● 낙양               │
 *  │ 12.17 14:02  ⚔ 843  🪖 901  👁 │  ← 공격한 쪽 · 우리 수성군의 전투력, 눈 = 다시 보기
 *  │ …  (한 쪽에 다섯)              │
 *  │           [닫기]              │
 *  └──────── ⌃ ⌄ 꺾쇠 ────────────┘
 * ```
 *
 * 옛 대자보의 [방어 기록 보기] 화면(2026-10-28, 2026-11-20에 걷음)을 팝업으로 되살렸다 — 줄은 서버가 읽어 준 것 그대로다(`GET /defense`,
 * 최근 `DEFENSE_LIST_LIMIT`판). **여는 것이 곧 「다 봤다」**(`HeadTools`가 적는다)이고, 이번에 연 동안은 새 줄의 붉은 점이 남는다.
 * 눈 단추는 그 판을 다시 본다(`DefenseReplayScreen`). 규칙이 바뀐 판은 눈이 바래고, 누르면 내관이 까닭을 말한다(결말만 남는다 — 기획자 확정).
 */

import { useRef, useState } from 'react';
import { DEFENSE_PAGE_SIZE, defenseHeld, defenseRate } from '@samchess/meta';
import type { DefenseReplayData, DefenseRow } from '@samchess/meta';
import { fetchDefenseReplay } from '../meta/defense.ts';
import type { DefenseBook } from '../meta/defense.ts';
import { t } from '../i18n/index.ts';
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
  const titleRef = useFitText<HTMLHeadingElement>(t('defense.title'));
  const ok = book && book !== 'failed' ? book : null;
  const rows = ok?.rows ?? [];
  const pageCount = Math.max(1, Math.ceil(rows.length / DEFENSE_PAGE_SIZE));
  const listRef = useRef<HTMLDivElement>(null);
  const current = Math.min(page, pageCount - 1);
  const view = useSteadyPage(listRef, current, pageCount, [rows.map((r) => r.id).join()]);
  const shown = rows.slice(view * DEFENSE_PAGE_SIZE, (view + 1) * DEFENSE_PAGE_SIZE);
  const rate = ok ? defenseRate(ok.summary) : null;

  const replay = async (row: DefenseRow): Promise<void> => {
    if (busy) return;
    setErr(null);
    if (!row.replayable) { setErr(t('defense.stale')); return; }
    setBusy(true);
    const r = await fetchDefenseReplay(row.id);
    setBusy(false);
    if (r && r !== 'stale') onReplay(r, row);
    else setErr(t(r === 'stale' ? 'defense.stale' : 'defense.err.replay'));
  };

  return (
    <>
      <div className="modal-back" onClick={onClose}>
        <div className="modal mail-modal dfs-modal" data-modal="defense" data-total={ok?.summary.total ?? ''} data-held={ok?.summary.held ?? ''}
          onClick={(e) => e.stopPropagation()}>
          <PageArrow dir="prev" show={pageCount > 1} disabled={current === 0} onClick={() => onPage(current - 1)} />
          <h2 className="modal-ttl fit" ref={titleRef}>{t('defense.title')}</h2>
          <p className="dfs-sum" data-field="defenseSum">
            <GameIcon name="tut-next" label={t('barracks.squad.defense')} />
            <span className="dfs-sum-k">{t('barracks.held')}</span>
            <b>{ok ? `${ok.summary.held}/${ok.summary.total}` : '—'}</b>
            <span>({rate === null ? '—' : `${Math.round(rate * 100)}%`})</span>
          </p>
          <div ref={listRef} className="dfs-list" data-field="defenseList">
            {shown.length === 0 ? (
              <p className="mail-body-none" data-field="listState">{t(book === null ? 'defense.loading' : book === 'failed' ? 'defense.failed' : 'defense.empty')}</p>
            ) : shown.map((row) => (
              <div key={row.id} className="dfs-row" data-defense={row.id} data-result={row.result}
                data-replayable={row.replayable ? '1' : '0'} data-seen={row.seen ? '1' : '0'}>
                <p className="dfs-head">
                  <span className="dfs-tag" data-held={row.result === 'draw' ? 'draw' : defenseHeld(row.result) ? '1' : '0'}>{t(`defense.result.${row.result}`)}</span>
                  <b className="dfs-city">{row.attackerCity}</b>
                </p>
                <p className="dfs-sub">
                  <span className="dfs-at">{formatDefenseAt(row.at)}</span>
                  <span className="dfs-pw" data-field="attackPower"><GameIcon name="mode-attack-badge" label={t('sortie.foe.power')} />{row.attackerPower.toLocaleString()}</span>
                  <span className="dfs-pw" data-field="defendPower"><GameIcon name="tut-next" label={t('barracks.squad.defense')} />{row.defenderPower.toLocaleString()}</span>
                </p>
                <button className="dfs-view" data-action="defenseReplay" disabled={busy} aria-label={t('defense.replay')} title={t('defense.replay')}
                  onClick={() => { void replay(row); }}>
                  <GameIcon name="mk-view" label={t('defense.replay')} />
                </button>
              </div>
            ))}
          </div>
          <button className="btn primary wide" data-action="defenseClose" onClick={onClose}>{t('settings.close')}</button>
          <PageArrow dir="next" show={pageCount > 1} disabled={current >= pageCount - 1} onClick={() => onPage(current + 1)} />
        </div>
      </div>
      {/* 가리개 밖에 — 말풍선을 누르면 팝업이 닫히지 않게 */}
      <Say text={err} level={level} name="defenseError" repeat />
    </>
  );
}
