/**
 * 전투 부팅 — Phaser 게임을 띄우고 내린다.
 *
 * 예전에는 진입점(`main.ts`)이 직접 했지만, 이제 메타 화면에서 전투로 들어왔다가
 * 결과 화면으로 빠져나가야 하므로 **켜고 끌 수 있는 형태**가 필요하다.
 *
 * 전투가 끝나면 `onFinish`로 마지막 상태를 넘긴다. 보상 계산에 필요한 것
 * (누가 이겼나 · 누가 몇을 잡았나)은 전부 그 상태와 로그에서 나온다 —
 * 화면이 따로 세지 않는다.
 */

import Phaser from 'phaser';
import { STATUS_META } from '@samchess/rules';
import type { BattleState, Side, Vec2 } from '@samchess/rules';
import { BattleScene } from './BattleScene.ts';
import { boardFlipFor } from './layout.ts';
import { Playback } from './playback.ts';
import type { BattleTransport, RoomClose } from './transport.ts';
import { bgmReady } from '../audio/bgm.ts';
import type { BattleTheme } from '../audio/bgm.ts';
import { preloadBattleVoices } from '../audio/battleVoices.ts';
import { preloadSfx } from '../audio/sfx.ts';
import { upTo } from '../audio/soundBank.ts';

/** 첫 장면을 못 그려도 이만큼 지나면 가림막을 걷는다 */
const BOOT_COVER_MAX_MS = 8000;
/** 첫 장면이 선 뒤 소리를 더 기다리는 한도 — 온라인은 배치 시계가 이미 돌고 있어 길게 못 붙든다 */
const SOUND_WAIT_MS = 2500;

export interface BattleHandle {
  game: Phaser.Game;
  destroy(): void;
}

/**
 * 전투를 띄운다. **판정 주체는 밖에서 정해 들어온다** (`transport`).
 *
 * AI 대전은 `LocalTransport`(같은 프로세스에서 룰 엔진), 온라인은 방에 붙는 것이
 * 들어온다 — **이 함수도 그 아래의 씬도 어느 쪽인지 모른다.**
 */
