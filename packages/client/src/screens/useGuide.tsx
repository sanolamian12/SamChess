/**
 * 안내 내관을 화면에 세우는 자리 — 띄울 안내를 받아 **물러날 때까지 붙들고**, 마지막 마디에서 「들었다」고 적는다 (2026-10-22).
 *
 * 메인(`MainScreen` — 성 안 · 산 너머 · [사용 안내] 다시 듣기)과 앱의 나머지 화면(`App`의 `ScreenGuide`)이 같은 규칙을 쓴다.
 * - **붙든다** — 마지막 마디에서 「들었다」고 적으면 계정이 바뀌어 `pendingGuide()`가 다음 것을 가리키는데, 그대로 따라가면
 *   읽던 말풍선이 그 자리에서 갈린다. 물러나면 비우고, 밀린 것이 있으면 다음 것이 들어온다.
 * - **`resetKey`가 바뀌면 비운다** — 화면(또는 성 안 ↔ 산 너머)을 옮기면 앞 화면의 말을 들고 가지 않는다.
 * - 다시 듣기(`replay`)는 「들었다」를 다시 적지 않는다.
 * - **말이 끝난 뒤의 초록 표지는 `useCue`** — 다음에 누를 곳(`guideCue`)이 그 일을 할 때까지 빛난다 (2026-12-16 기획자).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { markGuideSeen, tourActive } from '@samchess/meta';
import type { GuideCue, GuideId, PlayerProfile } from '@samchess/meta';
import { Steward } from './Steward.tsx';
import { SPOT_SELECTOR, cueSelect, guideLines, guidesEnabled, guideTierOf } from './guideScript.ts';
import type { GuideLineOpts } from './guideScript.ts';

/** 같은 방문에 앞의 것을 들었으면 안 잇는다 — 「[출진 준비]를 누르십시오」를 듣자마자 같은 말을 또 하지 않게 (2026-12-16) */
const LED: readonly GuideId[] = ['emperor', 'main.items', 'main.register', 'main.complete', 'main.full', 'main.defense', 'main.level', 'main.craft', 'main.research', 'main.market'];
const MERC: readonly GuideId[] = ['merc.emperor', 'merc.register', 'merc.complete'];
const BLOCKED: readonly GuideId[] = ['city.noEmperor', 'city.needOfficers', 'city.needTop', 'city.needWins', 'city.needMaterials'];
const NOT_SAME_VISIT: Partial<Record<GuideId, readonly GuideId[]>> = {
  'barracks.prepare': ['barracks.sortieOpen'],
  // 메인 — 「궁궐로 가시지요」 바로 뒤에 다른 곳으로 이끄는 말을 잇지 않는다. 다음에 메인에 왔을 때 선다 (2026-12-17)
  'main.injury': LED, 'main.items': LED, 'main.register': LED, 'main.complete': LED, 'city.gift': LED, 'city.giftGo': LED, 'city.ready': LED, 'town.open': LED, 'field.open': LED,
  'main.craft': LED, 'main.research': LED, 'main.market': LED,
  // 자리를 비운 사이의 공격 · 첫 패배 — 첫 부상까지 셋은 한 방문에 하나씩 (2026-12-17 기획자)
  'main.defense': [...LED, 'main.injury', 'main.defeat'], 'main.defeat': [...LED, 'main.injury'], 'main.full': [...LED, 'main.injury', 'main.defeat'],
  'merc.dup': MERC, 'merc.full': [...MERC, 'merc.dup'],
  'palace.upgrade': ['palace.full'], 'palace.grow': ['palace.full'], 'city.upgrade': ['city.full'], 'city.intro': ['city.full'],
  // 막힌 조건의 말은 한 방문에 하나 — 증축을 마친 말 바로 뒤에도 잇지 않는다(그때는 조건이 다 새로 비어 있다, 시나리오 11)
  ...Object.fromEntries(BLOCKED.map((id) => [id, ['city.grew', 'city.top', 'city.intro', ...BLOCKED]])),
};

/**
 * 다음에 누를 곳을 초록으로 — 그 일을 할 때까지 남는다. 요소는 `SPOT_SELECTOR`로 조금씩 다시 고른다(늦게 그리는 줄 · 접히는 판).
 * `select` — 계정마다 갈리는 자리(`cueSelect`).
 * 화면이 스스로 단 표지(`data-guide-cue={…}`)는 건드리지 않고, 여기서 붙인 것만 걷는다.
 */
