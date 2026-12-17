/**
 * 크레딧 — 곡(`bgm/credits.mp3`, 5분 21초)이 흐르는 동안 명단이 올라가고 그림 40장이 자리를 바꿔 가며 떴다 사라진다
 * (2026-12-17 기획자). 환경설정의 [크레딧 보기]가 연다 — 있던 화면 위에 덮이고, [나가기]나 곡이 끝나면 그 화면으로 돌아간다.
 *
 * 시간표와 명단은 `creditsRoll.ts`, 열 언어의 글은 `creditsText.ts`, 그림은 `npm run credits`.
 *
 * **시계는 곡이다.** 화면이 따로 세면 곡이 늦게 실린 만큼 끝이 어긋난다. 다만 재생 위치는 프레임마다 고르게 오지 않아
 * 그대로 쓰면 글이 떨린다 — 프레임 시간으로 걷되 곡 쪽으로 조금씩 당긴다. 곡을 못 틀면(막힘 · 못 받음) 혼자 걷는다.
 */

import { useEffect, useRef, useState } from 'react';
import { OFFICERS } from '@samchess/data';
import { bgmPlayhead, currentBgm, playBgm, seekBgm } from '../../audio/bgm.ts';
import { currentLang, t, type Lang } from '../../i18n/index.ts';
import { pickOfficerName } from '../../i18n/story.ts';
import { useLang } from '../../i18n/useLang.ts';
import { END_AT, ROLL_END, SECTIONS, STILLS, STILL_S, THANKS_AT, rollOffset, stillAt } from './creditsRoll.ts';
import type { Credit, Section } from './creditsRoll.ts';
import { creditText } from './creditsText.ts';
import './credits.css';

/** 곡이 소리를 내기까지 기다리는 끝 — 넘으면 혼자 걷는다 */
const WAIT_MS = 3000;
/** 닫을 때 어두워지는 시간 — `credits.css`의 `.crd` 전환과 같은 값 */
const CLOSE_MS = 700;
/** 그림이 서는 자리 여덟을 차례로 — 마지막 둘은 명단이 다 나간 뒤라 한가운데 크게 */
const slotOf = (i: number): string => (i * STILL_S >= ROLL_END ? 'end' : String(i % 8));
const stillSrc = (i: number): string => `credits/${String(i + 1).padStart(2, '0')}.jpg`;

