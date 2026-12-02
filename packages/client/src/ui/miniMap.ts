/**
 * 미니맵 — 판 안 오른쪽 위, 그 밑에 자동 포커싱 (전투 화면 개편 2, 2026-12-02 기획자 — 2차에 아래 칸에서 판 안으로 옮겼다)
 *
 * ```
 * ┌─ 붉은 옻칠 테 ──┐
 * │ ▪   ▪     ▪   │   ← 판 전체(지도 그림) — 장수는 네모(아군 쪽빛 · 적군 붉은빛, 지금 차례는 금빛 테)
 * │   ┌─────┐     │   ← 지금 화면이 비추는 자리(금빛 창)
 * │   └─────┘ ▪   │
 * └───────────────┘
 *  [🔍 켬]
 * ```
 *
 * **배치 화면의 미니맵(`SquadDeployScreen`의 `.sqb-mini`)과 같은 꼴이다** — SVG 한 장에 칸 단위 좌표(viewBox = 열 × 행),
 * 지도 그림을 흐리게 깔고 기물 네모 · 보는 창을 얹는다. 판은 붉은 옻칠 대사 판(`dialog-line.png`) 테.
 * **누르거나 끌면 그 자리로 화면을 옮긴다** — 손으로 판을 끈 것과 같아서 자동 포커싱이 꺼진다(`onPick`, 씬이 정한다).
 * 장수 좌표는 월드(판 픽셀) 그대로 받는다 — 판을 돌려 그리는 북군 화면(`BoardDims.flip`)도 씬이 이미 돌린 자리를 넘긴다.
 */

export interface MiniUnit { x: number; y: number; mine: boolean; active: boolean }
export interface MiniView { x: number; y: number; w: number; h: number }

const SVG = 'http://www.w3.org/2000/svg';

export class MiniMap {
  private readonly svg: SVGSVGElement;
  private readonly map: SVGImageElement;
  private readonly pieces: SVGGElement;
  private readonly win: SVGRectElement;
  private last = '';
  private world = { w: 1, h: 1, cols: 1, rows: 1 };

  constructor(root: HTMLElement, private readonly onPick: (worldX: number, worldY: number) => void, mapUrl: string) {
    root.replaceChildren();
    this.svg = document.createElementNS(SVG, 'svg');
    this.svg.setAttribute('class', 'bmini-svg');
    this.svg.setAttribute('preserveAspectRatio', 'none');
    this.svg.dataset.field = 'minimap';
    this.map = document.createElementNS(SVG, 'image');
    this.map.setAttribute('href', mapUrl);
    this.map.setAttribute('preserveAspectRatio', 'none');
    this.map.setAttribute('opacity', '0.55');
    this.pieces = document.createElementNS(SVG, 'g');
    this.win = document.createElementNS(SVG, 'rect');
    this.win.setAttribute('class', 'mwin');
    this.win.setAttribute('vector-effect', 'non-scaling-stroke');
    this.svg.append(this.map, this.pieces, this.win);
    root.append(this.svg);
    const aim = (e: PointerEvent): void => {
      const r = this.svg.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      this.onPick(((e.clientX - r.left) / r.width) * this.world.w, ((e.clientY - r.top) / r.height) * this.world.h);
    };
    this.svg.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.svg.setPointerCapture(e.pointerId); aim(e); });
    this.svg.addEventListener('pointermove', (e) => { if (this.svg.hasPointerCapture(e.pointerId)) aim(e); });
  }

  /** 매 프레임 — 바뀐 것이 없으면 안 그린다 */
  draw(board: { w: number; h: number; cols: number; rows: number }, units: readonly MiniUnit[], view: MiniView): void {
    const cw = board.w / board.cols;
    const ch = board.h / board.rows;
    const key = `${board.cols}x${board.rows}|${units.map((u) => `${(u.x / cw).toFixed(2)},${(u.y / ch).toFixed(2)},${+u.mine},${+u.active}`).join(';')}`
      + `|${(view.x / cw).toFixed(2)},${(view.y / ch).toFixed(2)},${(view.w / cw).toFixed(2)},${(view.h / ch).toFixed(2)}`;
    if (key === this.last) return;
    this.last = key;
    if (this.world.cols !== board.cols || this.world.rows !== board.rows) {
      this.svg.setAttribute('viewBox', `0 0 ${board.cols} ${board.rows}`);
      this.map.setAttribute('width', String(board.cols));
      this.map.setAttribute('height', String(board.rows));
      // 상자 비율 = 판 비율 — 칸이 세로로 길어(96 × 120) 열 : 행이 아니라 월드 폭 : 높이다
      (this.svg.parentElement as HTMLElement | null)?.style.setProperty('--bmini-ratio', `${board.w} / ${board.h}`);
    }
    this.world = { w: board.w, h: board.h, cols: board.cols, rows: board.rows };

    // 장수 — 칸 하나보다 조금 큰 네모(배치 미니맵과 같은 1.3칸). 지금 차례는 맨 위에
    const rects = [...units].sort((a, b) => +a.active - +b.active).map((u) => {
      const r = document.createElementNS(SVG, 'rect');
      r.setAttribute('class', `mpiece ${u.mine ? 'ours' : 'enemy'}${u.active ? ' active' : ''}`);
      r.setAttribute('x', (u.x / cw - 0.65).toFixed(2));
      r.setAttribute('y', (u.y / ch - 0.65).toFixed(2));
      r.setAttribute('width', '1.3');
      r.setAttribute('height', '1.3');
      return r;
    });
    this.pieces.replaceChildren(...rects);
    this.win.setAttribute('x', (view.x / cw).toFixed(2));
    this.win.setAttribute('y', (view.y / ch).toFixed(2));
    this.win.setAttribute('width', (view.w / cw).toFixed(2));
    this.win.setAttribute('height', (view.h / ch).toFixed(2));
  }
}
