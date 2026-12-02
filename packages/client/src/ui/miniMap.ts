/**
 * 미니맵 — 아래 칸 오른쪽(1/4) 위 (전투 화면 개편 2 · 5단계, 2026-12-02 기획자 · `docs/전투UI개편2/설계.md`)
 *
 * ```
 * ┌───────────────┐
 * │ ·   ●     ·   │   ← 판 전체 — 장수는 점(아군 녹청 · 적군 구리, 지금 차례는 금빛 테)
 * │   ┌─────┐     │   ← 지금 화면이 비추는 자리(흰 테)
 * │   └─────┘ ●   │
 * └───────────────┘
 *  [자동 포커싱]
 * ```
 *
 * 판을 확대해 보는 동안 「지금 어디를 보고 있나 · 다른 장수들은 어디 있나」를 잃지 않게 한다.
 * **누르면 그 자리로 화면을 옮긴다** — 손으로 판을 끈 것과 같아서 자동 포커싱이 꺼진다(`onPick`, 씬이 정한다).
 * 좌표는 월드(판 픽셀) 그대로 받는다 — 판을 돌려 그리는 북군 화면(`BoardDims.flip`)도 씬이 이미 돌린 자리를 넘긴다.
 */

export interface MiniUnit { x: number; y: number; mine: boolean; active: boolean }
export interface MiniView { x: number; y: number; w: number; h: number }

const COLOR = {
  board: '#e9dfc9', edge: '#5b4630', grid: 'rgba(90, 70, 40, .18)',
  mine: '#2f8f82', foe: '#b5612e', active: '#ffd54a', view: '#ffffff',
} as const;

export class MiniMap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private last = '';
  private world = { w: 1, h: 1 };

  constructor(root: HTMLElement, private readonly onPick: (worldX: number, worldY: number) => void) {
    root.replaceChildren();
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'mm-canvas';
    this.ctx = this.canvas.getContext('2d')!;
    root.append(this.canvas);
    this.canvas.addEventListener('pointerdown', (e) => {
      const r = this.canvas.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      this.onPick(((e.clientX - r.left) / r.width) * this.world.w, ((e.clientY - r.top) / r.height) * this.world.h);
    });
  }

  /** 매 프레임 — 바뀐 것이 없으면 안 그린다 */
  draw(board: { w: number; h: number; cols: number; rows: number }, units: readonly MiniUnit[], view: MiniView): void {
    this.world = { w: board.w, h: board.h };
    const css = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(css.width * dpr));
    const H = Math.max(1, Math.round(css.height * dpr));
    const key = `${W}x${H}|${units.map((u) => `${u.x | 0},${u.y | 0},${+u.mine},${+u.active}`).join(';')}`
      + `|${view.x | 0},${view.y | 0},${view.w | 0},${view.h | 0}`;
    if (key === this.last) return;
    this.last = key;
    if (this.canvas.width !== W) this.canvas.width = W;
    if (this.canvas.height !== H) this.canvas.height = H;

    const g = this.ctx;
    const sx = W / board.w;
    const sy = H / board.h;
    g.clearRect(0, 0, W, H);
    g.fillStyle = COLOR.board;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = COLOR.grid;
    g.lineWidth = 1;
    g.beginPath();
    for (let c = 1; c < board.cols; c++) { const x = Math.round((c * W) / board.cols) + .5; g.moveTo(x, 0); g.lineTo(x, H); }
    for (let r = 1; r < board.rows; r++) { const y = Math.round((r * H) / board.rows) + .5; g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();

    const rad = Math.max(2.5 * dpr, Math.min(W / board.cols, H / board.rows) * .38);
    for (const u of units) {
      g.beginPath();
      g.arc(u.x * sx, u.y * sy, rad, 0, Math.PI * 2);
      g.fillStyle = u.mine ? COLOR.mine : COLOR.foe;
      g.fill();
      if (u.active) { g.lineWidth = 2 * dpr; g.strokeStyle = COLOR.active; g.stroke(); }
    }

    // 지금 화면 — 판 밖 여유(`EDGE_PAD`)까지 비추면 미니맵 끝에서 잘린다
    g.lineWidth = 1.5 * dpr;
    g.strokeStyle = COLOR.view;
    g.shadowColor = '#000a';
    g.shadowBlur = 2 * dpr;
    g.strokeRect(view.x * sx, view.y * sy, view.w * sx, view.h * sy);
    g.shadowBlur = 0;
    g.lineWidth = 2 * dpr;
    g.strokeStyle = COLOR.edge;
    g.strokeRect(0, 0, W, H);
  }
}
