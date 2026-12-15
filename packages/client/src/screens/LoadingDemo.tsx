/**
 * 로딩 장면만 로그인 없이 — `?loading=market` (2026-12-08)
 *
 * 서버 왕복 가리개(`BusyVeil`)의 장면은 서버가 느릴 때만 길게 보여 눈으로 보기 어렵다. 메인 배경 위에 그 장면을 띄우고,
 * 화면을 누르면 「서버가 답했다」(`busy` 끝)로 끝 연출까지 본다 — 다시 누르면 처음부터.
 *
 *   ?loading=hawk | rejoin | tutorial | sortie | market | upgrade | collection | levelup | academy | forge | hospital | ranking
 *   ?loading=market&lang=en          언어
 *   ?loading=hawk&done=1500          1.5초 뒤 저절로 끝 (매의 「빨리 끝난 서버」 확인)
 *   ?loading=all                     열한 장면을 한 화면에 (눈금 맞추기용, 끝 연출 없음)
 */

import { useEffect, useRef, useState } from 'react';
import { BusyVeil } from './BusyVeil.tsx';
import { LoadScene, type LoadSceneKind } from './LoadScene.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { currentBand, mainBackdrop } from './backdrop.ts';
import { useFrameFit } from './useFrameFit.ts';
import { setLang, type Lang } from '../i18n/index.ts';

const KINDS: readonly LoadSceneKind[] = [
  'hawk', 'rejoin', 'tutorial', 'sortie', 'market', 'upgrade', 'collection', 'levelup', 'academy', 'forge', 'hospital', 'ranking',
];

export function LoadingDemo({ params }: { params: URLSearchParams }): React.JSX.Element {
  const frameRef = useRef<HTMLDivElement>(null);
  useFrameFit(frameRef);
  const lang = params.get('lang');
  if (lang) setLang(lang as Lang);
  const kind = params.get('loading') ?? 'market';
  const doneAfter = Number(params.get('done') ?? 0);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    if (!busy || !doneAfter) return undefined;
    const id = setTimeout(() => setBusy(false), doneAfter);
    return () => clearTimeout(id);
  }, [busy, doneAfter]);

  if (kind === 'all') {
    return (
      <div id="frame" className="meta" ref={frameRef}>
        <div className="ld-demo-all">
          {KINDS.map((k) => <div key={k} className="ld-demo-cell" data-kind={k}><LoadScene kind={k} /></div>)}
        </div>
      </div>
    );
  }
  const scene = (KINDS as readonly string[]).includes(kind) ? kind as LoadSceneKind : 'market';
  return (
    <div id="frame" className="meta" ref={frameRef}>
      <ScreenChrome backdrop={mainBackdrop(currentBand())} className="scr-main">
        <button className="ld-demo-toggle" data-action="toggleBusy" onClick={() => setBusy((b) => !b)}>{busy ? 'done' : 'again'}</button>
        <BusyVeil busy={busy} scene={scene} />
      </ScreenChrome>
    </div>
  );
}
