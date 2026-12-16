/**
 * 튜토리얼 전투 — 기본 1 · 2 · 3 · 일기토 · 설전 · S급 (G3, `Design/튜토리얼_시나리오_초안.md`, 2026-10-22 기획자).
 *
 * ────────────────────────────────────────────────────────────────
 * 판은 데이터가 짠다 · 안내 층은 읽기만 한다
 * ────────────────────────────────────────────────────────────────
 *
 * 판 짜임과 안내 대본은 `@samchess/meta`의 `tutorialStages()`다 — 회귀(`tutorialBattles.test.ts`)가 **그 대본 그대로**
 * 두어 이기는지 본다. 이 화면은 대본을 화면에 옮길 뿐이다:
 *
 *  1. 사람 차례가 오면(연출이 멎고 입력을 기다릴 때) 그 차례의 첫 단계를 연다 — 안내 창을 띄우고, 닫으면
 *     그 단계가 켠 명령 · 칸 · 대상만 누를 수 있게 잠근다(`BattleScene.setCommandLimit` → `CommandFlow`).
 *  2. `until: 'moved'` 단계는 이동을 마치는 순간 다음 단계로 넘어간다. 나머지는 차례가 끝날 때까지 간다.
 *  3. 대본이 끝난 차례는 잠금을 푼다(기본 3의 마무리 — 적이 움직여 칸을 정할 수 없다).
 *
 * **수는 언제나 사람이 낸다** — 안내 층은 의도를 보내지 않는다. 판정 주체는 AI 대전 · 도적떼와 같은 `LocalTransport`이고,
 * 적은 허수아비(`idleTurn`)이거나 기준 AI다(판이 정한 「자리를 지키는 적」은 제자리에서 치기만 한다 — `tutorialEnemyTurn`). 계정을 안 건드린다 — 참가비 · 전적 · 보상 · 부상이 없다. 마지막 판을 이기면
 * 서버에 완료만 적는다(`POST /tutorial/complete`).
 *
 * 기본 1은 판이 여섯이다(기물마다 1:1) — 한 판이 끝나면 다음 판을 **새로 띄운다**. 엔진은 한 판에 한 번 배치하므로
 * 판 안에서 유닛을 갈아 세우는 대신 평범한 전투 여섯 개를 잇는다.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { createBattle } from '@samchess/rules';
import type { Intent, Vec2 } from '@samchess/rules';
import {
  TUTORIAL_HUMAN_SIDE, finaleOfficers, stewardTier, isBasicsTab, isSay, lineKey, stageLines, tutorialDuelAi, tutorialDuelHold, tutorialDuelReveal, tutorialEnemyTurn, tutorialSceneHook, tutorialStages,
} from '@samchess/meta';
import type { GuideLine, PlayerProfile, TutorialId, TutorialSpot } from '@samchess/meta';
import { bootBattle } from '../battle/boot.ts';
import type { BattleHandle } from '../battle/boot.ts';
import type { BattleScene } from '../battle/BattleScene.ts';
import { LocalTransport } from '../battle/transport.ts';
import { completeTutorialOnServer } from '../meta/city.ts';
import type { TutorialDone } from '../meta/city.ts';
import { battleArtUrl, hasArt, tutorialMapUrl } from '../ui/art.ts';
import { pickOfficerNameById, setOfficerAliases } from '../i18n/story.ts';
import { currentDubLang, t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { BattleStage } from './BattleStage.tsx';
import { bgmReady } from '../audio/bgm.ts';
import { preloadBattleVoices } from '../audio/battleVoices.ts';
import { preloadSfx } from '../audio/sfx.ts';
import { preloadSounds, upTo } from '../audio/soundBank.ts';
import { playStewardVoice, stewardVoiceUrl } from '../audio/stewardVoice.ts';
import { playTutorialVoice, preloadTutorialVoices, stopTutorialVoice } from '../audio/tutorialVoice.ts';
import { BusyVeil } from './BusyVeil.tsx';
import { guideVoicePrefix } from './guideScript.ts';
import type { GuideSpeaker } from './guideScript.ts';
import { TutorialSteward } from './TutorialSteward.tsx';
import { speechPages, speechText } from './tutorialSpeech.ts';

/**
 * **안내판 대신 사람이 서는 판** (2026-11-13 기획자) — 전투 기초 다섯은 병영의 무관이 도시 안내와 같은 꼴로 말한다(`TutorialSteward`. 설전의 학사는 2026-12-16에 걷었다).
 * 진 판의 [목록으로] · [다시 하기]처럼 단추가 둘인 장은 옛 안내판 그대로다. 대사(`GuideSay`)는 장수 대사 판 그대로다.
 */
