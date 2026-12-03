/**
 * 수비 방침의 길 미리보기 (2026-12-03 기획자) — 수성전 판 전체를 작게 그리고, 고른 장수가 그 행동 · 길(L · C · R)로
 * **대략 어떻게 갈지**를 선으로 보인다.
 *
 * - 목표: 점령 = 적(남군) 군량고 · 진군 / 암살 = 적 King(5인 기본 자리 — 배치 편집과 같은 `enemyCells`) ·
 *   수성 = 성채 가운데 · 호위 = 아군 King 둘레 5×5
 * - 선: 빈 판에서 기물 걸음으로 가장 짧은 길(`routePreview` — 엔진이 향하는 구역(`routeZones`)을 차례로 지난다). 구역은 옅은 초록 칸
 *   엔진은 한 걸음씩 다시 재고 다른 장수를 비켜 가므로 「대략」이다
 * - 길을 고를 수 있는 행동이면 판의 왼쪽 · 가운데 · 오른쪽 3분의 1을 눌러도 그 길이 골라진다
 *
 * 수성전 판은 돌리지 않는다(성채가 위) — 화면 왼쪽 = 판의 x가 작은 쪽.
 */

import { ESCORT_RADIUS, FORMULA, POLICY_ROUTES, ROUTE_STANCES, SIEGE_CASTLE_CENTER, SIEGE_CASTLE_RADIUS, SIEGE_DEFENDER, routePreview, routeZones, supplyDepotOf } from '@samchess/rules';
import type { DefenseStance, PieceType, PolicyRoute, Vec2 } from '@samchess/rules';
import type { SquadCell } from '@samchess/meta';
import { BOARD_MAP_URL } from '../ui/art.ts';
import { ENEMY_MODE, enemyCells } from './SquadDeployScreen.tsx';
import { t } from '../i18n/index.ts';

const COLS = FORMULA.board.cols;
const ROWS = FORMULA.board.rows;
const SIZE: Vec2 = { x: COLS, y: ROWS };
const ATTACKER = SIEGE_DEFENDER === 'P2' ? 'P1' : 'P2';
const ENEMY = enemyCells(ENEMY_MODE, ATTACKER);
const DEPOT = supplyDepotOf({ boardSize: SIZE, scenario: 'siege' }, ATTACKER);

export function PolicyRouteMap({ cells, piece, stance, route, onRoute }: {
  /** 수비군의 자리(북군) */
  cells: readonly SquadCell[];
  /** 고른 장수의 기물 */
  piece: PieceType;
  stance: DefenseStance;
  route: PolicyRoute;
  /** 판을 눌러 길을 고른다 — 길이 없는 행동이면 안 부른다 */
  onRoute: (r: PolicyRoute) => void;
}): React.JSX.Element {
  const me = cells.find((c) => c.piece === piece);
  const king = cells.find((c) => c.piece === 'King');
  const enemyKing = ENEMY.find((c) => c.piece === 'King');
  const routed = ROUTE_STANCES.includes(stance);
  const goal: Vec2 | null | undefined =
    stance === 'occupy' ? DEPOT
      : stance === 'advance' || stance === 'assassinate' ? enemyKing
        : stance === 'hold' ? SIEGE_CASTLE_CENTER
          : king;
  const path = me && goal ? routePreview(piece, me, goal, stance, route, SIEGE_DEFENDER, SIZE) : [];
  const zones = routeZones(SIZE, SIEGE_DEFENDER, stance, route);
  const line = path.map((p) => `${p.x + 0.5},${p.y + 0.5}`).join(' ');
  const pick = (e: React.PointerEvent<SVGSVGElement>): void => {
    if (!routed) return;
    const r = e.currentTarget.getBoundingClientRect();
    const k = Math.min(2, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * 3)));
    onRoute(POLICY_ROUTES[k]!);
  };
  return (
    <svg className="sqb-mini gpl-map" data-field="routeMap" data-route={routed ? route : undefined} data-steps={path.length}
      viewBox={`0 0 ${COLS} ${ROWS}`} preserveAspectRatio="none" role="img" aria-label={t('gp.route.map')}
      data-routed={routed ? '1' : '0'} onPointerDown={pick}>
      <image href={BOARD_MAP_URL} x={0} y={0} width={COLS} height={ROWS} preserveAspectRatio="none" opacity={0.55} />
      {/* 고른 길이 지나는 구역(2026-12-03 기획자 — 점령 · 진군 · 암살 C는 7~9번째 줄의 셋째 칸들, 암살 L · R은 옆길 둘) */}
      {zones.map((z, i) => <rect key={i} className="mlane" x={z.x0} y={z.y0} width={z.x1 - z.x0 + 1} height={z.y1 - z.y0 + 1} />)}
      <rect className="mfort" x={SIEGE_CASTLE_CENTER.x - SIEGE_CASTLE_RADIUS} y={SIEGE_CASTLE_CENTER.y - SIEGE_CASTLE_RADIUS}
        width={SIEGE_CASTLE_RADIUS * 2 + 1} height={SIEGE_CASTLE_RADIUS * 2 + 1} />
      {stance === 'escort' && king && (
        <rect className="marea" x={king.x - ESCORT_RADIUS} y={king.y - ESCORT_RADIUS} width={ESCORT_RADIUS * 2 + 1} height={ESCORT_RADIUS * 2 + 1} />
      )}
      {DEPOT && <rect className="mdepot enemy" x={DEPOT.x + 0.1} y={DEPOT.y + 0.1} width={0.8} height={0.8} />}
      {ENEMY.map((c) => <rect key={`e-${c.piece}`} className="mpiece enemy" x={c.x - 0.15} y={c.y - 0.15} width={1.3} height={1.3} />)}
      {cells.filter((c) => c.piece !== piece).map((c) => (
        <rect key={`o-${c.piece}`} className="mpiece ours" x={c.x - 0.15} y={c.y - 0.15} width={1.3} height={1.3} />
      ))}
      {path.length > 1 && <polyline className="mpath" points={line} vectorEffect="non-scaling-stroke" />}
      {path.length > 1 && <circle className="mpath-end" cx={path[path.length - 1]!.x + 0.5} cy={path[path.length - 1]!.y + 0.5} r={0.55} />}
      {me && <rect className="mpiece me" x={me.x - 0.3} y={me.y - 0.3} width={1.6} height={1.6} />}
    </svg>
  );
}
