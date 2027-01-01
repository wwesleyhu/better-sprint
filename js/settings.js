// The player's settings and keys. Pure.

import { KEYS, SETTINGS } from './config.js';

const fill = (table, value) => Object.fromEntries(Object.keys(table).map((name) => [name, value(name)]));

export const DEFAULTS = fill(SETTINGS, (name) => SETTINGS[name].start);

export const isSetting = (name, value) => Number.isInteger(value) && value >= 0 && value <= SETTINGS[name].most;

/** Typed text as a whole number in range, or null. */
export function parseSetting(name, text) {
  const value = Math.round(text.trim() === '' ? NaN : Number(text));
  return Number.isNaN(value) ? null : Math.min(Math.max(value, 0), SETTINGS[name].most);
}

/** Saved settings, with the default for any that are missing or damaged. */
export const readSettings = (saved) => fill(SETTINGS, (name) => (isSetting(name, saved?.[name]) ? saved[name] : DEFAULTS[name]));

/** Esc always pauses, and macOS hides key releases while Cmd is down. */
export const canBind = (code) => typeof code === 'string' && code !== '' && !/^(Escape|Meta|OS)/.test(code);

/** Saved keys, or the defaults unless every action has its own key. */
export function readKeys(saved) {
  const keys = fill(KEYS, (action) => saved?.[action]);
  const codes = Object.values(keys);
  return codes.every(canBind) && new Set(codes).size === codes.length ? keys : KEYS;
}

/** Gives an action a key. If another action had it, the two swap. */
export const bind = (keys, action, code) => fill(keys, (name) => (
  name === action ? code : keys[name] === code ? keys[action] : keys[name]));

const NAMES = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[',
  BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: '’', Comma: ',', Period: '.', Slash: '/',
};
/** "KeyZ" is "Z" and "ShiftLeft" is "Left Shift". shortcut: US key labels, use getLayoutMap() if other layouts matter. */
export const keyName = (code) => NAMES[code] ?? code
  .replace(/^(Key|Digit)(?=.$)/, '')
  .replace(/^(Shift|Control|Alt)(Left|Right)$/, '$2 $1')
  .replace(/^Numpad/, 'Numpad ');