export function CreditsScreen({ onClose, startAt = 0 }: {
  onClose: () => void;
  /** 확인용(`?credits=300`) — 이 초부터 */
  startAt?: number;
}): React.JSX.Element {
  const lang = useLang();
  const rootRef = useRef<HTMLDivElement>(null);
  const rollRef = useRef<HTMLDivElement>(null);
  const stillsRef = useRef<HTMLDivElement>(null);
  const [still, setStill] = useState(() => stillAt(startAt).index);
  const [thanks, setThanks] = useState(startAt >= THANKS_AT);
  const [closing, setClosing] = useState(false);
  const before = useRef(currentBgm());
  const close = useRef(onClose);
  close.current = onClose;

  /** 크레딧 곡이 아직 우리 것일 때만 되돌린다 — 그새 다른 화면 · 알림이 곡을 바꿨으면 그쪽이 맞다 */
  const giveBack = (): void => { if (currentBgm() === 'credits') playBgm(before.current); };

  useEffect(() => {
    playBgm('credits', { fromStart: true });
    if (startAt > 0) seekBgm(startAt);
    const root = rootRef.current!;
    const roll = rollRef.current!;
    const stills = stillsRef.current!;

    let viewH = root.clientHeight;
    let rollH = roll.offsetHeight;
    const measure = new ResizeObserver(() => { viewH = root.clientHeight; rollH = roll.offsetHeight; });
    measure.observe(root);
    measure.observe(roll);

    // 글꼴이 늦게 오면 명단 길이가 바뀌어 글이 튄다 — 다 온 뒤에 걷는다
    let fonts = false;
    void document.fonts.ready.then(() => { fonts = true; });

    let at = startAt;
    let started = false;
    let last = performance.now();
    const opened = last;
    let frame = 0;

    const step = (now: number): void => {
      frame = requestAnimationFrame(step);
      const dt = Math.min(250, now - last) / 1000;
      last = now;
      // 도적떼 알림처럼 급한 일이 곡을 바꿨다 — 비켜 준다
      if (currentBgm() !== 'credits') { setClosing(true); return; }
      const head = bgmPlayhead();
      if (!started) {
        if (!fonts || (!head && now - opened < WAIT_MS)) return;
        started = true;
      }
      const gap = head ? head.at - at : 0;
      // 많이 앞서 있으면(다른 탭에 다녀왔다) 따라잡고, 그 밖에는 걸음을 조절한다 — 뒤로는 가지 않는다
      if (gap > 1.5) at = head!.at;
      else at += dt * (1 + Math.max(-1, Math.min(1, gap)));

      const s = stillAt(at);
      setStill(s.index);
      stills.style.setProperty('--o', s.opacity.toFixed(3));
      stills.style.setProperty('--z', (1 + s.progress * 0.05).toFixed(4));
      roll.style.transform = `translate3d(0, ${rollOffset(at, rollH, viewH).toFixed(2)}px, 0)`;
      root.dataset['at'] = at.toFixed(1);
      if (at >= THANKS_AT) setThanks(true);
      if (at >= END_AT) setClosing(true);
    };
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); measure.disconnect(); giveBack(); };
  }, []);

  useEffect(() => {
    if (!closing) return undefined;
    giveBack();
    const id = setTimeout(() => close.current(), CLOSE_MS);
    return () => clearTimeout(id);
  }, [closing]);

  const say = creditText('thanks', currentLang());
  return (
    <div className="crd" ref={rootRef} data-screen="credits" data-closing={closing ? '1' : undefined} role="dialog" aria-label={t('title.credits')}>
      <div className="crd-stills" ref={stillsRef} aria-hidden="true">
        {/* 다음 장을 미리 받아 둔다 — 떠오르는 동안 받으면 반쯤 떠서 툭 나타난다 */}
        {[still, still + 1].filter((i) => i < STILLS).map((i) => (
          <img key={i} src={stillSrc(i)} alt="" data-slot={slotOf(i)} data-still={i + 1} data-on={i === still ? '1' : undefined} />
        ))}
      </div>
      <div className="crd-window">
        <div className="crd-roll" ref={rollRef} data-face={lang}>
          <h1 className="crd-game">{t('game.title')}</h1>
          {SECTIONS.map((s) => <RollSection key={s.title} section={s} />)}
        </div>
      </div>
      {thanks && (
        <div className="crd-thanks" data-field="thanks" data-face={lang}>
          <p className="crd-thanks-main">{say}</p>
          {lang !== 'en' && <p className="crd-thanks-sub">{creditText('thanks', 'en')}</p>}
        </div>
      )}
      <button className="crd-exit" data-face={lang} data-action="creditsExit" disabled={closing} onClick={() => setClosing(true)}>{creditText('exit', currentLang())}</button>
    </div>
  );
}

const nameOf = (c: Credit): string => (typeof c === 'string' ? c : 'text' in c ? creditText(c.text, currentLang()) : c.name);

/** 언어 이름은 화면 언어와 상관없이 그 언어의 글꼴로 */
const FACES: Record<string, Lang> = {
  Español: 'es_419', Português: 'pt_BR', 'Português (Brasil)': 'pt_BR', 'Português (Portugal)': 'pt_PT', Монгол: 'mn',
  日本語: 'ja', 中文: 'zh_Hans', 简体中文: 'zh_Hans', 繁體中文: 'zh_Hant',
};

function Name({ credit }: { credit: Credit }): React.JSX.Element {
  return (
    <p className="crd-name" data-face={typeof credit === 'string' ? FACES[credit] : undefined}>
      {nameOf(credit)}
      {typeof credit === 'object' && 'session' in credit && <small>{creditText(credit.session, currentLang())}</small>}
    </p>
  );
}

function RollSection({ section: s }: { section: Section }): React.JSX.Element {
  const say = (key: Parameters<typeof creditText>[0]): string => creditText(key, currentLang());
  return (
    <section className="crd-sec" data-sec={s.title}>
      <h2>{say(s.title)}</h2>
      {s.kind === 'roles' && s.entries.map((e, i) => (
        <div className="crd-entry" key={i}>
          {e.role && <p className="crd-role">{say(e.role)}</p>}
          {e.by.map((c, n) => <Name key={n} credit={c} />)}
        </div>
      ))}
      {s.kind === 'names' && s.names.map((c, i) => <Name key={i} credit={c} />)}
      {s.kind === 'pairs' && (
        <div className="crd-pairs">
          {s.pairs.map(([a, b], i) => (
            <div key={i}><span>{nameOf(a)}</span><b>{nameOf(b)}</b></div>
          ))}
        </div>
      )}
      {s.kind === 'cast' && (
        <>
          <p className="crd-role">{say(s.sub)}</p>
          <div className="crd-cast">{OFFICERS.map((o) => <span key={o.id}>{pickOfficerName(o)}</span>)}</div>
        </>
      )}
    </section>
  );
}
