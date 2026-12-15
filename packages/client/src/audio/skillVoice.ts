/**
 * 고유기술 성우 대사 — 시전 순간부터 튼다.
 *
 * 원본은 `assets/Audio/Specialskills/{KR,EN,JP,CA,PT}/`이고 `tools/build_audio.py`가
 * 고유기술 데이터(`uniqueSkills.json`)의 이름과 대조해 `public/skillvoice/{기술id}.{더빙}.{확장자}`로
 * 옮긴다. 어느 더빙을 틀지는 이 파일이 아니라 `i18n`의 `currentDubLang()`이 정한다 —
 * 텍스트 언어 열 가지를 더빙 다섯으로 묶는 자동 매칭에, 환경설정에서 사람이 직접
 * 고른 값이 있으면 그 값이 덮어쓴다.
 *
 * **지금은 40종 중 18종만 녹음돼 있다.** 없으면(404) `ui/art.ts`의 `setOfficerArt`가
 * 그림 없이도 화면이 안 죽게 물러나는 것과 같은 결로 조용히 넘어간다 — 나머지
 * 22종이 채워질 때 이 파일은 손댈 일이 없다.
 *
 * **원본에 확장자가 섞여 있다** — 대부분 `.mp3`인데 `용호상박`의 JP·PT 더빙만
 * `.wav`다(기획자 자산을 다시 인코딩하지 않고 그대로 옮긴 결과). 그래서 `.mp3`를
 * 먼저 시도하고 실패하면 `.wav`로 한 번 더 시도한다.
 */

import { playSound, preloadSounds, soundExists } from './soundBank.ts';
import type { Sound } from './soundBank.ts';
import { volumeScale } from './volume.ts';
import { currentDubLang } from '../i18n/index.ts';

/** 지금 나오는 대사 — 장수 일람의 미리보기를 중간에 닫으면 함께 끊는다(`stopSkillVoice`) */
let playing: Sound | null = null;

function tryPlay(src: string, onFail?: () => void): void {
  const el: Sound = playSound(src, { volume: volumeScale('fx'), onMissing: () => { if (playing === el) onFail?.(); } });
  playing = el;
}

/** 시전하기 전에 받아 둔다 — 배치하는 동안 출전 장수의 것(`battleVoices.ts`) */
export async function preloadSkillVoices(skillIds: readonly string[]): Promise<void> {
  const dub = currentDubLang();
  await preloadSounds(skillIds.map((id) => `skillvoice/${id}.${dub}.mp3`), { first: true });
  for (const id of skillIds) if (!await soundExists(`skillvoice/${id}.${dub}.mp3`)) await preloadSounds([`skillvoice/${id}.${dub}.wav`], { first: true });
}

/** 고유기술 `skillId`가 시전된 순간 부른다. */
export function playSkillVoice(skillId: string): void {
  if (volumeScale('fx') === 0) return;
  const dub = currentDubLang();
  tryPlay(`skillvoice/${skillId}.${dub}.mp3`, () => {
    tryPlay(`skillvoice/${skillId}.${dub}.wav`);
  });
}

/**
 * 나오는 대사를 끊는다. 전투는 연출을 못 건너뛰어 안 부른다 — 장수 일람의
 * [발동 영상 보기]를 눌러 닫았는데 대사만 이어지면 「안 닫혔다」로 읽힌다.
 */
export function stopSkillVoice(): void {
  playing?.pause();
  playing = null;
}
