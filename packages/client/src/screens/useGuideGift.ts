/**
 * **안내의 선물을 보내 달라고 한다** (2026-12-17 기획자) — 무엇이 언제 나가는지는 `meta/guideGift.ts`, 보내는 것은 서버(우편)다.
 * 메인(와서 바로)과 도적단 퇴치(첫 싸움의 [확인] — 나오면 이미 와 있게)가 부른다. 돌려주는 값은 「못 보냈다」.
 * 한 화면에서 같은 선물은 한 번만 청한다 — 못 닿았으면 다음에 메인에 왔을 때 다시.
 */
import { useEffect, useRef, useState } from 'react';
import type { GuideGiftKind, PlayerProfile } from '@samchess/meta';
import { sendGuideGiftOnServer } from '../meta/city.ts';

export function useGuideGift(profile: PlayerProfile, onChange: (next: PlayerProfile) => void, due: GuideGiftKind | null): boolean {
  const [failed, setFailed] = useState(false);
  const tried = useRef<GuideGiftKind | null>(null);
  const latest = useRef(profile);
  latest.current = profile;
  useEffect(() => {
    if (!due || tried.current === due) return;
    tried.current = due;
    sendGuideGiftOnServer()
      // 다녀오는 사이에 들은 안내는 지금 것을 지킨다 — 응답의 계정은 보낸 순간의 것이라 같은 축하가 두 번 섰다
      .then((next) => { if (next) onChange({ ...next, ...(latest.current.guide ? { guide: latest.current.guide } : {}) }); else setFailed(true); })
      .catch((e: unknown) => { console.warn('[guide] 안내의 선물을 못 보냈다', e); setFailed(true); });
  }, [due]);
  return failed;
}