const TUTORIAL_SPEAKER: Partial<Record<TutorialId, GuideSpeaker>> = {
  // 전투 기초의 기본 셋도 병영의 무관이 (2026-11-13 기획자) — 사람이 말하는 판은 두 문장까지 한 장으로 묶는다(`tutorialSpeech.ts`)
  'basic-1': 'army', 'basic-2': 'army', 'basic-3': 'army',
  'basic-duel': 'army', 'basic-debate': 'army',
};

/** 떠 있는 안내 창 — 문장들을 한 장씩 넘기고, 마지막 장의 단추가 `then`을 부른다 */
interface Guide {
  /** 한 장씩 — 문구 열쇠는 안내 창, 대사(`GuideSay`)는 대사 패널 */
  keys: readonly GuideLine[];
  /** 마지막 장의 단추 — 없으면 [확인] */
  ok?: StringKey;
  then: () => void;
  /** 둘째 단추 (진 판의 [목록으로]) */
  alt?: { label: StringKey; act: () => void };
}

/** 대결이 멈춰 선 뒤 안내를 띄우기까지 — 앞 합의 결과 한 줄(공격권 · 피해)을 읽을 틈 (둘째 합부터) */
const DUEL_REACT_MS = 1_200;

/** 사람 차례를 살피는 간격 — 연출이 멎는 것을 기다리는 일이라 프레임마다 볼 까닭이 없다 */
const WATCH_MS = 120;

/** 안내가 비추라는 칸 — 카메라가 닿았는지 보는 간격과, 닿은 뒤 창을 띄우기까지 쉬는 시간 */
const FOCUS_POLL_MS = 50;
const FOCUS_BEAT_MS = 150;
/** 칸을 비추는 안내가 그 차례의 부표를 세울 때 — 부표가 떠오르는 것을 보여 주고 창을 띄우기까지 */
const BUOY_SHOW_MS = 600;

/**
 * **판때기 미리 비추기** (2026-11-12 기획자, 기본 3) — 깜빡일 자리(`GuideNote.spots`)가 새로 정해지는 장은, 창을 띄우기 전에
 * 그 자리가 든 판때기만 어둠에서 꺼내 밝히고 금빛을 두 번 깜빡인 뒤 다시 어둡게 하고 창을 띄운다. 어둠 속에서 깜빡이면 안 보였다.
 * 길이는 밝아짐 · 두 번(`.tut-spot` 한 번 1.1초) · 어두워짐이고, `style.css`의 `tut-lit-holes`가 같은 비율로 움직인다.
 */
const LIT_FADE_MS = 350;
const LIT_BLINK_MS = 2 * 1100;
const LIT_MS = LIT_FADE_MS * 2 + LIT_BLINK_MS;
/** 깜빡일 자리 → 그 자리가 든 판때기 */
const SPOT_PANEL: Record<TutorialSpot, string> = {
  // 전투 화면 개편 2(2026-12-02) — 순서는 순서 트랙, 일 수는 정보 줄, SP는 판 안(꾸러미 왼쪽)
  order: '#race', day: '#infobar', sp: '#infobar .ib-sp', leadership: '#ctx', skillSp: '#ctx',
};
/**
 * **들어가는 길의 로딩 화면** (2026-12-15 기획자) — 첫 대사가 판과 함께 시작하므로 소리를 다 받은 뒤에 판을 띄운다. 판을 먼저 띄우고
 * 덮으면 안내가 가리개 밑에서 시작한다. 들어올 때 한 번뿐이다 — 다음 판 · 다시 하기는 이미 받아 두어 곧장 간다.
 * 적어도 `MIN`(장면 한 바퀴 남짓), 망이 느려도 `MAX`까지만 붙든다.
 */
const LOAD_SCENE_MIN_MS = 1_500;
const LOAD_SCENE_MAX_MS = 12_000;
interface LitRect { x: number; y: number; w: number; h: number }
const spotsOf = (line: GuideLine | undefined): readonly TutorialSpot[] =>
  line !== undefined && typeof line !== 'string' && !isSay(line) ? line.spots ?? [] : [];

