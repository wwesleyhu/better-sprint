// Game canvases and the times chart.

import { BOARD, COLORS, EDGE, GHOSTS, GRID, NEXT_COUNT, PAGE } from './config.js';
import { HEIGHT, HIDDEN, SHAPES, WIDTH, fits } from './engine.js';
import { formatTime } from './stats.js';

const MOST = 32; // px per cell
const COLUMNS = 24; // hold, board and next, with gaps
const ROWS = HEIGHT + HIDDEN; // as much space below the board as above it, so the 20 visible rows are centered
const [board, hold, next] = ['board', 'hold', 'next'].map((id) => (
  document.getElementById(id).getContext('2d', { alpha: false })));
let cell, small; // in whole device pixels. Hold and next are small.

/** Fits the game to the window. */
export function resize() {
  const ratio = devicePixelRatio;
  cell = Math.max(8, Math.floor(ratio * Math.min(MOST, (innerHeight - 24) / ROWS, innerWidth / COLUMNS)));
  small = Math.floor(cell * 0.85);
  const size = ({ canvas }, width, height) => {
    Object.assign(canvas, { width, height });
    canvas.style.width = `${width / ratio}px`;
  };
  size(board, cell * WIDTH, cell * HEIGHT);
  size(hold, small * 4, small * 2);
  size(next, small * 4, small * (NEXT_COUNT * 3 - 1));
  const { style } = document.getElementById('game');
  const middle = (space, cells) => `${Math.round((space * ratio - cell * cells) / 2) / ratio}px`;
  style.setProperty('--cell', `${cell / ratio}px`);
  style.left = middle(innerWidth, COLUMNS);
  style.top = middle(innerHeight, ROWS);
}

function fill(ctx, color, x, y, width, height) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width, height);
}

function drawPiece(ctx, size, type, rot, x, y, color = COLORS[type]) {
  const cells = SHAPES[type][rot];
  for (let i = 0; i < 8; i += 2) fill(ctx, color, (x + cells[i]) * size, (y + cells[i + 1]) * size, size, size);
}

/** Draws the board, its grid and top edge, and the rows above in the page color. */
export function drawBoard({ board: grid, piece: { type, rot, x, y }, over }, withPiece) {
  fill(board, PAGE, 0, 0, cell * WIDTH, cell * HIDDEN);
  fill(board, EDGE, 0, cell * HIDDEN - devicePixelRatio, cell * WIDTH, cell);
  fill(board, BOARD, 0, cell * HIDDEN, cell * WIDTH, cell * (HEIGHT - HIDDEN));
  const line = Math.round(devicePixelRatio) || 1;
  for (let col = 1; col < WIDTH; col++) fill(board, GRID, col * cell, cell * HIDDEN, line, cell * (HEIGHT - HIDDEN));
  for (let row = HIDDEN + 1; row < HEIGHT; row++) fill(board, GRID, 0, row * cell, cell * WIDTH, line);
  grid.forEach((v, i) => {
    if (v) fill(board, COLORS[v - 1], (i % WIDTH) * cell, Math.floor(i / WIDTH) * cell, cell, cell);
  });
  if (!withPiece || over === 'finished') return; // the last piece is already part of the board
  let floor = y;
  while (fits(grid, type, rot, x, floor + 1)) floor++;
  drawPiece(board, cell, type, rot, x, floor, GHOSTS[type]);
  drawPiece(board, cell, type, rot, x, y);
}

function drawList(ctx, types) {
  fill(ctx, PAGE, 0, 0, ctx.canvas.width, ctx.canvas.height);
  types.forEach((type, i) => drawPiece(ctx, small, type, 0, 0, i * 3 - (type ? 0 : 1))); // I has an empty top row
}
export const drawHold = (type) => drawList(hold, type < 0 ? [] : [type]);
export const drawNext = (types) => drawList(next, types.slice(0, NEXT_COUNT));

const STEPS = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000, 120000];
const [W, H, LEFT] = [680, 220, 44];

/** SVG of at least two points from stats.trend(): dots, 10-run average and PB. */
export function trendChart(points) {
  const times = points.map((p) => p.ms).sort((a, b) => a - b);
  // The slowest 2% sit on the top edge, so they don't flatten the rest.
  const low = points.at(-1).pb;
  const high = Math.max(times[Math.ceil(times.length * 0.98) - 1], low + 200);
  const step = STEPS.find((s) => (high - low) / s <= 5) ?? high;
  const from = Math.floor(low / step) * step;
  const to = Math.ceil(high / step) * step;
  const x = (i) => (LEFT + i * (W - LEFT - 4) / (points.length - 1)).toFixed(1);
  const y = (ms) => (H - 8 - (Math.min(ms, to) - from) / (to - from) * (H - 16)).toFixed(1);

  let grid = '', dots = '', average = '', pb = '';
  for (let ms = from; ms <= to; ms += step) {
    grid += `<path class="grid" d="M${LEFT} ${y(ms)}H${W}"/><text x="${LEFT - 8}" y="${+y(ms) + 4}" text-anchor="end">${formatTime(ms).slice(0, step < 1000 ? -1 : -3)}</text>`;
  }
  points.forEach((p, i) => {
    dots += `M${x(i)} ${y(p.ms)}h0`;
    if (p.average) average += `${average ? 'L' : 'M'}${x(i)} ${y(p.average)}`;
    pb += `${i ? `H${x(i)}V` : `M${LEFT} `}${y(p.pb)}`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Times, 10-run average and PB">${grid}
<path class="dots" d="${dots}"/><path class="best" d="${pb}"/><path d="${average}"/></svg>`;
}
