/**
 * 튜토리얼 목록 — 병영의 [튜토리얼] (G3, 2026-10-22 기획자 · 2026-11-11 갈래 둘 · 2026-12-01 한 목록으로 다시 합침, 부대 통합 5단계).
 *
 * | 자리 | 무엇 |
 * |---|---|
 * | 제목 판 | 「튜토리얼」 |
 * | 머리 판(`.tut-prog`) | 「튜토리얼 진행」 + 기본 n/5 · S급 n — 병영 중단 판과 같은 셈 |
 * | 목록 판(`.tut-list`) | 쪽 0은 전투 기초 다섯, 쪽 1부터 S급 — 줄마다 대자보 종이 한 장, 판 위아래 꺾쇠로 넘긴다 |
 * | 아래 명령 판(`.tut-cmds`) | [뒤로 가기] |
 *
 * **무엇이 보이고 켜지는지는 규칙이 정한다**(`tutorialList` — 기본 1 → 2 → 3 차례로 열리고, 일기토 → 설전은 기본 셋 뒤에 차례로 켜지고,
 * S급은 보유해야 보이고 기본 셋 뒤에 켜지며 **그 전투의 역사 순서**로 선다). 화면은 그리기만 한다. 클리어 여부는 줄 오른쪽의 표로 가른다 —
 * 끝낸 판은 승리 메달 「완료」, 그 갈래에서 다음에 할 판은 투구 메달 「다음」, 잠긴 판은 자물쇠 「잠김」.
 *
 * 일기토 · 설전은 전투 기초의 넷째 · 다섯째 자리다. 2026-11-14부터 출정에 필수다(`SORTIE_TUTORIALS`).
 * S급 판 가운데 아직 판이 없는 것만 「준비 중」(`data-status="soon"`)이다.
 *
 * 줄은 여전히 `data-action="tutorial"` · `data-tutorial` · `data-status`를 단다(스모크 · 내관 안내가 이것으로 찾는다).
 */

