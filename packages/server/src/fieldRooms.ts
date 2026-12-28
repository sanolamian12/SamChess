/** 중원의 방(비무대 · 영웅결집) 어디든 앉아 있는가 — 한 사람은 한 방에만 있는다. 방 종류마다 제 물음을 하나씩 건다 (2026-12-28) */
export const fieldHolders: ((uid: string) => boolean)[] = [];
export const inFieldRoom = (uid: string): boolean => fieldHolders.some((has) => has(uid));
