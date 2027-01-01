// Rules, default settings and keys, and block colors.

// The player can change these from 0 up to most. Times are whole ms.
// Replays from before settings existed use these starts, so changing one needs a new ENGINE_VERSION.
export const SETTINGS = {
  das:     { start: 100,  most: 1000,  name: 'DAS',         unit: 'ms' },
  arr:     { start: 0,    most: 1000,  name: 'ARR',         unit: 'ms per cell' },
  soft:    { start: 0,    most: 1000,  name: 'Soft drop',   unit: 'ms per row' },
  gravity: { start: 1067, most: 10000, name: 'Gravity',     unit: 'ms per row' },
  lock:    { start: 500,  most: 10000, name: 'Lock delay',  unit: 'ms' },
  next:    { start: 6,    most: 6,     name: 'Next pieces', unit: 'shown' },
};
export const KEYS = { left: 'ArrowLeft', right: 'ArrowRight', soft: 'ArrowDown', hard: 'Space', cw: 'ArrowUp', ccw: 'KeyZ', hold: 'KeyC' };

export const COUNTDOWN_MS  = 1000;
export const GOAL_LINES    = 40;
export const ENGINE_VERSION = 1;     // bump if any run would replay differently

// Canvas colors, the same as in style.css.
export const PAGE = '#262624';
export const BOARD = '#1f1e1d';
export const EDGE = '#3b3b39';
export const GRID = '#272625';

// Indexed by piece: I O T S Z J L. A ghost is its piece mixed 30% into the board.
export const COLORS = ['#63b3bf', '#e6cb57', '#9a78c2', '#5da574', '#c0504d', '#5681ba', '#e39355'];
export const GHOSTS = ['#334b4e', '#5b522e', '#44394f', '#324737', '#4f2d2b', '#303c4c', '#5a412e'];
