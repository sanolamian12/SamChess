/**
 * **치료 완료 알림** (2026-12-14 기획자) — 병원에 입원시킨 장수의 치료(1분)가 끝나면, 어느 화면에 있든 의원이 오른쪽 아래로 나와
 * 「○○의 치료가 끝났습니다.」라고 한 번 말한다(대장간 · 태학 완성 부름과 같은 자리, `App.tsx`가 전투 밖의 화면에 세운다).
 * 병원 메인에 들어올 때 따로 일어나는 일은 없다 — 끝나는 순간에 한 번뿐이다.
 *
 * 「치료 중이던 장수」는 모듈에 적어 둔다 — 전투 화면에서는 이 부름이 내려가는데, 그동안 끝난 치료도 돌아온 뒤 말하게.
 * 치료 중이던 장수가 다시 다친 채(치료가 무효가 된 경우)로 바뀌었으면 말하지 않는다. 같은 순간 끝난 장수들은 한 말에 이름을 잇는다.
 */

import { guideTierOf } from './guideScript.ts';
import { useEffect, useState } from 'react';
import { isHealing, isInjured } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import type { PlayerProfile } from '@samchess/meta';
import { Steward } from './Steward.tsx';
import { t } from '../i18n/index.ts';
import { pickOfficerNameById } from '../i18n/story.ts';

/** 다시 보는 주기 — 치료는 1분이라 몇 초 늦어도 괜찮다 */
const CHECK_MS = 2_000;

/** 치료 중으로 본 장수 — 전투 화면을 지나도 남는다 */
const watched = new Set<string>();

export function HealCall({ profile }: { profile: PlayerProfile }): React.JSX.Element | null {
  const [now, setNow] = useState(() => Date.now());
  const [queue, setQueue] = useState<string[][]>([]);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), CHECK_MS);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    for (const [id, inst] of Object.entries(profile.roster)) if (isHealing(inst, now)) watched.add(id);
    const done: string[] = [];
    for (const id of [...watched]) {
      const inst = profile.roster[id as OfficerId];
      if (inst && isHealing(inst, now)) continue;
      watched.delete(id);
      if (inst && !isInjured(inst, now)) done.push(id);
    }
    if (done.length > 0) setQueue((q) => [...q, done]);
  }, [profile, now]);

  const head = queue[0];
  if (!head) return null;
  const names = head.map((id) => pickOfficerNameById(id, id)).join(', ');
  return (
    <Steward
      key={head.join('|')}
      tier={guideTierOf(profile)}
      speaker="doctor"
      say="healDone"
      waitPopups
      lines={[{ text: t('hospital.healDone', { name: names }) }]}
      delayMs={300}
      onDone={() => setQueue((q) => q.slice(1))}
    />
  );
}
