/**
 * 랭킹 API 클라이언트 — 전투 · 도시화 · 컬렉션 세 분야(2026-11-20).
 * 점수는 화면이 제 프로필로 바로 낼 수 있지만(`@samchess/meta`의 `battleRankRow` · `cityRankRow` · `collectionPoints`),
 * **몇 등인가**는 전체를 모아야 알 수 있어 서버에 묻는다.
 */
import type {
  BattleRankRow, CityRankRow, CollectionRankRow, MyRanks, RankBoard, Ranked,
} from '@samchess/meta';
import { authedFetch } from './storage.ts';

/**
 * 한 건물에 한 번 (2026-12-09 기획자) — 대자보에 들어오는 순간 순위를 한 번 받아 오고, 그 안(랭킹 메뉴 · 세 분야 표 · 컬렉션)을
 * 오가는 동안은 다시 부르지 않는다. 실시간으로 안 바뀌어도 된다. 건물을 벗어나면(메인으로) 비운다 — 다시 들어오면 새로 받는다.
 * 건물은 `App`의 `sayVisitOf(screen)`이 정하고(말풍선 「한 건물에 한 번」과 같은 열쇠) 그리는 자리마다 `setRankingVisit`으로 알린다.
 * 검색(`q`)은 담지 않는다 — 그때그때 묻는 글자다. 실패한 요청은 담지 않는다(다음 화면이 다시 묻는다).
 */
let visit: string | null = null;
const pending = new Map<string, Promise<unknown>>();
const settled = new Map<string, unknown>();

export function setRankingVisit(next: string): void {
  if (next === visit) return;
  visit = next;
  pending.clear();
  settled.clear();
}

function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = pending.get(key);
  if (hit) return hit as Promise<T>;
  const at = visit;
  const p = load().then(
    (v) => { if (visit === at) settled.set(key, v); return v; },
    (e: unknown) => { if (pending.get(key) === p) pending.delete(key); throw e; },
  );
  pending.set(key, p);
  return p;
}

/** 이번 건물에서 이미 받아 둔 값 — 있으면 화면이 로딩 없이 곧장 그린다 */
function peek<T>(key: string): T | undefined { return settled.get(key) as T | undefined; }
export const peekMyRanks = (): MyRanks | undefined => peek('mine');
export const peekRanking = <B extends RankBoard>(board: B): RankingAnswer<B> | undefined => peek(`board:${board}`);
export const peekCollectionRanking = (points: number): CollectionRanking | undefined => peek(`collection:${points}`);

/** 분야마다 줄의 모양 */
export interface BoardRows {
  battle: Ranked<BattleRankRow>;
  city: Ranked<CityRankRow>;
  collection: CollectionRankRow;
}

export interface RankingAnswer<B extends RankBoard> {
  /** 검색이 없으면 1~10위, 있으면 이름에 그 글자가 든 도시들(그 도시의 등수 그대로, 열 줄까지) */
  rows: BoardRows[B][];
  /** 내 줄 — 그 분야 줄에 안 서면 `null` */
  mine: BoardRows[B] | null;
}

/** 한 분야의 1~10위(또는 검색) + 내 줄 — `GET /ranking`. 실패하면 던진다 */
export function fetchRanking<B extends RankBoard>(board: B, q?: string): Promise<RankingAnswer<B>> {
  if (!q?.trim()) return cached(`board:${board}`, () => loadRanking(board));
  return loadRanking(board, q);
}

async function loadRanking<B extends RankBoard>(board: B, q?: string): Promise<RankingAnswer<B>> {
  const query = new URLSearchParams({ board });
  if (q?.trim()) query.set('q', q.trim());
  const res = await authedFetch(`/ranking?${query.toString()}`);
  if (!res.ok) throw new Error(`GET /ranking → ${res.status}`);
  return (await res.json()) as RankingAnswer<B>;
}

/** 세 분야의 내 순위 · 점수 — `GET /ranking/mine` (랭킹 메뉴 · 대자보의 위 판). 실패하면 던진다 */
export function fetchMyRanks(): Promise<MyRanks> {
  return cached('mine', loadMyRanks);
}

async function loadMyRanks(): Promise<MyRanks> {
  const res = await authedFetch('/ranking/mine');
  if (!res.ok) throw new Error(`GET /ranking/mine → ${res.status}`);
  return ((await res.json()) as { ranks: MyRanks }).ranks;
}

export interface CollectionRanking { top: CollectionRankRow[]; mine: CollectionRankRow | null }

/**
 * 컬렉션 순위 1~10등 + 내 순위 — `GET /ranking/collection` (2026-10-13). 컬렉션 화면의 상단 판 「순위」와
 * [랭킹 보기] 팝업이 이 한 번으로 함께 찬다. 실패하면 던진다 — 화면은 순위를 「—위」로 두고 팝업에 사정을 적는다.
 * 담는 열쇠에 내 점수를 넣는다 — 칸을 채워 점수가 바뀌면 같은 건물 안에서도 다시 묻는다.
 */
export function fetchCollectionRanking(points: number): Promise<CollectionRanking> {
  return cached(`collection:${points}`, loadCollectionRanking);
}

async function loadCollectionRanking(): Promise<CollectionRanking> {
  const res = await authedFetch('/ranking/collection');
  if (!res.ok) throw new Error(`GET /ranking/collection → ${res.status}`);
  return (await res.json()) as CollectionRanking;
}