export function useCue(cue: GuideCue | null, select?: string): void {
  const [on] = useState(guidesEnabled);
  const want = on ? cue : null;
  useEffect(() => {
    const where = want ? select ?? SPOT_SELECTOR[want] : '';
    if (!where) return;
    const mine = new Set<Element>();
    const mark = (): void => {
      const found = new Set(document.getElementById('frame')?.querySelectorAll(where) ?? []);
      for (const el of mine) if (!found.has(el)) { el.removeAttribute('data-guide-cue'); mine.delete(el); }
      for (const el of found) if (!el.hasAttribute('data-guide-cue')) { el.setAttribute('data-guide-cue', ''); mine.add(el); }
    };
    mark();
    const timer = window.setInterval(mark, 400);
    return () => {
      window.clearInterval(timer);
      mine.forEach((el) => el.removeAttribute('data-guide-cue'));
    };
  }, [want, select]);
}

export function useGuide(
  profile: PlayerProfile,
  onChange: (next: PlayerProfile) => void,
  pending: GuideId | null,
  resetKey: string,
  opts: Pick<GuideLineOpts, 'war' | 'attacks' | 'eyes'> = {},
  /** 이 화면의 팝업이 떠 있다 — 서 있던 말을 거두고 기다린다(들은 기록은 남는다) */
  hold = false,
): { node: React.JSX.Element | null; replay: (id: GuideId) => void; /** 지금 서 있나 */ active: boolean } {
  const [on] = useState(guidesEnabled);
  // `tour`는 **시작하는 순간의 값**을 든다 — 마지막 마디에서 「들었다」고 적히며 둘러보기가 끝나면 읽던 줄 수가 줄어든다
  const [guide, setGuide] = useState<{ id: GuideId; replay: boolean; tour: boolean } | null>(null);
  /** 이번 방문에 들은 것 */
  const heardHere = useRef(new Set<GuideId>());
  const after = pending ? NOT_SAME_VISIT[pending] : undefined;
  const want = on && !hold && !after?.some((id) => heardHere.current.has(id)) ? pending : null;
  useEffect(() => { setGuide(null); heardHere.current.clear(); }, [resetKey]);
  useEffect(() => { if (hold) setGuide(null); }, [hold]);
  useEffect(() => {
    if (!guide && want) setGuide({ id: want, replay: false, tour: tourActive(profile) });
  }, [guide, want]);
  const read = useCallback(() => {
    if (!guide || guide.replay) return;
    heardHere.current.add(guide.id);
    const next = markGuideSeen(profile, guide.id);
    if (next !== profile) onChange(next);
  }, [guide, profile, onChange]);
  const done = useCallback(() => setGuide(null), []);
  const replay = useCallback((id: GuideId) => setGuide({ id, replay: true, tour: false }), []);

  const node = guide && (
    <Steward
      key={`${guide.id}${guide.replay ? '-replay' : ''}`}
      id={guide.id}
      tier={guideTierOf(profile, guide.id)}
      honor={guideTierOf(profile, guide.id)}
      lines={guideLines(guide.id, profile, { replay: guide.replay, tour: guide.tour, ...opts })}
      delayMs={guide.replay ? 150 : 700}
      onRead={read}
      onDone={done}
    />
  );
  return { node: node || null, replay, active: guide !== null };
}

/** 메인이 아닌 화면의 안내 — `App`이 지금 화면을 안내 화면으로 옮겨 넘긴다(`null`이면 아무것도 안 띄운다) */
export function ScreenGuide({ profile, onChange, pending, cue, screenKey }: {
  profile: PlayerProfile;
  onChange: (next: PlayerProfile) => void;
  pending: GuideId | null;
  /** 다음에 누를 곳 — 말이 끝난 뒤에도 초록으로 남는다(`guideCue`) */
  cue: GuideCue | null;
  screenKey: string;
}): React.JSX.Element | null {
  useCue(cue, cueSelect(profile, cue));
  return useGuide(profile, onChange, pending, screenKey).node;
}