const themeOf = (id: TutorialId): 'tutorial' | 'tutorialS' => (isBasicsTab(id) ? 'tutorial' : 'tutorialS');

const sceneOf = (handle: BattleHandle): BattleScene | null =>
  (handle.game.scene.getScene('battle') as BattleScene | null) ?? null;

export function TutorialBattleScreen({ id, onDone, onExit, save = completeTutorialOnServer, cityLevel = 1 }: {
  id: TutorialId;
  /** 안내하는 사람의 그림 · 호칭 단(`stewardTier`) — 로그인 없이 보는 통로는 1 */
  cityLevel?: number;
  /** 마지막 판을 이기고 서버에 완료를 적었다 — 받은 계정과 첫 클리어 보상(다시 한 판이면 `null`) */
  onDone: (done: TutorialDone) => void;
  /** 끝내지 않고 목록으로 */
  onExit: () => void;
  /**
   * 완료를 적는 곳 — 기본은 서버. 로그인 없이 보는 통로(`?tutorial=`)만 바꿔 끼운다.
   * `logs[i]`는 i번째 판에서 이긴 시도의 수 — 서버가 다시 두어 검증한다(2026-11-30 부대 통합 4단계)
   */
  save?: (id: TutorialId, logs: readonly (readonly Intent[])[]) => Promise<TutorialDone | null>;
}): React.JSX.Element {
  useLang();
  const stages = useMemo(() => tutorialStages(id), [id]);
  const [stageIdx, setStageIdx] = useState(0);
  /** 진 판을 다시 할 때마다 오른다 — 같은 판을 새로 띄운다 */
  const [attempt, setAttempt] = useState(0);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [page, setPage] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);
  const exit = useRef(onExit);
  exit.current = onExit;
  const done = useRef(onDone);
  /** 띄운 판 — 안내가 카메라를 옮길 때 씬을 찾는다 */
  const handleRef = useRef<BattleHandle | null>(null);
  /** 안내가 비추라는 칸에 카메라가 닿았는가 — 닿기 전에는 창을 안 띄운다 */
  const [focusReady, setFocusReady] = useState(true);
  /** 미리 비추는 동안 밝힐 판때기 자리(화면 좌표) — 없으면 `null` */
  const [lit, setLit] = useState<LitRect[] | null>(null);
  /** 바로 앞 장의 깜빡일 자리 — 같은 자리가 이어지는 장(SP 두 장)은 다시 비추지 않는다 */
  const prevSpots = useRef('');
  /** 아직 안 세운 부표 — 그 칸을 비추는 안내가 뜰 때 세운다(`GuideTurn.buoys`) */
  const pendingBuoys = useRef<Vec2[]>([]);
  /** 판마다 **이긴 시도**의 사람 수 — 마지막 판을 이기면 통째로 서버에 싣는다(진 시도는 다시 하며 덮인다) */
  const wonLogs = useRef<Intent[][]>([]);
  done.current = onDone;

  /** 소리를 다 받았다 — 판을 띄운다 · 판이 드러났다 — 로딩 화면을 걷는다 */
  const [loaded, setLoaded] = useState(false);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let left = false;
    const speaker = TUTORIAL_SPEAKER[id];
    const configs = stages.map((s) => createBattle(s.config));
    const sounds = Promise.all([
      preloadSfx(),
      bgmReady(themeOf(id)),
      preloadTutorialVoices(stages.flatMap(stageLines).filter(isSay).map((l) => l.say)),
      ...configs.map((s) => preloadBattleVoices(s.units, TUTORIAL_HUMAN_SIDE)),
      ...(speaker ? [preloadSounds([stewardVoiceUrl(stewardTier(cityLevel), currentDubLang(), guideVoicePrefix(speaker))], { first: true })] : []),
    ]);
    void Promise.all([upTo(sounds, LOAD_SCENE_MAX_MS), new Promise((r) => setTimeout(r, LOAD_SCENE_MIN_MS))])
      .then(() => { if (!left) setLoaded(true); });
    return () => { left = true; };
    // 들어올 때 한 번 — 판마다 `key`로 새로 선다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loaded) return undefined;
    const stage = stages[stageIdx]!;
    const last = stageIdx === stages.length - 1;
    // 판 도중의 장면(방통 판의 화계) — 그 차례가 끝난 통 뒤에 한 번
    const after = tutorialSceneHook(stage);
    // 안내 층의 걸음 — 몇째 대본 차례인가 · 그 안의 몇째 단계인가(아래 시계가 민다)
    let turn = -1;
    let phase = 0;
    let turnKey = '';
    /** 차례가 넘어가는 중에 잠근 차례(`turnKey`) — 한 번만 잠근다 */
    let blankedAt: string | null = null;
    /** 차례 뒤 안내(`GuideTurn.after`)를 이미 띄운 대본 차례 */
    const afterShown = new Set<number>();
    /**
     * 대본 차례가 끝나고 판이 다음으로 가려는 순간 — 그 차례의 `after`가 있으면 판을 세워 두고 띄운다. 닫으면 `ready()`로 잇는다
     * (2026-11-10 기획자, 유비 판: 유비가 치고 나서 유비가 말한다)
     */
    let opened = false;
    const hold = (): boolean => {
      // 판을 여는 안내(`opening`) — 적이 먼저 움직이는 판에서 첫 수 앞에 한 번(2026-11-10 기획자, 장비 판)
      if (!opened && stage.opening?.length) {
        opened = true;
        sceneOf(handle)?.setCommandLimit({ allow: new Set() });
        show({ keys: stage.opening, then: () => { close(); transport.ready(); } });
        return true;
      }
      opened = true;
      const lines = stage.guide[turn]?.after;
      if (!lines?.length || afterShown.has(turn)) return false;
      afterShown.add(turn);
      const scene = sceneOf(handle);
      scene?.setCommandLimit({ allow: new Set() });
      show({ keys: lines, then: () => { close(); transport.ready(); } });
      return true;
    };
    // 이 판에서만 쓰는 이름(채중 → 장간) — 판을 떠나면 비운다
    setOfficerAliases(stage.alias ? new Map(Object.entries(stage.alias).map(([id, key]) => [id, () => t(key as StringKey)])) : null);
    const transport = new LocalTransport(createBattle(stage.config), TUTORIAL_HUMAN_SIDE, {
      ai: tutorialEnemyTurn(stage),
      ...(after ? { after } : {}),
      hold,
      // 일기토 · 설전 판(2026-11-12) — 적은 언제나 받고 도망하지 않으며, 공개는 정해 둔 결말로 채운다(판의 난수를 안 쓴다)
      duelAi: tutorialDuelAi,
      duelReveal: (s) => Promise.resolve(tutorialDuelReveal(s)),
      // 대결 안의 안내(2026-11-12 기획자) — 합마다 카운트 직전에 멈춰 세우고 그 합의 안내를 띄운다. 닫으면 그 자리부터 센다
      duelHold: (s) => tutorialDuelHold(stage, s),
      onDuelHeld: (s) => {
        const lines = stage.duelGuide?.[s.duel?.history.length ?? 0] ?? [];
        // 둘째 합부터는 앞 합의 결과(공격권 · 피해 한 줄)를 조금 더 보인 뒤에 — 「반응을 보고」 설명한다
        const later = (s.duel?.history.length ?? 0) > 0 ? DUEL_REACT_MS : 0;
        duelGuideTimer = setTimeout(() => show({ keys: lines, ok: 'tut.ok', then: () => { close(); transport.releaseDuel(); } }), later);
      },
    });
    let duelGuideTimer: ReturnType<typeof setTimeout> | null = null;
    let finished = false;

    const show = (g: Guide): void => {
      if (g.keys.length === 0) { g.then(); return; }
      setPage(0);
      // 사람이 말하는 판 — 이어진 문장 장을 두 문장까지 한 장으로(지금 언어의 글로 센다)
      setGuide(TUTORIAL_SPEAKER[id] ? { ...g, keys: speechPages(g.keys, (k) => t(k as StringKey)) } : g);
    };
    const close = (): void => setGuide(null);

    const complete = (): void => {
      void save(id, wonLogs.current).then((result) => {
        if (result) done.current(result);
        else setSaveFailed(true);
      });
    };

    const handle = bootBattle({
      transport,
      // 전투 기초(기본 셋 · 일기토 · 설전)와 S급 판은 곡이 다르다 (2026-11-11)
      bgm: themeOf(id),
      onShown: () => setShown(true),
      // 다음에 누를 곳을 초록으로 깜빡인다 — 전투 기초부터(2026-11-11 기획자), S급도(2026-12-03 기획자 — 명령이 판 위 돌림판으로 들어와서)
      tutorialHint: true,
      // S급 판은 제 지도를 깐다 · 끝 장면에 나타날 장수의 그림을 미리 불러 둔다
      ...(stage.map ? { boardMap: tutorialMapUrl(stage.map) } : {}),
      ...(stage.finale ? { extraOfficers: finaleOfficers(stage.finale) } : {}),
      ...(stage.buoys ? { buoys: stage.buoys } : {}),
      ...(stage.guide.some((t) => t.buoys?.length) ? { buoyArt: true } : {}),
      ...(stage.hidden ? { hiddenUnits: stage.hidden } : {}),
      onFinish: (state) => {
        finished = true;
        const scene = sceneOf(handle);
        scene?.setCommandLimit({ allow: new Set() });
        if (state.winner === TUTORIAL_HUMAN_SIDE) {
          wonLogs.current[stageIdx] = [...transport.getIntentLog()];
          const finish = (): void => {
            close();
            if (last) complete(); else setStageIdx((i) => i + 1);
          };
          const outro = (keys: readonly GuideLine[]): void => show({ keys, ok: last ? 'tut.ok' : 'tut.next', then: finish });
          const f = stage.finale;
          // 끝 장면이 있으면 먼저 돌리고 그 위에 끝맺음을 띄운다. `retreatAfter`가 있으면 나타남 → 그 줄들 → 물러남 → 나머지
          // (여포 판 — 유비 · 관우가 나타나 대사를 주고받은 뒤 여포가 물러난다)
          if (f?.steps && scene) {
            // 단계로 짠 끝 장면 — 나타남 → 대사 → 물러남을 단계마다 차례로, 끝나면 끝맺음(2026-11-10 제갈량 판)
            const run = (i: number): void => {
              const st = f.steps![i];
              if (!st) { outro(stage.outro); return; }
              void scene.playAppear({ appear: st.appear ?? [] }).then(() => show({ keys: st.lines ?? [], ok: 'tut.next', then: () => {
                close();
                void scene.playRetreat({ retreat: st.retreat ?? [] }, !!st.leave)
                  .then(() => scene.playVanish(st.vanish ?? []))
                  .then(() => run(i + 1));
              } }));
            };
            run(0);
          } else if (f && scene && f.retreatAfter !== undefined) {
            const n = f.retreatAfter;
            void scene.playAppear(f).then(() => show({ keys: stage.outro.slice(0, n), ok: 'tut.next', then: () => {
              close();
              void scene.playRetreat(f).then(() => outro(stage.outro.slice(n)));
            } }));
          } else if (f && scene) void scene.playFinale(f).then(() => outro(stage.outro));
          else outro(stage.outro);
        } else if (state.outcome === 'surrender') {
          // [나가기](튜토리얼의 [항복]) — 물음은 이미 거쳤다. 진 판의 창 없이 목록으로
          exit.current();
        } else {
          // 졌다 — 같은 판을 처음부터. 기본 1이면 그 기물의 판만 다시다
          show({
            keys: ['tut.lost'], ok: 'tut.retry', then: () => { close(); setAttempt((a) => a + 1); },
            alt: { label: 'tut.exit', act: () => exit.current() },
          });
        }
      },
    });

    handleRef.current = handle;
    // ── 안내 층 — 사람 차례를 살펴 대본의 단계를 연다 ──
    const enter = (scene: BattleScene): void => {
      const script = stage.guide[turn];
      const step = script?.phases[phase];
      if (!step) {
        // 대본에 없는 차례 — 모든 명령이 켜진다. 대본 차례의 단계를 다 마쳤는데 차례가 남았으면(이동으로 끝나는 단계) [대기]만 —
        // 잠금을 풀면 돌림판이 [공격]을 띄우고 대본 밖의 수가 열렸다(2026-12-03). 회귀(`tutorialPlay.ts`)도 그 자리에서 넘긴다
        scene.setCommandLimit(script ? { allow: new Set(['endTurn']) } : null);
        scene.holdTurnVoice(false);
        return;
      }
      // 안내 창이 떠 있는 동안에는 아무것도 못 누른다
      scene.setCommandLimit({ allow: new Set() });
      show({ keys: step.lines, then: () => {
        close();
        scene.setCommandLimit({ allow: new Set(step.allow), moveTo: step.moveTo, target: step.target, tactic: step.tactic, bitter: step.bitter, until: step.until });
        // 이 차례의 안내가 닫혔다 — 카메라가 그 장수에게 돌아오고 그 장수가 말한다(2026-11-10 기획자, 「모든 것은 계산대로」)
        scene.holdTurnVoice(false);
      } });
    };
    const timer = setInterval(() => {
      if (finished) return;
      const scene = sceneOf(handle);
      // 씬이 아직 안 섰으면 재생기도 없다
      const playback = scene?.sys.isActive() ? scene.debugPlayback : null;
      if (!scene || !playback) return;
      const state = scene.currentState;
      const key = `${state.activeUnit ?? ''}|${state.time}`;
      if (playback.phase !== 'awaitingInput' || playback.busy) {
        // 차례가 넘어가는 중(연출 · 상대 차례) — 다음 사람 차례가 오면 이 층이 그 차례를 열 때까지 돌림판이 안 서게 미리 잠근다.
        // 지난 단계의 잠금이 남아 있으면 차례를 받는 순간부터 이 층이 살피기까지(최대 0.12초) 돌림판이 비쳤다(2026-12-03 기획자, 태사자 판)
        if (playback.phase !== 'deploying' && key !== turnKey && blankedAt !== turnKey) {
          blankedAt = turnKey;
          scene.setCommandLimit({ allow: new Set() });
        }
        return;
      }
      if (key !== turnKey) {
        turnKey = key; turn++; phase = 0;
        // 이 차례에 세우는 부표 — 이야기의 그 때에(`GuideTurn.buoys`)
        const more = stage.guide[turn]?.buoys ?? [];
        // 이 차례의 안내가 그 칸을 비추면 그때 세우고(부표가 떠오르는 것을 보인다), 아니면 지금 세운다
        const noted = new Set(stage.guide[turn]?.phases.flatMap((p) => p.lines).flatMap((l) => (typeof l !== 'string' && !isSay(l) && l.focus ? [`${l.focus.x},${l.focus.y}`] : [])));
        pendingBuoys.current = more.filter((b) => noted.has(`${b.x},${b.y}`));
        const now = more.filter((b) => !noted.has(`${b.x},${b.y}`));
        if (now.length) scene.placeBuoys(now);
        enter(scene);
        return;
      }
      const step = stage.guide[turn]?.phases[phase];
      // 단계가 끝나는 때 — 이동을 마쳤다 · 되돌렸다 · 고유기술을 썼다(쓴 뒤에도 그 차례에 이동 · 공격이 남는다)
      if ((step?.until === 'moved' && state.activeTurn?.moved)
        || (step?.until === 'undone' && state.activeTurn && !state.activeTurn.moved)
        || (step?.until === 'skill' && state.activeTurn?.usedUniqueSkill)) { phase++; enter(scene); }
    }, WATCH_MS);

    return () => { clearInterval(timer); if (duelGuideTimer) clearTimeout(duelGuideTimer); setGuide(null); handle.destroy(); setOfficerAliases(null); };
    // 판 하나는 한 번 띄우면 끝까지 간다 — 다음 판 · 다시 하기만 새로 띄운다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, stageIdx, attempt]);

  const lastPage = guide ? page >= guide.keys.length - 1 : false;
  const line = guide?.keys[page];
  // 안내가 비추라는 칸 — 말하는 장수(대사의 `focus`) · 칸(`GuideNote`). 창이 닫히면 비운다 → 차례인 장수로 돌아간다
  useEffect(() => {
    const scene = handleRef.current ? sceneOf(handleRef.current) : null;
    if (!scene) return;
    let cell: Vec2 | null = null;
    if (line !== undefined && typeof line !== 'string') {
      if (isSay(line)) {
        if (line.focus) cell = Object.values(scene.currentState.units).find((u) => u.officer === line.by && u.alive)?.pos ?? null;
      } else cell = line.focus ?? null;
    }
    scene.setGuideFocus(cell);
    // 이 장이 가리키는 판때기 자리(순서 판 · 통솔 · SP …) — 장이 바뀌거나 창이 닫히면 끈다(2026-11-12 기획자, 기본 3)
    const spots = spotsOf(line);
    const spotKey = spots.join(',');
    const fresh = spots.length > 0 && spotKey !== prevSpots.current;
    prevSpots.current = spotKey;
    // 고육지책의 물음은 안내가 닫힌 뒤에(2026-11-10 기획자 — 대사가 오가는 동안 아래 칸에 이미 떠 있었다)
    scene.holdBitterAsk(line !== undefined);
    if (fresh) {
      // 새 자리 — 그 판때기만 밝히고 두 번 깜빡인 뒤 어둡게, 그다음 창(밝아진 뒤에 깜빡임을 붙여 두 번이 밝은 동안 든다)
      scene.setGuideSpots([]);
      const panels = [...new Set(spots.map((s) => SPOT_PANEL[s]))].flatMap((sel) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return r ? [{ x: r.left, y: r.top, w: r.width, h: r.height }] : [];
      });
      setLit(panels);
      setFocusReady(false);
      const blink = setTimeout(() => scene.setGuideSpots(spots), LIT_FADE_MS);
      const end = setTimeout(() => { setLit(null); setFocusReady(true); }, LIT_MS);
      return () => { clearTimeout(blink); clearTimeout(end); setLit(null); };
    }
    scene.setGuideSpots(spots);
    // 비출 칸이 있으면 카메라가 닿고 한 박자 쉰 뒤에 창을 띄운다 — 「주유를 먼저 비추고 대사」(2026-11-10 기획자)
    if (!cell) { setFocusReady(true); return; }
    setFocusReady(false);
    let arrived = 0;
    let later: ReturnType<typeof setTimeout> | null = null;
    const timer = setInterval(() => {
      if (!scene.guideFocusNear) { arrived = 0; return; }
      arrived += FOCUS_POLL_MS;
      if (arrived < FOCUS_BEAT_MS) return;
      clearInterval(timer);
      // 이 안내가 비추는 칸에 세울 부표 — 카메라가 닿은 뒤 떠오르고, 그것을 본 뒤에 창이 뜬다(창이 화면 가운데를 덮는다)
      const due = pendingBuoys.current.filter((b) => b.x === cell!.x && b.y === cell!.y);
      if (due.length) {
        pendingBuoys.current = pendingBuoys.current.filter((b) => !due.includes(b));
        scene.placeBuoys(due);
        later = setTimeout(() => setFocusReady(true), BUOY_SHOW_MS);
      } else setFocusReady(true);
    }, FOCUS_POLL_MS);
    return () => { clearInterval(timer); if (later) clearTimeout(later); };
  }, [line]);
  // 등장인물의 대사 창이 떠 있는 동안 그 줄의 녹음을 튼다 — 넘기거나 닫으면 그 자리에서 끊는다(2026-11-23 기획자)
  const sayKey = guide && focusReady && line !== undefined && isSay(line) ? line.say : null;
  // 대사 패널의 자리 — 아래 끝이 판(지도) 아래 끝에 살짝 얹힌다 (5차, 2026-12-03 기획자). 층이 화면 전체(`fixed`)라 판의 아래 끝을 재서
  // 그만큼 아래에서 띄운다. 판 크기는 화면 크기를 따라가므로 창이 바뀔 때 다시 잰다
  const [sayLift, setSayLift] = useState<number | null>(null);
  useEffect(() => {
    if (!sayKey) return;
    const measure = (): void => {
      const r = document.querySelector('#board canvas')?.getBoundingClientRect();
      setSayLift(r ? Math.max(0, window.innerHeight - r.bottom) : null);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [sayKey]);
  useEffect(() => {
    if (!sayKey) return;
    playTutorialVoice(sayKey);
    return stopTutorialVoice;
  }, [sayKey, page]);
  const next = (): void => { if (guide) { if (lastPage) guide.then(); else setPage((n) => n + 1); } };
  const speaker = TUTORIAL_SPEAKER[id];
  /** 사람이 이 장을 말하는가 — 안내 장이고, 단추가 둘인 마지막 장이 아니다 */
  const spoken = !!speaker && guide !== null && focusReady && line !== undefined && !isSay(line) && !(lastPage && guide.alt);
  const tier = stewardTier(cityLevel);
  /** 호칭은 판에서 처음 들어올 때 한 번 */
  const voiced = useRef(false);
  // 대사의 진영 — 판에 선 장수는 그 진영, 없으면(끝 장면에 나타나는 장수) 대본이 적은 대로. 아군 · 적군은 같은 그림이고 이름 색만 다르다
  const foe = (by: string, said?: boolean): boolean =>
    stages.some((st) => st.config.rosters.P2.some((r) => r.officer === by)) || !!said;
  return (
    <>
      <BattleStage />
      <BusyVeil busy={!shown} scene="tutorial" />
      {lit && (
        // 판때기 미리 비추기 — 어둠은 안내 창의 가리개와 같은 색이라 창으로 넘어갈 때 이음매가 없다. 그사이 누른 것은 막는다
        <div className="tut-lit" data-modal="tutorialSpotlight">
          <svg width="100%" height="100%">
            <path fillRule="evenodd" d={`M0 0H${window.innerWidth}V${window.innerHeight}H0Z`
              + lit.map((r) => `M${r.x} ${r.y}h${r.w}v${r.h}h${-r.w}Z`).join('')} />
            <g className="tut-lit-holes" style={{ animationDuration: `${LIT_MS}ms` }}>
              {lit.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} />)}
            </g>
          </svg>
        </div>
      )}
      {guide && focusReady && line !== undefined && isSay(line) && (
        // 등장인물의 대사 (2026-10-26 기획자) — 왼쪽 초상 액자 · 오른쪽 대사 판. 판 아무 데나 눌러도 넘어간다
        <div className="modal-back gi-ask-back tut-back tut-say-back" data-modal="tutorialGuide" data-key={line.say}
          data-say={line.by} data-side={foe(line.by, line.foe) ? 'foe' : 'ally'} onClick={next}
          data-anchored={sayLift === null ? undefined : ''}
          style={sayLift === null ? undefined : { ['--say-lift' as string]: `${sayLift}px` }}>
          <div className="tut-say" key={`${page}-${line.say}`}>
            <div className="tut-say-face">
              {hasArt(line.by) && <img src={battleArtUrl(line.by)} alt="" draggable={false} />}
            </div>
            <div className="tut-say-line">
              <p className="tut-say-name" data-field="name">{pickOfficerNameById(line.by, line.by)}</p>
              <p className="tut-say-text" data-field="line">{t(line.say as StringKey)}</p>
              <button className="tut-say-next" data-action="tutorialNext" aria-label={t(lastPage ? guide.ok ?? 'tut.ok' : 'tut.next')}
                onClick={(e) => { e.stopPropagation(); next(); }} />
            </div>
          </div>
        </div>
      )}
      {speaker && (
        <TutorialSteward
          speaker={speaker}
          tier={tier}
          lineKey={spoken ? lineKey(line!) : null}
          text={spoken ? speechText(line!, (k) => t(k as StringKey)) : ''}
          onNext={next}
          onEnter={() => {
            if (voiced.current) return;
            voiced.current = true;
            playStewardVoice(tier, guideVoicePrefix(speaker));
          }}
        />
      )}
      {guide && focusReady && line !== undefined && !isSay(line) && !spoken && (
        <div className="modal-back gi-ask-back tut-back" data-modal="tutorialGuide" data-key={lineKey(line)}>
          <div className="modal gi-ask tut-guide">
            <p className="modal-ttl">{id.startsWith('s-')
              ? t('tut.s', { name: pickOfficerNameById(id.slice(2), id.slice(2)) })
              : t(`tut.${id}` as StringKey)}</p>
            <p className="gi-ask-q tut-guide-q" data-field="line">{t(lineKey(line) as StringKey)}</p>
            <div className="gi-ask-acts">
              {lastPage && guide.alt && (
                <button data-action="tutorialAlt" onClick={guide.alt.act}>{t(guide.alt.label)}</button>
              )}
              {/* 단추가 둘인 창(진 판 — [목록으로] · [다시 하기])은 진행하는 쪽을 옥색 두루마리로(2026-10-27 기획자) */}
              <button
                data-action="tutorialNext"
                className={lastPage && guide.alt ? 'go' : undefined}
                onClick={next}
              >
                {t(lastPage ? guide.ok ?? 'tut.ok' : 'tut.next')}
              </button>
            </div>
          </div>
        </div>
      )}
      {saveFailed && (
        <div className="modal-back gi-ask-back tut-back" data-modal="tutorialSaveFailed">
          <div className="modal gi-ask tut-guide">
            <p className="gi-ask-q tut-guide-q">{t('tut.saveFailed')}</p>
            <div className="gi-ask-acts">
              <button data-action="tutorialExit" onClick={() => exit.current()}>{t('tut.exit')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
