/**
 * BOARDS (the web version only): what a board is, and the small rules about boards that need no storage or page.
 *  - A board is one drawing with a name, kept in the browser (web/board-store.ts) and saved as it changes
 *    (web/boards-model.ts). The list shows the most recently edited first.
 *  - NAMES: a new board is "Untitled board", a copy "<name> copy", each made unique with a number ("Untitled board 2",
 *    "Plan copy 3"), as file managers do. A name is trimmed, its spaces collapsed, and kept to NAME_LIMIT characters;
 *    a name made here is too, its end cut short to leave room for " copy" and the number, so that it stays unique as
 *    the name field takes it.
 */

export interface BoardInfo {
  id: string;
  name: string;
  /** When it was made and last edited, in milliseconds. */
  created: number;
  updated: number;
  /** A small picture of it (a PNG data URL), or null until one is made. */
  thumbnail: string | null;
}

export const NEW_BOARD_NAME = 'Untitled board';
export const NAME_LIMIT = 80;

/** NAMES: `name` and `suffix`, cut short to NAME_LIMIT characters at the end of `name`. */
const fitted = (name: string, suffix: string): string => `${name.slice(0, NAME_LIMIT - suffix.length).trimEnd()}${suffix}`;

/** NAMES: `name`, or `name 2`, `name 3`... whichever no board has yet, whatever the case; `suffix` goes before the number. */
export function uniqueName(name: string, taken: readonly string[], suffix = ''): string {
  const names = new Set(taken.map((other) => other.toLowerCase()));
  for (let n = 1; ; n++) {
    const candidate = fitted(name, n === 1 ? suffix : `${suffix} ${n}`);
    if (!names.has(candidate.toLowerCase())) return candidate;
  }
}

/** NAMES: the name of a copy: "Plan copy", then "Plan copy 2", and a copy of "Plan copy" is "Plan copy 2" too. */
export function copyName(name: string, taken: readonly string[]): string {
  return uniqueName(name.replace(/ copy( \d+)?$/, ''), taken, ' copy');
}

/** NAMES: a name as typed, cleaned up, or null when nothing is left of it. */
export function cleanName(typed: string): string | null {
  const name = typed.replace(/\s+/g, ' ').trim().slice(0, NAME_LIMIT).trim();
  return name || null;
}

/** The boards whose name holds `query`, whatever the case; all of them for an empty query. */
export function findBoards(boards: readonly BoardInfo[], query: string): readonly BoardInfo[] {
  const wanted = query.trim().toLowerCase();
  return wanted ? boards.filter((board) => board.name.toLowerCase().includes(wanted)) : boards;
}

/** Most recently edited first. */
export const byRecent = (a: BoardInfo, b: BoardInfo): number => b.updated - a.updated || a.name.localeCompare(b.name);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** When a board was last edited, as the list says it: "Edited just now", "Edited 5 min ago", "Edited 12 Mar". */
export function editedWhen(updated: number, now: number): string {
  const ago = Math.max(0, now - updated);
  if (ago < MINUTE) return 'Edited just now';
  if (ago < HOUR) return `Edited ${Math.floor(ago / MINUTE)} min ago`;
  const [then, today] = [new Date(updated), new Date(now)];
  const sameDay = then.toDateString() === today.toDateString();
  if (sameDay) return `Edited ${Math.floor(ago / HOUR)} h ago`;
  const yesterday = new Date(now - DAY).toDateString() === then.toDateString();
  if (yesterday) return 'Edited yesterday';
  const sameYear = then.getFullYear() === today.getFullYear();
  const date = then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
  return `Edited ${date}`;
}

/** A new board's id: 21 random letters, digits, _ and -, as Excalidraw's ids are. */
export function newBoardId(random: () => number = Math.random): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  return Array.from({ length: 21 }, () => chars[Math.floor(random() * chars.length)]).join('');
}
