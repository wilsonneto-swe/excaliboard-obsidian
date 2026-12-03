// The web version's boards (web/boards.ts): their names, the search, the order of the list and how it says when a
// board was last edited.
import { describe, expect, it } from 'vitest';
import {
  NAME_LIMIT,
  byRecent,
  cleanName,
  copyName,
  editedWhen,
  findBoards,
  newBoardId,
  uniqueName,
  type BoardInfo,
} from '../web/boards';

const board = (name: string, updated = 0): BoardInfo => ({
  id: name,
  name,
  created: 0,
  updated,
  thumbnail: null,
  revision: 'r',
});

describe('NAMES', () => {
  it('numbers a name a board has already, whatever the case', () => {
    expect(uniqueName('Untitled board', [])).toBe('Untitled board');
    expect(uniqueName('Untitled board', ['Plan'])).toBe('Untitled board');
    expect(uniqueName('Untitled board', ['untitled BOARD'])).toBe('Untitled board 2');
    expect(uniqueName('Untitled board', ['Untitled board', 'Untitled board 2'])).toBe('Untitled board 3');
    expect(uniqueName('Untitled board', ['Untitled board', 'Untitled board 3'])).toBe('Untitled board 2');
  });

  it('names a copy after its board, and a copy of a copy as another copy', () => {
    expect(copyName('Plan', ['Plan'])).toBe('Plan copy');
    expect(copyName('Plan', ['Plan', 'Plan copy'])).toBe('Plan copy 2');
    expect(copyName('Plan copy', ['Plan', 'Plan copy'])).toBe('Plan copy 2');
    expect(copyName('Plan copy 2', ['Plan', 'Plan copy', 'Plan copy 2'])).toBe('Plan copy 3');
    expect(copyName('Photocopy', ['Photocopy'])).toBe('Photocopy copy');
  });

  it('keeps the names it makes within the limit, and unique as the name field takes them', () => {
    const long = 'x'.repeat(NAME_LIMIT);
    const copy = copyName(long, [long]);
    expect(copy).toBe(`${'x'.repeat(NAME_LIMIT - 5)} copy`);
    expect(cleanName(copy)).toBe(copy);
    const second = copyName(long, [long, copy]);
    expect(second).toBe(`${'x'.repeat(NAME_LIMIT - 7)} copy 2`);
    expect(copyName(copy, [long, copy, second])).toBe(`${'x'.repeat(NAME_LIMIT - 7)} copy 3`);
    expect(uniqueName(long, [long])).toBe(`${'x'.repeat(NAME_LIMIT - 2)} 2`);
    expect(uniqueName('Plan  ', ['Plan'])).toBe('Plan 2'); // no space left before the number
  });

  it('cuts a name between two whole characters, never through an emoji', () => {
    const name = `${'x'.repeat(NAME_LIMIT - 6)}😀`; // 74 letters and an emoji, 2 code units: 76
    const copy = copyName(name, [name]);
    expect(copy).toBe(`${'x'.repeat(NAME_LIMIT - 6)} copy`); // the emoji doesn't fit whole: it goes
    expect(copy.length).toBeLessThanOrEqual(NAME_LIMIT);
    expect(cleanName(`${'y'.repeat(NAME_LIMIT - 1)}👍🏽`)).toBe('y'.repeat(NAME_LIMIT - 1)); // a skin tone stays with its hand
    expect(cleanName(`${'y'.repeat(NAME_LIMIT - 4)}👍🏽`)).toBe(`${'y'.repeat(NAME_LIMIT - 4)}👍🏽`);
  });

  it('names a copy "Untitled board copy" when no whole character of its board\'s name fits', () => {
    const one = `a${'\u0301'.repeat(NAME_LIMIT - 5)}`; // a single character, 76 code units long
    expect(copyName(one, [one])).toBe('Untitled board copy');
    expect(cleanName(copyName(one, [one]))).toBe('Untitled board copy');
  });

  it('cleans a name as typed, and refuses one with nothing left', () => {
    expect(cleanName('  Payments   service \n v2 ')).toBe('Payments service v2');
    expect(cleanName('x'.repeat(NAME_LIMIT + 10))).toHaveLength(NAME_LIMIT);
    expect(cleanName(`${'x'.repeat(NAME_LIMIT - 1)} y`)).toBe('x'.repeat(NAME_LIMIT - 1));
    expect(cleanName('   ')).toBeNull();
    expect(cleanName('')).toBeNull();
  });
});

describe('the list', () => {
  it('finds the boards whose name holds the search, whatever the case', () => {
    const boards = [board('Payments'), board('Checkout flow'), board('Pay later')];
    expect(findBoards(boards, 'pay').map(({ name }) => name)).toEqual(['Payments', 'Pay later']);
    expect(findBoards(boards, '  FLOW ').map(({ name }) => name)).toEqual(['Checkout flow']);
    expect(findBoards(boards, '')).toBe(boards);
    expect(findBoards(boards, 'nothing')).toEqual([]);
  });

  it('shows the most recently edited first, then by name', () => {
    const boards = [board('B', 1), board('C', 3), board('A', 1)];
    expect([...boards].sort(byRecent).map(({ name }) => name)).toEqual(['C', 'A', 'B']);
  });

  it('says when a board was last edited', () => {
    const now = new Date(2026, 2, 12, 15, 0).getTime();
    const ago = (ms: number) => editedWhen(now - ms, now);
    expect(ago(0)).toBe('Edited just now');
    expect(ago(59_000)).toBe('Edited just now');
    expect(ago(5 * 60_000)).toBe('Edited 5 min ago');
    expect(ago(3 * 3_600_000)).toBe('Edited 3 h ago');
    expect(editedWhen(new Date(2026, 2, 11, 23, 0).getTime(), now)).toBe('Edited yesterday');
    expect(editedWhen(new Date(2026, 0, 5, 9, 0).getTime(), now)).toBe('Edited 5 Jan');
    expect(editedWhen(new Date(2025, 11, 24, 9, 0).getTime(), now)).toBe('Edited 24 Dec 2025');
    expect(editedWhen(now + 60_000, now)).toBe('Edited just now'); // a clock set back
  });

  it('says yesterday for the day before on the calendar, across a change of the clocks', () => {
    const zone = process.env['TZ'];
    process.env['TZ'] = 'America/New_York'; // clocks went forward on 8 March 2026
    try {
      const now = new Date(2026, 2, 9, 0, 30).getTime();
      expect(editedWhen(new Date(2026, 2, 8, 22, 0).getTime(), now)).toBe('Edited yesterday');
      expect(editedWhen(new Date(2026, 2, 7, 23, 45).getTime(), now)).toBe('Edited 7 Mar');
    } finally {
      if (zone === undefined) delete process.env['TZ'];
      else process.env['TZ'] = zone;
    }
  });

  it("gives each board an id of Excalidraw's kind", () => {
    expect(newBoardId()).toMatch(/^[\w-]{21}$/);
    expect(newBoardId()).not.toBe(newBoardId());
  });
});
