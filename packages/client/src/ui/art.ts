/**
 * 그림 경로와 대체 규칙.
 *
 * 화면에 쓰는 그림은 세 종류이고 전부 `tools/build_portraits.py`가 만든다.
 *
 * | 쓰임 | 경로 | 원본 |
 * |---|---|---|
 * | 보드 타일 | `portraits/{장수id}.png` 96×120 **투명 배경** | `assets/Chars/` 260장 |
 * | 하단 패널·정보 팝업 | `battle/{장수id}.jpg` 200² 수묵화 | `assets/CharsInBattle/` 260장 |
 * | 순서 판의 얼굴 띠 | `faces/{장수id}.webp` 240×120 (가장자리 알파) | 같은 원본 — 눈높이는 `tools/face_eyes.json` |
 * | 고유기술 라벨 | `skills/{기술id}.jpg` 배너 | `assets/icons/skills/label/` 40장 |
 * | 고유기술 연출 — 두루마리 | `skills/scroll.webp` 16칸 가로 띠 | `assets/icons/skills/scroll/scroll_anim.webp` |
 * | 고유기술 연출 — 기술 장면 | `skills/action/{기술id}/{1..4}.jpg` | `assets/icons/skills/actionbook/` |
 *
 * **보드 타일은 알파를 가진다 (2026-08-07).** `assets/Chars/`가 배경을 지운 그림으로
 * 교체되어 타일 뒤로 판이 그대로 비친다 — 유닛이 판 위에 서 있는 것처럼 보이고, 진영
 * 칸의 색이 그대로 살아난다. 타일 뒤에 불투명한 판을 깔면 이 효과가 사라지니 주의할 것.
 * 발밑의 풀밭·자갈은 원본이 의도적으로 남긴 것이다(배경이 아니라 캐릭터의 받침).
 *
 * **수묵화도 260명 전부에게 있다 (2026-08-07).** 그전에는 일부만 있었다.
 * 아래 `setOfficerArt`의 물러나기는 그대로 둔다 — 에셋은 리포에 없어서(기획자 방침)
 * 받아 오기 전에는 셋 다 404다. 그림이 없다고 화면이 무너지지는 않아야 한다.
 */

import { combatantById } from '@samchess/data';

/**
 * 그림 파일의 이름 — 대개 장수 id 그대로다. **도적 다섯은 `bandit` 한 벌을 함께 쓴다**(GDD §5.11,
 * 데이터의 `art`). 경로를 만드는 함수는 전부 이것을 지난다 — 한 곳이라도 id를 그대로 쓰면
 * 그 화면에서만 도적 그림이 404다.
 */
export const artKey = (officerId: string): string => combatantById.get(officerId)?.art ?? officerId;

export const portraitUrl = (officerId: string): string => `portraits/${artKey(officerId)}.png`;

/**
 * 이 장수에게 그림이 **있다고 데이터가 말하는가.** 도적(GDD §5.11)은 그림을 기획자가
 * 나중에 주므로 `portrait`가 빈 이름이다 — 그때는 **요청 자체를 안 한다.** 없는 파일을
 * 매 판 요청하면 콘솔이 오류로 차고 스모크가 그 오류를 잡는다. 그림이 들어와 추출기가
 * 이름을 채우면 저절로 다시 불러온다.
 */
export const hasArt = (officerId: string): boolean => (combatantById.get(officerId)?.portrait ?? '') !== '';
export const battleArtUrl = (officerId: string): string => `battle/${artKey(officerId)}.jpg`;
/** 순서 판의 얼굴 띠 — 수묵화를 눈높이 가운데로 2:1로 자른 것 (`tools/build_portraits.py`의 `build_face_strips`, pptx 102쪽) */
export const faceStripUrl = (officerId: string): string => `faces/${artKey(officerId)}.webp`;
export const skillArtUrl = (skillId: string): string => `skills/${skillId}.jpg`;
/** 두루마리 16칸 가로 띠 — 왼쪽부터 1(말린 것)~16(다 편 것) */
export const scrollSheetUrl = 'skills/scroll.webp';
/** 고유기술 연출의 죽간 (2026-12-02) — 다 펼친 죽간 · 흰 종이 · 말린 뭉치. 원본 `assets/icons/skills/scroll/jiandu/` */
export const jianduUrl = {
  mat: 'skills/jiandu-mat.webp',
  paper: 'skills/jiandu-paper.webp',
  roll: 'skills/jiandu-roll.webp',
} as const;
/** 붉은 도장 — 「내 정보」 인장과 같은 그림(`tools/build_ui.py`의 `seal_mine2` → `seal-mine`). 고유기술 연출 3단이 효과 설명 옆에 찍는다 */
export const sealUrl = 'icons/seal-mine.png';
/** 기술 장면 한 칸 — `n`은 1~4 */
export const skillActionUrl = (skillId: string, n: number): string => `skills/action/${skillId}/${n}.jpg`;

