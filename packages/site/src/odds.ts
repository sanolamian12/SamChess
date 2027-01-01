/** 모집 배열을 세어 장수마다의 카드 수를 낸다. 모집 확률의 글이 사실로 두는 것이 바뀌면 만들기를 멈춘다. */
import { ECONOMY, OFFICERS } from '@samchess/data';
import { gachaDeckBase, GACHA_GRADES, SURPLUS_GRADES } from '@samchess/meta';

const count = new Map<string, number>();
for (const id of gachaDeckBase()) count.set(id, (count.get(id) ?? 0) + 1);

export const pool = OFFICERS.filter((o) => count.has(o.id));
export const total = gachaDeckBase().length;
/** 장수 한 명의 카드 수 — 모두 같다 */
export const slots = total / pool.length;

// 글: 「모두 같은 확률 · C와 D는 없다 · E는 헌제 한 명 · 잉여 카드 모집은 세 등급」
if ([...count.values()].some((n) => n !== slots)) throw new Error('장수마다 카드 수가 다르다 — 모집 확률 글을 고친다');
if (GACHA_GRADES.join() !== 'E,S,A,B' || pool.filter((o) => o.grade === 'E').length !== 1) throw new Error('모집 등급이 바뀌었다 — 모집 확률 글을 고친다');
if (Object.keys(ECONOMY.surplusExchange).length !== SURPLUS_GRADES.length) throw new Error('잉여 카드 모집이 바뀌었다 — 모집 확률 글을 고친다');

/** 첫 카드로 나올 확률 */
export const pct = (cards: number, digits: number): string => `${((cards / total) * 100).toFixed(digits)}%`;
