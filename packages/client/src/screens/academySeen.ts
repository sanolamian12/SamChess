/**
 * 태학 연구 완료 알림 (2026-12-13 기획자 — 대장간과 같은 걸음: `forgeSeen.ts`).
 *
 * - **축하를 봤나**는 서버가 쥔다(`academy.notice`). `POST /academy/ack`가 비운다. 축하는 **태학 안에서만** 뜬다(`AcademyScreen`).
 * - **불렀나** — 끝났는데 아직 태학에 안 온 연구를, 태학 밖의 화면에서 학사가 오른쪽 아래로 나와
 *   「태학으로 와 주세요」라고 **한 번** 부른다. 화면 편의값이라 `localStorage`에 둔다(못 읽으면 한 번 더 부를 뿐).
 *
 * 「불렀다」의 열쇠는 그 연구의 **레벨 + 끝난 시각**이다 — 계정과 상관없이 브라우저에 남는 값이라 레벨만 적으면
 * 시험 계정에서 본 「Lv1 연구」가 새 계정의 Lv1 부름을 건너뛴다(`forgeSeen.ts`와 같은 까닭).
 */
import type { PlayerProfile } from '@samchess/meta';

const CALLED_KEY = 'samchess.academy.called';

function load(): Set<string> {
  try {
    const raw = window.localStorage.getItem(CALLED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}
function save(ids: Set<string>): void {
  try {
    window.localStorage.setItem(CALLED_KEY, JSON.stringify([...ids]));
  } catch {
    /* 못 쓰면 다음에도 다시 부를 뿐 — 판정에 안 쓰는 값이다 */
  }
}

/** 축하를 아직 못 본 연구가 있나 — 메인의 [태학 · 연구 완료] 단추(`App.tsx`) */
export const hasUnseenResearch = (profile: PlayerProfile): boolean => (profile.academy?.notice?.length ?? 0) > 0;

/** 축하를 기다리는 연구의 열쇠들 — `lv{L}@{끝난 시각}` */
function unseenKeys(profile: PlayerProfile): string[] {
  const notice = new Set(profile.academy?.notice ?? []);
  return (profile.academy?.done ?? []).filter((d) => notice.has(d.tactic)).map((d) => `lv${d.level}@${d.doneAt}`);
}

/** 불러야 할 연구 — 아직 축하를 못 봤고, 부른 적도 없는 것 */
export function academyCallKeys(profile: PlayerProfile): string[] {
  const called = load();
  return unseenKeys(profile).filter((k) => !called.has(k));
}

/** 불렀다 — 말풍선이 펴진 순간 적는다 */
export function markAcademyCalled(keys: string[]): void {
  const called = load();
  keys.forEach((k) => called.add(k));
  save(called);
}