import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isBasicsTab, sortieTutorialsDone, tutorialList, tutorialReady } from '@samchess/meta';
import type { PlayerProfile, TutorialId } from '@samchess/meta';
import { currentSession } from '../meta/auth.ts';
import { pickOfficerNameById } from '../i18n/story.ts';
import { LANGS, inLang, t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { placeBackdrop } from './backdrop.ts';
import { ScreenChrome } from './ScreenChrome.tsx';
import { GameIcon } from './GameIcon.tsx';
import { tutorialIntro } from './tutorialIntro.ts';
import { PageArrow } from './PageArrow.tsx';
import { useSteadyPage } from './useSteadyPage.ts';

/** S급 한 쪽의 판 수 — 전투 기초 쪽과 같은 다섯(2026-12-01 기획자: 두 갈래를 한 목록으로 합쳤다) */
const PAGE_ROWS = 5;
import { portraitUrl } from '../ui/art.ts';
import type { GameIconName } from '../ui/gameIcon.ts';

/** 줄 왼쪽의 표 — 끝냄 · 다음 목표 · 잠김 · 준비 중. 빈 값은 표 없음(열려 있지만 다음 목표는 아니다) */
type Mark = 'done' | 'next' | 'locked' | 'soon' | '';

/**
 * 전투 기초 다섯 판의 얼굴 (2026-11-11 기획자) — 기물 여섯은 3v3 · 5v5의 기물 그림, 책략과 아이템은 전투 명령 판의 [책략],
 * 고유기술은 새로 그린 그림, 일기토 · 설전은 대결 신청 단추의 그림. S급 판은 그 장수의 초상이 얼굴이다.
 */
export const BASIC_ICON: Record<string, GameIconName> = {
  'basic-1': 'mode-5v5', 'basic-2': 'tut-tactic', 'basic-3': 'tut-unique', 'basic-duel': 'cmd-duel', 'basic-debate': 'cmd-debate',
};

interface Row {
  key: string; id?: TutorialId; status: string; name: string; sub: string; mark: Mark; enabled: boolean;
  /** 소개 패널의 제목 — 줄의 이름(`name`)과 다를 때만(S급: 줄은 `tut.s.row`, 패널은 늘 「{장수}의 전장」) */
  title?: string;
  /** 줄 왼쪽의 얼굴 — 기본 판은 아이콘, S급은 장수 초상 */
  icon?: GameIconName; officer?: string;
  /** 이름 오른쪽에 작게 — S급 판의 해 · 곳(「213년 · 유수구」, 2026-11-13 기획자) */
  era?: string;
}

/** 목록의 줄 — 전투 기초 · S급 두 갈래. 글은 **지금 언어**로 만든다(열 언어로 잴 때는 `inLang`으로 감싸 부른다) */
function listRows(profile: PlayerProfile): { basics: Row[]; sRows: Row[] } {
  const all = tutorialList(profile);
  const basics: Row[] = all.filter((r) => isBasicsTab(r.id)).map(({ id, status }) => ({
    key: id, id, status, name: t(`tut.${id}` as StringKey), icon: BASIC_ICON[id]!,
    // 잠긴 일기토는 「기본 튜토리얼을 끝내면 열립니다」(기본 셋이 연다), 나머지는 「앞 튜토리얼을 먼저」(설전은 일기토가 연다)
    sub: status === 'locked' ? t(id === 'basic-duel' ? 'tut.status.sLocked' : 'tut.status.locked') : t(`tut.${id}.sub` as StringKey),
    mark: status === 'done' ? 'done' : status === 'locked' ? 'locked' : '', enabled: status !== 'locked',
  }));
  const sRows: Row[] = all.filter((r) => r.id.startsWith('s-')).map(({ id, status }) => {
    const officer = id.slice(2);
    const ready = tutorialReady(id);
    const nm = pickOfficerNameById(officer, officer);
    return {
      // 줄의 제목은 `tut.s.row` — 「{장수}의 전장」이 두 줄로 접히는 언어(영 · 서 · 이 · 포 · 몽)는 이름만 적는다(2026-11-13 기획자).
      // 소개 패널은 자리가 넉넉해 늘 「{장수}의 전장」(`tut.s`)
      key: id, id, status: ready ? status : 'soon', name: t('tut.s.row', { name: nm }), officer,
      title: t('tut.s', { name: nm }),
      // 아랫줄은 그 전장의 한 줄 이야기(2026-11-13 기획자 — 옛 「이 장수의 고유기술을 써 보는 전장」을 갈음)
      era: t(`tut.s.${officer}.era` as StringKey),
      sub: status === 'locked' ? t('tut.status.sLocked') : !ready ? t('tut.s.sub') : t(`tut.s.${officer}.line` as StringKey),
      mark: !ready ? 'soon' : status === 'done' ? 'done' : status === 'locked' ? 'locked' : '',
      enabled: ready && status !== 'locked',
    };
  });
  // 다음 목표 — 그 갈래에서 아직 안 끝낸, 열린 판 가운데 맨 앞 하나
  for (const rows of [basics, sRows]) {
    const next = rows.find((r) => r.enabled && r.status === 'open');
    if (next) next.mark = 'next';
  }
  return { basics, sRows };
}

/** 줄 한 칸의 속 — 보이는 줄과 높이를 재는 숨은 줄(`.tut-measure`)이 같은 것을 그린다 */
function RowBody({ r }: { r: Row }): React.JSX.Element {
  return (
    <>
      <span className="tut-face">
        {r.icon && <GameIcon name={r.icon} label={r.name} />}
        {r.officer && <img className="tut-portrait" src={portraitUrl(r.officer)} alt="" draggable={false} />}
      </span>
      <span className="tut-txt">
        <span className="tut-head">
          <span className="tut-name">{r.name}</span>
          {r.era && <span className="tut-era">{r.era}</span>}
        </span>
        <span className="tut-sub">{r.sub}</span>
      </span>
      {/* 오른쪽 표 — 끝냄은 승리 메달 위에 파란 붓글씨 「완료」, 다음 목표는 위아래로 둥실 뜨는 투구 메달 위에 노란 「다음」,
          잠김 · 준비 중은 자물쇠 위에 회색 「잠김」 (2026-11-11 기획자) */}
      {(r.mark === 'locked' || r.mark === 'soon') && (
        <span className="tut-stamp" data-mark="locked">
          <GameIcon name="mk-lock" label={t('tut.mark.locked')} />
          <span className="tut-stamp-t">{t('tut.mark.locked')}</span>
        </span>
      )}
      {r.mark === 'done' && (
        <span className="tut-stamp" data-mark="done">
          <GameIcon name="rec-win" label={t('tut.mark.done')} />
          <span className="tut-stamp-t">{t('tut.mark.done')}</span>
        </span>
      )}
      {r.mark === 'next' && (
        <span className="tut-stamp" data-mark="next">
          <GameIcon name="tut-next" label={t('tut.mark.next')} className="tut-float" />
          <span className="tut-stamp-t">{t('tut.mark.next')}</span>
        </span>
      )}
    </>
  );
}

/**
 * 튜토리얼 진행 — 기본(마친 수 / 모든 수) · S급(마친 수)과 다음 판. 다음 판은 끝내지 않은 열린 판 가운데 맨 앞이다 —
 * 전투 기초 다섯이 먼저, 그다음 S급은 **그 전투의 역사 순서**(`tutorialList`가 그 순서로 준다, 2026-12-01 기획자 확인).
 * 병영 중단 판과 튜토리얼 목록의 머리 판이 같은 셈을 본다
 */
export function tutorialProgress(profile: PlayerProfile): { basicDone: number; basicAll: number; sDone: number; next: TutorialId | null } {
  const rows = tutorialList(profile).filter((r) => !r.id.startsWith('s-') || tutorialReady(r.id));
  const basic = rows.filter((r) => !r.id.startsWith('s-'));
  return {
    basicDone: basic.filter((r) => r.status === 'done').length,
    basicAll: basic.length,
    sDone: rows.filter((r) => r.id.startsWith('s-') && r.status === 'done').length,
    next: rows.find((r) => r.status === 'open')?.id ?? null,
  };
}

/** 진행 수 — 두루마리 「기본 n / 모두」 · 관우 메달 「S급 n」 (병영 중단 판 · 튜토리얼 목록 머리 판) */
export function TutorialCounts({ profile }: { profile: PlayerProfile }): React.JSX.Element {
  const { basicDone, basicAll, sDone } = tutorialProgress(profile);
  return (
    <span className="bar-tut-cnt">
      <span className="bar-tut-n" data-k="basic"><GameIcon name="cel-scroll" label={t('tut.tab.basic')} /><b>{basicDone} / {basicAll}</b></span>
      <span className="bar-tut-n" data-k="s"><GameIcon name="rec-collection" label={t('tut.tab.s')} /><b>{sDone}</b></span>
    </span>
  );
}

/**
 * 튜토리얼 목록 (2026-12-01 기획자, 부대 통합 5단계 — 전투 기초 · S급 두 갈래를 한 목록으로 합쳤다)
 *
 * ```
 * ┌ 머리 판 ─────────────────────────┐
 * │ 튜토리얼 진행        📜 2 / 5  🏅 1 │   ← 병영 중단 판의 진행과 같은 셈(`TutorialCounts`)
 * └────────────── ˄ ─────────────────┘
 * ┌ 목록 판 ──────────────────────────┐
 * │ [종이] ♜ 기물 여섯 · 설명      완료 │   ← 줄마다 대자보 종이 한 장(병영의 「다음 튜토리얼」과 같은 그림)
 * │ [종이] …                          │
 * └────────────── ˅ ─────────────────┘
 * [뒤로 가기]                               ← 바닥 명령 판(`cmd-panel`)
 * ```
 *
 * 쪽 0은 전투 기초 다섯, 쪽 1부터 S급(역사 순서, 한 쪽 `PAGE_ROWS`줄). 판 위아래 꺾쇠(`PageArrow`)로 넘기고,
 * **전투 기초 다섯을 끝내야 꺾쇠가 켜진다**(`sortieTutorialsDone` — [출진 준비]와 같은 문). 처음 열면 「다음」 표가 있는 쪽부터.
 */
export function TutorialListScreen({ profile, onBack, onPlay }: {
  profile: PlayerProfile;
  onBack: () => void;
  onPlay: (id: TutorialId) => void;
}): React.JSX.Element {
  useLang();
  /** 판을 누르면 곧장 들어가지 않고 **소개 패널**을 띄운다(2026-10-26 기획자) — 한 줄 이야기 · 클리어 목표 · 클리어 여부 ·
      [입장하기] [돌아가기] */
  const [intro, setIntro] = useState<{ id: TutorialId; title: string; done: boolean } | null>(null);

  const { basics, sRows } = listRows(profile);
  const open = sortieTutorialsDone(profile);
  const sPages = Math.ceil(sRows.length / PAGE_ROWS);
  const pageCount = 1 + sPages;
  const [page, setPage] = useState(() => {
    const i = sRows.findIndex((r) => r.mark === 'next');
    return open && i >= 0 ? 1 + Math.floor(i / PAGE_ROWS) : 0;
  });
  /* 판 높이는 쪽을 넘겨도 그대로 — 가장 긴 쪽에 맞춘다(`useSteadyPage`, 2026-11-13 기획자). 재는 동안에는 훅이 고른 쪽(`shown`)을 그린다 */
  const listRef = useRef<HTMLElement>(null);
  /** 잰 줄 높이 — 판 높이 재기(`useSteadyPage`)가 줄 높이가 자리 잡은 뒤에 다시 재도록 넘긴다(먼저 재면 옛 높이가 박힌다) */
  const [rowH, setRowH] = useState(0);
  const shown = useSteadyPage(listRef, Math.min(page, pageCount - 1), pageCount, [sRows.length, rowH]);
  const rows = shown === 0 ? basics : sRows.slice((shown - 1) * PAGE_ROWS, shown * PAGE_ROWS);

  /**
   * **모든 칸의 높이를 하나로 — 열 언어 가운데 가장 높은 줄에 맞춘다** (2026-11-13 기획자 — 「언어가 바뀔 때마다 패널 높이가 왔다갔다
   * 하지 않게, 모든 칸이 같은 높이라 정돈되어 보이게」). 모든 줄을 **열 언어로 하나씩** 판 폭 그대로 숨은 칸
   * (`.tut-measure`, 높이 0)에 깔아 두고, 그 가운데 가장 높은 줄의 높이를 `--tut-row-h`로 판에 건다 — 보이는 줄은 전부 그 높이로 선다.
   * 언어마다 글꼴이 다르므로(몽골어는 PT Serif) 숨은 칸도 언어마다 제 글꼴을 쓴다.
   * 그리기 전에(`useLayoutEffect`) 재서 깜빡이지 않는다. 다시 재는 때 — 들어올 때 · 판 폭이 바뀔 때 · 글꼴을 다 받았을 때.
   * 숨은 줄에는 `data-action`을 안 단다 — 스모크가 `[data-action="tutorial"]`로 줄을 집는다.
   */
  const measureRef = useRef<HTMLDivElement>(null);
  const measureSets = useMemo(
    () => LANGS.map(({ id }) => ({ lang: id, rows: inLang(id, () => { const r = listRows(profile); return [...r.basics, ...r.sRows]; }) })),
    [profile],
  );
  const [listWidth, setListWidth] = useState(0);
  const [fontsTick, setFontsTick] = useState(0);
  useLayoutEffect(() => {
    const list = listRef.current;
    const box = measureRef.current;
    if (!list || !box) return;
    let max = 0;
    for (const el of box.querySelectorAll<HTMLElement>('.tut-row')) max = Math.max(max, el.getBoundingClientRect().height);
    if (max > 0) { list.style.setProperty('--tut-row-h', `${Math.ceil(max)}px`); setRowH(Math.ceil(max)); }
  }, [measureSets, listWidth, fontsTick]);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const w = Math.round(list.getBoundingClientRect().width);
      setListWidth((prev) => (prev === w ? prev : w));
    });
    ro.observe(list);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts) return;
    let live = true;
    const bump = (): void => { if (live) setFontsTick((n) => n + 1); };
    void fonts.ready.then(bump);
    fonts.addEventListener('loadingdone', bump);
    return () => { live = false; fonts.removeEventListener('loadingdone', bump); };
  }, []);

  const { basicDone, basicAll, sDone } = tutorialProgress(profile);
  return (
    <ScreenChrome
      backdrop={placeBackdrop('barracks', profile.cityLevel)}
      className="scr-place scr-place-barracks scr-tutorials"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('tut.title')} data={{ 'data-screen': 'tutorials' }} />

      {/* 머리 판 — 병영 중단 판의 「튜토리얼 진행」 줄을 그대로 한 줄로 (2026-12-01 기획자) */}
      <section className="place-panel mkt-status tut-prog" data-field="tutorial"
        data-basic-done={basicDone} data-basic-all={basicAll} data-s-done={sDone}>
        <span className="bar-ttl">{t('barracks.tutorial.progress')}</span>
        <TutorialCounts profile={profile} />
      </section>

      <section ref={listRef} className="place-panel tut-list" data-page={shown} data-tab={shown === 0 ? 'basic' : 's'}>
        <PageArrow dir="prev" show={pageCount > 1} disabled={!open || shown <= 0} onClick={() => setPage(shown - 1)} />
        {/* 높이를 재는 숨은 칸 — 열 언어 × 모든 줄(위 `--tut-row-h` 참조) */}
        <div ref={measureRef} className="tut-measure" aria-hidden>
          {measureSets.map((set) => (
            <div key={set.lang} data-lang={set.lang}>
              {set.rows.map((r) => <div key={r.key} className="tut-row"><RowBody r={r} /></div>)}
            </div>
          ))}
        </div>
        {rows.map((r) => (
          <button
            key={r.key}
            className="tut-row"
            data-action={r.id ? 'tutorial' : undefined}
            data-tutorial={r.id}
            data-status={r.status}
            data-mark={r.mark || undefined}
            disabled={!r.enabled}
            onClick={() => r.id && setIntro({ id: r.id, title: r.title ?? r.name, done: r.status === 'done' })}
          >
            <RowBody r={r} />
          </button>
        ))}
        <PageArrow dir="next" show={pageCount > 1} disabled={!open || shown >= pageCount - 1} onClick={() => setPage(shown + 1)} />
      </section>

      <div className="place-body">
        {/* 바닥 명령 판 — [뒤로 가기] 하나, 병영 명령 판과 같은 글자(`cmd-panel`) */}
        <section className="place-panel cmd-panel tut-cmds">
          <button className="btn wide" data-action="back" onClick={onBack}>
            <span className="lbl">{t('tut.back')}</span>
          </button>
        </section>
      </div>

      {intro && (
        <IntroPanel
          {...intro}
          onEnter={() => { const id = intro.id; setIntro(null); onPlay(id); }}
          onClose={() => setIntro(null)}
        />
      )}
    </ScreenChrome>
  );
}

