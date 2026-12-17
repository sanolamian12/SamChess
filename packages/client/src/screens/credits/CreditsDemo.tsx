/**
 * 크레딧만 로그인 없이 — `?credits=290&lang=en` (2026-12-17). 값은 시작할 초(비우면 처음부터).
 * 브라우저가 첫 조작 전에는 소리를 막으므로, 화면을 한 번 누르면 곡이 그 자리부터 따라온다.
 */

import { useRef, useState } from 'react';
import { setLang, type Lang } from '../../i18n/index.ts';
import { useFrameFit } from '../useFrameFit.ts';
import { CreditsScreen } from './CreditsScreen.tsx';

export function CreditsDemo({ params }: { params: URLSearchParams }): React.JSX.Element {
  const frameRef = useRef<HTMLDivElement>(null);
  useFrameFit(frameRef);
  const lang = params.get('lang');
  if (lang) setLang(lang as Lang);
  const [open, setOpen] = useState(true);
  return (
    <div id="frame" className="meta" ref={frameRef}>
      {open
        ? <CreditsScreen startAt={Number(params.get('credits')) || 0} onClose={() => setOpen(false)} />
        : <button className="btn" data-action="creditsAgain" onClick={() => setOpen(true)}>↻</button>}
    </div>
  );
}
