// Every setting and block color. Changing one means editing this file.

export const DAS_MS        = 100;
export const ARR_MS        = 0;      // straight to the wall
export const SOFT_DROP     = 20;     // 20G: straight to the floor, no lock
export const LOCK_MS       = 500;
export const GRAVITY_MS    = 1067;   // per row
export const COUNTDOWN_MS  = 1000;   // tune between 500 and 1500
export const NEXT_COUNT    = 6;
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
