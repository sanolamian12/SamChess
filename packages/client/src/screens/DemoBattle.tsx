/**
 * 데모 전투 — 계정·편성을 건너뛰고 한 판만 띄운다 (`?demo=1`).
 *
 * 화면 회귀 확인(`npm run smoke:ui` · `npm run shot`)이 이 길을 쓴다. 편성 화면을 거치면
 * 시드가 편성에서 나오므로 "같은 URL이면 같은 판"이 성립하지 않기 때문이다.
 *
 * **데모 편성은 Lv1이 아니다** (기획자 지정) — 전원 Lv9 · 능력 전부 HP · 책략은 환술 8종.
 * Lv1은 책략이 없어 버프·디버프가 아예 생기지 않아 화면에 띄울 것이 없다.
 */

import { useEffect, useRef, useState } from 'react';
import type { BattleMode, OfficerId, Side } from '@samchess/rules';
import { bootBattle } from '../battle/boot.ts';
import { LocalTransport } from '../battle/transport.ts';
import { createDemoBattle } from '../battle/setup.ts';
import { createSiegeDemo } from '../battle/siegeDemo.ts';
import { BattleStage } from './BattleStage.tsx';
import { SiegePolicyPopup, type SiegePolicyView } from './SiegePolicyPopup.tsx';
import { useFrameFit } from './useFrameFit.ts';

export function DemoBattle({ params }: { params: URLSearchParams }): React.JSX.Element {
  const frameRef = useRef<HTMLDivElement>(null);
  useFrameFit(frameRef);
  const [siegeView, setSiegeView] = useState<SiegePolicyView | null>(null);

  useEffect(() => {
    const seed = Number(params.get('seed') ?? 1);
    const mode = (params.get('mode') ?? '3v3') as BattleMode;
    const humanSide = params.get('auto') ? null : ((params.get('side') ?? 'P1') as Side);
    const sp = params.get('sp');
    const held = params.get('items');

    // 수성전 연습 판 — 나는 남군(공격), 북군은 기본 방침으로 둔다. 배치부터 시작한다 (`siegeDemo.ts`)
    if (params.has('siege')) {
      const demo = createSiegeDemo(seed, Number(params.get('size') ?? (mode === '5v5' ? 5 : 3)), Number(params.get('level') ?? 1));
      setSiegeView({
        policy: demo.policy,
        defenders: Object.values(demo.state.units).filter((u) => u.side === 'P2')
          .map((u) => ({ officer: u.officer, piece: u.piece, level: u.level })),
        power: demo.power,
        chance: demo.chance,
      });
      const siegeHandle = bootBattle({ transport: new LocalTransport(demo.state, humanSide) });
      return () => siegeHandle.destroy();
    }

    const initial = createDemoBattle(seed, mode, {
      ...(sp === null ? {} : { sp: Number(sp) }),
      ...(params.has('terrain') ? { terrain: true } : {}),
      ...(held ? { held } : {}),
      ...(params.has('deploy') ? { deploy: true } : {}),
      ...(params.has('status') ? { status: true } : {}),
      ...(params.has('cast') ? { cast: true } : {}),
      ...(params.has('collections') ? { collections: true } : {}),
      // 일기토 · 설전 — `1`이면 내가 걸 수 있는 자리, `2`면 적(AI)이 거는 자리 (GDD §3.11)
      ...(params.get('duel') === '1' ? { duel: 'mine' as const } : params.get('duel') === '2' ? { duel: 'theirs' as const } : {}),
      // 그 자리의 종류 — 일기토(Knight)가 기본, `&kind=debate`면 설전(Bishop) (R25)
      ...(params.get('kind') === 'debate' ? { duelKind: 'debate' as const } : {}),
      // 대결에 설 두 장수 — `&vs=gwan-u,yeo-po` (일기토 연출 그림 확인)
      ...(params.get('vs')?.includes(',') ? { vs: params.get('vs')!.split(',', 2) as [OfficerId, OfficerId] } : {}),
      // 군량고 탈취 직전 — `1`이면 남군(사람)이, `2`면 북군(AI)이 적 군량고 앞에서 먼저 움직인다
      ...(params.get('supply') === '1' ? { supply: 'P1' as const } : params.get('supply') === '2' ? { supply: 'P2' as const } : {}),
    });
    // 상대가 내 [준비완료] 뒤 늦게 준비한다 — 배치 대기(`waiting`) 화면 확인 (`?late=1` = 2.5초, `?late=6000` = 6초)
    const late = params.get('late');
    const opponentReadyMs = late === null ? undefined : Number(late) > 1 ? Number(late) : 2500;
    // 내가 건 일기토 · 설전에 AI가 늦게 답한다 — 건 쪽의 기다림 창 확인 (`?slowAnswer=1` = 6초, `?slowAnswer=3000` = 3초)
    const slow = params.get('slowAnswer');
    const opponentAnswerMs = slow === null ? undefined : Number(slow) > 1 ? Number(slow) : 6000;
    // 데모도 판정 주체는 같은 프로세스의 룰 엔진이다 (`?auto`면 양쪽 다 맡기지 않는다)
    const handle = bootBattle({
      transport: new LocalTransport(initial, humanSide, {
        ...(opponentReadyMs === undefined ? {} : { opponentReadyMs }),
        ...(opponentAnswerMs === undefined ? {} : { opponentAnswerMs }),
      }),
    });
    return () => handle.destroy();
    // 데모는 URL이 정한다. 한 번 띄우면 그대로 간다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div id="frame" className="battle" ref={frameRef}>
      <BattleStage />
      {siegeView && <SiegePolicyPopup view={siegeView} />}
    </div>
  );
}