/**
 * 전투 액션 시트 — `actions/{장수id}.png`, 110² 다섯 칸(대기·이동·공격·책략·피격)이
 * 가로로 붙어 있다(`tools/build_action_sheets.py`, 전투 화면의 `battle/poses.ts`와
 * 같은 파일을 가리킨다 — 칸 크기·개수의 정본은 거기다). 서 있는 꼬마(`OfficerStand`)가 0번 칸을 쓴다.
 * 메뉴의 움직이는 장수 그림(`OfficerActionArt`)은 2026-11-16부터 18칸 애니메이션 시트(`animSheetHdUrl`)를 쓰고,
 * 그것이 없을 때만 이 다섯 칸 시트의 공격 · 책략 자세로 물러난다.
 */
export const actionSheetUrl = (officerId: string): string => `actions/${artKey(officerId)}.png`;
/**
 * 화면용 큰 시트 — 240² 다섯 칸, 칸 안 자리는 110²와 같다(같은 처리에서 크기만 달리 뽑는다).
 * 110²를 화면에 118px 남짓으로 그리면 2배 화면에서 번져 보여 따로 굽는다(2026-09-24).
 * **전투 판은 안 쓴다** — Phaser의 `frameWidth: 110`이 작은 시트에 묶여 있다.
 */
export const actionSheetHdUrl = (officerId: string): string => `actions-hd/${artKey(officerId)}.webp`;
export const ACTION_FRAME_COUNT = 5;
/**
 * **전투 판의 애니메이션 시트** — 110² 18칸(`tools/build_anim_frames.py`, 2026-11-16). 다섯 자세 사이에 Gemini로 받은
 * 사이 칸이 들어 있고, 아직 안 받은 장수는 다섯 자세를 되풀이한 stub이다. 칸 번호는 `battle/poses.ts`의 `POSE` · `ANIM`.
 * 메뉴는 같은 그림의 큰 것(`animSheetHdUrl`)을 쓴다.
 */
export const animSheetUrl = (officerId: string): string => `anims/${artKey(officerId)}.png`;
/**
 * 메뉴의 애니메이션 시트 — 408 × 360 × 18칸 webp(같은 도구가 함께 굽는다). 칸의 아래 240²가 큰 다섯 칸 시트의 칸과 같은 자리이고
 * 위 120px이 머리 위 여백 · 양옆 84px씩이 옆 여백이다. 장수 그림(`OfficerActionArt` — 상점 뽑기 · 가입 오프닝 · 장수 카드 · 결과)이 쓴다(2026-11-16).
 */
export const animSheetHdUrl = (officerId: string): string => `anims-hd/${artKey(officerId)}.webp`;

/**
 * 화면 장식 그림 (2026-08-14 · `tools/build_frames.py`).
 *
 * | 경로 | 원본 | 쓰는 곳 |
 * |---|---|---|
 * | `ui/chessmap.png` | `assets/icons/map/chessmap.png` | 체스판 아래에 깔리는 지도 (Phaser) |
 * | `ui/backdrop.png` | `assets/icons/map/person.png` (액자 바깥 산수) | 판 위아래 칸(`#top` · `#bottom`) 뒤 배경 — CSS |
 *
 * **둘 다 없어도 화면은 돈다.** 지도가 없으면 판이 예전의 어두운 격자로 물러나고
 * (`BattleScene.drawBoard`), 배경은 CSS에서 그냥 안 그려진다.
 * 배경 그림 경로는 여기와 `style.css` 두 곳에 있다 — CSS가 `url()`을 직접 쓰기 때문이다.
 * (카드 벽보 액자 `ui/card-frame.png`는 전투 UI 개편 8단계에서 걷었다.)
 */
export const BOARD_MAP_URL = 'ui/chessmap.png';
/** 도적떼 전용 판 지도(GDD §5.11) — `assets/farmland-battle/map/`, 판 비율(4:3)로 이미 잘려 있다 (`build_frames.py`) */
export const RAID_MAP_URL = 'ui/raidmap.jpg';
/** 튜토리얼 S급 판의 지도 — `assets/Backgrounds/튜토리얼맵/`에서 `build_frames.py`가 판 비율(4:3)로 굽는다 */
export const tutorialMapUrl = (officer: string): string => `ui/tutorial/${officer}.jpg`;

/**
 * 기본은 수묵화 → 초상화 → 숨김 순으로 물러난다. `primary: 'portrait'`를 주면
 * **순서를 뒤집는다** — 장수 카드(pptx 53쪽)는 「체스 게임에 들어갔을 때 기물로
 * 쓰는 이미지」(`assets/Chars/` → `portraits/{id}.png`, 알파 있는 타일)를 요구해서
 * (2026-08-27 사용자 지정), 수묵화가 있어도 그쪽을 먼저 보여줘야 한다.
 * `onerror`를 갈아 끼우며 한 단계씩 내려가므로 무한 반복이 되지 않는다.
 */
export function setOfficerArt(
  img: HTMLImageElement, officerId: string, primary: 'battle' | 'portrait' = 'battle',
): void {
  if (!hasArt(officerId)) { img.removeAttribute('src'); img.classList.add('no-art'); return; }
  const [first, second] = primary === 'portrait'
    ? [portraitUrl(officerId), battleArtUrl(officerId)]
    : [battleArtUrl(officerId), portraitUrl(officerId)];
  img.onerror = () => {
    img.onerror = () => { img.onerror = null; img.classList.add('no-art'); };
    img.src = second;
  };
  img.src = first;
}
