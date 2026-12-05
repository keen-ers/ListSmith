import type { Track } from './db';

// Holiday albums: matched on the album title (strong signal) or on well-known holiday song titles.
const HOLIDAY_ALBUM = /christmas|x-?mas|holiday|\bnoel\b|navidad|hanukkah|chanukah|winter wonderland|merry|mistletoe|sleigh/i;
const HOLIDAY_SONG = new RegExp([
  'christmas', 'x-?mas', 'santa', 'sleigh', 'jingle bell', 'mistletoe', 'silent night', 'holy night', 'little drummer',
  'rudolph', 'reindeer', 'navidad', 'winter wonderland', 'let it snow', 'deck the hall', 'hark the', 'joy to the world',
  'o come all', 'away in a manger', 'auld lang syne', 'frosty', 'first noel', 'god rest ye', 'we three kings',
  'o little town', 'angels we have heard', 'feliz', 'happy holidays', 'holly jolly', 'blue christmas',
].join('|'), 'i');

export const isHoliday = (t: Track) => HOLIDAY_ALBUM.test(t.albumName) || HOLIDAY_SONG.test(t.name);

export type HolidayMode = 'skip' | 'include' | 'only';