export function bootBattle(opts: {
  transport: BattleTransport;
  /**
   * 전투가 끝났다. `close`가 있으면 **성립하지 않은 판**이다 —
   * 전적도 보상도 없고 정산(환불)만 있다 (GDD §3.9 이탈 표).
   */
  onFinish?: (state: BattleState, close: RoomClose | null) => void;
  /** 이 판만의 지도(판 비율로 구워 둔 것) — 튜토리얼 S급 판. 없으면 판의 종류가 정한다 */
  boardMap?: string;
  /** 판 전용 배경음악 — 공성전 · 도적떼 · 튜토리얼(2026-11-11). 없으면 배치곡 · 전투곡 (`trackForPhase`) */
  bgm?: BattleTheme;
  /** 튜토리얼에서 다음에 누를 곳을 금빛으로 깜빡인다(2026-11-11 — 기본 튜토리얼). 판의 걸음은 `CommandFlow.hint`가 정한다 */
  tutorialHint?: boolean;
  /** 판에는 없지만 그림을 미리 불러 둘 장수 — 튜토리얼 끝 장면에 나타나는 장수(`playFinale`) */
  extraOfficers?: readonly string[];
  /** 판 위에 세울 부표 — 튜토리얼 방통 판(그림만, 판정 없음) */
  buoys?: readonly Vec2[];
  /** 처음엔 없지만 판 도중에 부표를 세운다 — 그림을 미리 불러 둔다(`BattleScene.placeBuoys`) */
  buoyArt?: boolean;
  /** 그리지 않을 장수 — 장면이 처음 옮기는 순간 나타난다(튜토리얼 `hidden`) */
  hiddenUnits?: readonly string[];
  /** 진영의 도시 이름 — 정보 줄이 지금 차례인 쪽의 것을 적는다(`ui/infoBar.ts`). 모르는 쪽은 진영 이름 */
  sideNames?: Partial<Record<Side, string>>;
  /** 가림막이 걷혔다 — 그 위에 제 로딩 화면을 세운 쪽(튜토리얼)이 함께 걷는다 */
  onShown?: () => void;
}): BattleHandle {
  const scene = new BattleScene(
    (self) => new Playback(opts.transport, {
      onChange: (state, events) => self.onStateChanged(state, events),
      onTick: () => {},
    }),
    opts.onFinish,
  );

  // 첫 장면이 설 때까지 전투 화면을 가린다 (2026-12-14 기획자) — 그림을 받는 동안 빈 판때기 · 두루마리(전투 기록)가 1초쯤 보였다.
  // 씬이 `create()`를 마치고 첫 프레임을 그리면 `onReady`를 부르고, 한 프레임 더 기다려(DOM 판들이 채워진 뒤) 걷는다 — 걷힘은 CSS가 서서히.
  // 씬이 무너져도 화면이 영영 가려 있지 않게 늦어도 `BOOT_COVER_MAX_MS`에 걷는다
  const frame = document.getElementById('frame');
  frame?.setAttribute('data-booting', '');
  let revealed = false;
  const reveal = (): void => {
    if (revealed) return;
    revealed = true;
    requestAnimationFrame(() => { frame?.removeAttribute('data-booting'); opts.onShown?.(); });
  };
  // 효과음 · 이 판의 곡도 함께 기다리고(2026-12-15 기획자), 출전 장수의 목소리는 배치하는 동안 받는다
  const sounds = upTo(Promise.all([preloadSfx(), bgmReady(opts.bgm ?? 'prep')]), SOUND_WAIT_MS);
  void preloadBattleVoices(opts.transport.initial.units, opts.transport.humanSide);
  const coverTimer = window.setTimeout(reveal, BOOT_COVER_MAX_MS);

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'app',
    backgroundColor: '#15171b',
    // 판은 프레임 안의 정사각 칸을 그대로 채운다. 크기는 CSS가 정하고 여기서는 따라간다.
    scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
    scene,
  });
  // 판 크기 — 씬이 재생기보다 먼저 판을 그려야 해서 여기 싣는다 (도적떼 판은 25×15)
  game.registry.set('boardSize', opts.transport.initial.boardSize);
  // 판의 종류 — 도적떼 판은 제 지도를 깐다
  // 옛 전장(`solo`)은 엔진에서는 튜토리얼 판이지만 안내가 없다 — 씬의 「튜토리얼」(나가기 물음 · 안내가 푸는 차례 목소리 · 적 차례의 화면 되돌리기)은 아니다
  game.registry.set('scenario', opts.transport.initial.solo ? null : opts.transport.initial.scenario ?? null);
  // 철조망 한 줄(도적단 퇴치, 2026-12-14) — 판을 그릴 때 그 행에 깐다. 판 내내 안 바뀐다
  game.registry.set('wireRow', opts.transport.initial.wireRow ?? null);
  // 판을 돌려 그리는가 — 북군으로 앉은 사람은 남군처럼 아래에서 위로 본다(2026-11-18). 보는 쪽은 재생기와 같은 식(`Playback.viewSide`)
  const viewSide = opts.transport.humanSide ?? opts.transport.viewSide ?? 'P1';
  game.registry.set('flip', boardFlipFor(viewSide, opts.transport.initial.scenario));
  game.registry.set('boardMap', opts.boardMap ?? null);
  game.registry.set('bgm', opts.bgm ?? null);
  game.registry.set('tutorialHint', !!opts.tutorialHint);
  game.registry.set('buoys', opts.buoys ?? []);
  game.registry.set('buoyArt', !!opts.buoyArt);
  game.registry.set('hiddenUnits', opts.hiddenUnits ?? []);
  game.registry.set('sideNames', opts.sideNames ?? {});
  game.registry.set('onReady', () => { void sounds.then(reveal); });
  game.registry.set('officerIds', [...new Set([
    ...Object.values(opts.transport.initial.units).map((u) => u.officer as string),
    ...(opts.extraOfficers ?? []),
  ])]);

  // 테스트 하네스(Playwright)가 상태를 들여다볼 통로. 스크린샷만으로는
  // "클릭이 실제 Intent로 이어졌는가"를 볼 수 없다.
  (window as unknown as Record<string, unknown>).__battle = {
    game,
    get scene() { return game.scene.getScene('battle') as BattleScene | null; },
    // 배지가 센 버프/디버프 개수를 검증하려면 테스트도 **같은 분류표**를 봐야 한다.
    // 목록을 테스트에 다시 적으면 둘이 어긋나도 통과해 버린다.
    statusMeta: STATUS_META,
  };

  return {
    game,
    destroy: () => {
      delete (window as unknown as Record<string, unknown>).__battle;
      window.clearTimeout(coverTimer);
      revealed = true;
      frame?.removeAttribute('data-booting');
      game.destroy(true);
    },
  };
}

/**
 * 장수별 처치 수. **`@samchess/rules`의 `countKills`를 그대로 내보낸다** — AI 대전
 * 결과를 재생 검증하는 `server-api`도 같은 함수를 쓴다(둘이 따로 세면 언젠가 어긋난다).
 */
export { countFallen, countInjuries, countKills } from '@samchess/rules';
