import type { Track } from './db';

// Holiday albums: matched on the album title (strong signal) or on well-known holiday song titles.
const HOLIDAY_ALBUM = /christmas|x-?mas|holiday|\bnoel\b|navidad|hanukkah|chanukah|winter wonderland|merry|mistletoe|sleigh/i;
const HOLIDAY_SONG = new RegExp([
  // general
  'christmas', 'x-?mas', 'santa', 'sleigh', 'jingle', 'mistletoe', 'reindeer', 'rudolph', 'frosty', 'snowman',
  'navidad', 'feliz', '\\bnoel\\b', 'nowell', 'yuletide', 'hanukkah', 'chanukah', 'happy holidays', 'holly jolly',
  'winter wonderland', 'let it snow', 'silver bells', 'carol of the bells', 'most wonderful time',
  'rockin around the', 'ill be home for', 'have yourself a merry', 'baby its cold outside', 'auld lang syne',
  'do you hear what i hear', 'little drummer', 'mary did you know', 'nativity', 'bethlehem', 'manger',
  // carols and hymns
  'silent night', 'holy night', 'deck the hall', 'hark the', 'joy to the world', 'o come all', 'o come o come',
  'come thou long expected', 'o come let us adore', 'away in a manger', 'god rest ye', 'we three kings',
  'o little town', 'angels we have heard', 'angels from the realms', 'what child is this', 'good king wenceslas',
  'it came upon', 'go tell it on the mountain', 'the holly and the ivy', 'in the bleak midwinter',
  'once in royal', 'good christian men', 'ding dong merrily', 'o tannenbaum', 'while shepherds',
  'i heard the bells', 'emmanuel', 'immanuel',
].join('|'), 'i');

/** Lowercase, without punctuation, so "O Come, O Come, Emmanuel" and "Rockin' Around the..." match. */
const plain = (s: string) => s.toLowerCase().replace(/[\u2018\u2019'`]/g, '').replace(/[^\p{L}\p{N}-]+/gu, ' ').trim();

export const isHoliday = (t: Track) => HOLIDAY_ALBUM.test(t.albumName) || HOLIDAY_SONG.test(plain(t.name));

export type HolidayMode = 'skip' | 'include' | 'only';