/** 소개 패널(병영 중단 판의 「다음 튜토리얼」 종이도 띄운다, 2026-12-01) — 판 이름 · 한 줄 이야기 · 승리 조건 · 패배 조건(메달 + 짧은 글) · 클리어 표 + [입장하기]/[다시하기] · [돌아가기].
    가리개를 누르면 [돌아가기]와 같다 */
export function IntroPanel({ id, title, done, onEnter, onClose }: {
  id: TutorialId; title: string; done: boolean; onEnter: () => void; onClose: () => void;
}): React.JSX.Element {
  const info = tutorialIntro(id);
  return (
    <div className="modal-back" data-modal="tutorialIntro" data-tutorial={id} onClick={onClose}>
      <div className="modal mod-plank tut-intro" onClick={(e) => e.stopPropagation()}>
        <p className="modal-ttl">{title}</p>
        <p className="tut-intro-story" data-field="story">{info.story}</p>
        <div className="tut-intro-sec" data-field="goals">
          <span className="cap">{t('tut.intro.goals')}</span>
          <ul>{info.win.map((g, i) => <li key={i}><GameIcon name={g.icon} label={g.text} text /></li>)}</ul>
        </div>
        {info.lose.length > 0 && (
          <div className="tut-intro-sec lose" data-field="lose">
            <span className="cap">{t('tut.intro.lose')}</span>
            <ul>{info.lose.map((g, i) => <li key={i}><GameIcon name={g.icon} label={g.text} text /></li>)}</ul>
          </div>
        )}
        <div className="srt-modal-acts">
          {/* [입장하기] / [다시하기] — 단추 안 글자 왼쪽에 클리어 표(글자만 한 크기): 안 깼으면 붉은 체크 인장, 깼으면 파랗다(기획자 2026-10-26).
              「한 번이라도 해 봤나」는 기록이 없다(서버는 깬 판만 적는다) — 깬 판이면 [다시하기] */}
          <button className="btn primary wide tut-intro-go" data-action="introEnter" data-field="cleared" data-done={done ? '1' : '0'} onClick={onEnter}>
            {/* [입장하기]는 글자만(2026-12-01 기획자) — 깬 판의 [다시하기]만 파란 체크를 단다 */}
            {done ? <GameIcon name="mk-done-blue" label={t('tut.intro.retry')} text /> : t('tut.intro.enter')}
          </button>
          <button className="btn wide" data-action="introBack" onClick={onClose}>{t('tut.intro.back')}</button>
        </div>
      </div>
    </div>
  );
}
