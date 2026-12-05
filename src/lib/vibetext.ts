// Turns a typed description like "rainy Sunday coffee, mostly acoustic, 90 minutes" into
// slider settings. Runs entirely in the browser with a word list, no AI service or key.
//
// How it reads a sentence:
//  1. Numbers first: length ("90 minutes", "an hour and a half", "30 songs"), tempo ("120 bpm",
//     "120-130 bpm") and years ("90s", "2010 to 2015", "since 2018", "new", "throwback").
//  2. Your crate and sub-crate names, longest first.
//  3. A preset name ("sad hours", "road trip") sets the starting point.
//  4. Vibe words and phrases (about 900), longest first, with plurals and -ing/-ed forms,
//     and near-misses like "energitic". "not", "no", "without" flip a word; "very" pushes it
//     further; "a bit" or "kinda" softens it. "but", "and" or commas don't matter.
//  5. Several words that touch the same slider are averaged, and a preset's own values count once.
import type { HolidayMode } from './filters';
import { PRESETS, rangeAround, SCALE, type FeatureKey, type Flow, type Vibe } from './vibes';

type Effect = {
  f?: Partial<Record<FeatureKey, number>>; // target values
  explicit?: boolean; holiday?: HolidayMode; hits?: number; flow?: Flow; live?: boolean; perArtist?: number;
  say?: string; // how it's shown under "Understood"
};

// Longer phrases are matched first, so "wind down" wins over "wind".
const WORDS: [string[], Effect][] = [
  // ---------- energy ----------
  [['high energy', 'energetic', 'energy', 'hype', 'hyped', 'pumped', 'pump up', 'pumped up', 'fired up', 'rowdy', 'loud', 'intense', 'adrenaline', 'banger', 'bangers', 'rage', 'turn up', 'turnt', 'electrifying', 'explosive', 'wild', 'crazy', 'insane', 'heavy hitting', 'hard hitting', 'go hard', 'full send', 'beast mode'], { f: { energy: 0.88 } }],
  [['upbeat', 'up beat', 'lively', 'peppy', 'bouncy', 'spirited', 'zippy', 'vibrant', 'perky', 'snappy', 'bubbly'], { f: { energy: 0.72, valence: 0.72 } }],
  [['low energy', 'low key', 'lowkey', 'low-key', 'subdued', 'muted', 'understated', 'minimal', 'sparse', 'hushed', 'whisper', 'tender', 'delicate', 'soothing', 'calming', 'tranquil', 'serene', 'floaty', 'dreamy', 'hazy', 'ethereal', 'airy', 'weightless'], { f: { energy: 0.25 } }],
  [['chill', 'chilled', 'chillout', 'chill out', 'calm', 'mellow', 'relaxed', 'relaxing', 'relax', 'laid back', 'laidback', 'easy', 'easygoing', 'easy going', 'easy listening', 'gentle', 'soft', 'quiet', 'peaceful', 'lazy', 'cozy', 'cosy', 'comfy', 'unwind', 'unwinding', 'decompress', 'breezy', 'smooth', 'velvet', 'warm'], { f: { energy: 0.32 } }],
  [['sleep', 'sleepy', 'sleeping', 'bedtime', 'lullaby', 'nap', 'naptime', 'drowsy', 'falling asleep', 'insomnia'], { f: { energy: 0.15, acousticness: 0.75, tempo: 70 } }],
  [['meditation', 'meditate', 'meditative', 'mindful', 'mindfulness', 'spa', 'massage', 'yoga', 'stretch', 'stretching', 'pilates', 'breathe', 'breathing'], { f: { energy: 0.2, instrumentalness: 0.6, tempo: 72 } }],
  // ---------- activities ----------
  [['workout', 'work out', 'working out', 'gym', 'lifting', 'weights', 'weightlifting', 'lift', 'cardio', 'crossfit', 'hiit', 'spin', 'spin class', 'cycling', 'bike', 'boxing', 'training', 'sprint', 'sprints', 'gains'], { f: { energy: 0.9, tempo: 140 }, say: 'workout' }],
  [['running', 'run', 'jogging', 'jog', 'marathon', '5k', '10k', 'treadmill'], { f: { energy: 0.85, tempo: 165 }, say: 'running pace' }],
  [['walk', 'walking', 'stroll', 'strolling', 'hike', 'hiking', 'dog walk'], { f: { energy: 0.55, valence: 0.62, tempo: 115 } }],
  [['drive', 'driving', 'road trip', 'roadtrip', 'cruising', 'cruise', 'commute', 'commuting', 'highway', 'interstate', 'backroads', 'back roads', 'windows down', 'top down'], { f: { energy: 0.64, tempo: 115 } }],
  [['night drive', 'late night', 'midnight', 'after dark', 'after hours', '2am', '3am', 'nighttime', 'night time', 'city lights', 'neon'], { f: { energy: 0.48, valence: 0.35 } }],
  [['cooking', 'cook', 'baking', 'kitchen', 'cleaning', 'clean up', 'chores', 'tidying', 'laundry', 'getting ready', 'get ready', 'shower'], { f: { energy: 0.68, valence: 0.75, danceability: 0.66 } }],
  [['focus', 'study', 'studying', 'homework', 'reading', 'read', 'work', 'working', 'concentrate', 'concentration', 'coding', 'programming', 'writing', 'productive', 'productivity', 'deep work', 'office', 'exam', 'exams', 'finals'], { f: { energy: 0.35, speechiness: 0.04, instrumentalness: 0.5 } }],
  [['gaming', 'video games', 'game night'], { f: { energy: 0.7, instrumentalness: 0.4 } }],
  // ---------- social ----------
  [['party', 'parties', 'tailgate', 'tailgating', 'bonfire', 'anthem', 'anthems', 'friday night', 'saturday night', 'house party', 'frat', 'kickback', 'birthday', 'celebrate', 'celebration', 'new years', 'girls night', 'boys night', 'night out', 'going out', 'pregame', 'pre game', 'pre-game'], { f: { energy: 0.82, valence: 0.72, danceability: 0.7 } }],
  [['cookout', 'bbq', 'barbecue', 'grill', 'grilling', 'picnic', 'block party', 'backyard', 'pool party'], { f: { valence: 0.8, energy: 0.72, danceability: 0.7 } }],
  [['dinner', 'dinner party', 'hosting', 'guests', 'wine', 'cocktail', 'cocktails', 'lounge', 'background'], { f: { energy: 0.45, valence: 0.62 } }],
  [['romantic', 'romance', 'love songs', 'in love', 'date', 'date night', 'slow dance', 'wedding', 'anniversary', 'valentine', 'valentines', 'sweet', 'sensual', 'sexy', 'intimate', 'candlelight', 'crush', 'love songs only'], { f: { valence: 0.6, energy: 0.42, acousticness: 0.45 } }],
  [['sing along', 'singalong', 'sing-along', 'karaoke', 'belt', 'scream along', 'shout along', 'everyone knows'], { f: { valence: 0.72, energy: 0.7, instrumentalness: 0.02 } }],
  // ---------- mood: happy ----------
  [['happy', 'feel good', 'feel-good', 'feelgood', 'good vibes', 'good vibe', 'good mood', 'cheerful', 'joyful', 'joy', 'uplifting', 'fun', 'bright', 'positive', 'sunshine', 'sunny', 'carefree', 'optimistic', 'hopeful', 'blissful', 'bliss', 'euphoric', 'elated', 'playful', 'silly', 'goofy', 'wholesome', 'grateful', 'content'], { f: { valence: 0.82 } }],
  [['confident', 'confidence', 'swagger', 'strut', 'boss', 'main character', 'that girl', 'bad bitch', 'empowering', 'empowered', 'powerful', 'fierce', 'unstoppable', 'motivated', 'motivation', 'motivational', 'inspired', 'inspiring', 'triumphant', 'victory', 'winning', 'epic'], { f: { energy: 0.8, valence: 0.68 }, say: 'confident' }],
  [['summer', 'summery', 'beach', 'lake', 'lake day', 'pool', 'boat', 'vacation', 'island', 'tropical', 'spring', 'springtime', 'sunny day'], { f: { valence: 0.78, energy: 0.68 } }],
  // ---------- mood: low ----------
  [['sad', 'sadness', 'heartbreak', 'heartbroken', 'broken heart', 'breakup', 'break up', 'crying', 'cry', 'tears', 'lonely', 'loneliness', 'alone', 'melancholy', 'melancholic', 'depressing', 'depressed', 'gloomy', 'blue', 'blues', 'grief', 'grieving', 'hurting', 'hurt', 'miss you', 'missing', 'sorrow', 'heartache', 'devastated', 'down bad', 'in my feelings', 'emo', 'mourning', 'regret'], { f: { valence: 0.18, energy: 0.36 } }],
  [['moody', 'dark', 'brooding', 'angsty', 'angst', 'haunting', 'eerie', 'spooky', 'mysterious', 'gothic', 'ominous', 'cinematic', 'tense'], { f: { valence: 0.28 } }],
  [['bittersweet', 'nostalgic', 'nostalgia', 'reflective', 'thoughtful', 'wistful', 'sentimental', 'pensive', 'introspective', 'memories', 'memory lane', 'looking back', 'coming of age', 'growing up', 'longing', 'yearning', 'throwback', 'throwbacks', 'reminisce', 'reminiscing'], { f: { valence: 0.42, energy: 0.42 } }],
  [['angry', 'mad', 'aggressive', 'furious', 'rage', 'pissed', 'pissed off', 'revenge', 'vengeful', 'frustrated', 'frustration', 'heavy', 'hard', 'gritty', 'grimy', 'savage'], { f: { energy: 0.88, valence: 0.3 } }],
  [['anxious', 'stressed', 'stress', 'overwhelmed', 'anxiety', 'calm down', 'de-stress', 'destress'], { f: { energy: 0.28, valence: 0.5 }, say: 'calming' }],
  // ---------- weather, seasons, time ----------
  [['rainy', 'rain', 'raining', 'stormy', 'storm', 'thunderstorm', 'gray day', 'grey day', 'overcast', 'cloudy', 'foggy', 'fog', 'drizzle'], { f: { valence: 0.38, energy: 0.35, acousticness: 0.6 } }],
  [['fall', 'autumn', 'autumnal', 'sweater weather', 'cozy season', 'pumpkin', 'leaves'], { f: { valence: 0.48, energy: 0.4, acousticness: 0.6 } }],
  [['winter', 'snow', 'snowy', 'snowed in', 'cold', 'fireplace', 'fireside', 'cabin'], { f: { energy: 0.35, acousticness: 0.6, valence: 0.45 } }],
  [['morning', 'mornings', 'sunrise', 'wake up', 'waking up', 'breakfast', 'early'], { f: { valence: 0.66, energy: 0.52 } }],
  [['sunday', 'sunday morning', 'lazy sunday', 'coffee', 'coffee shop', 'cafe', 'brunch', 'porch', 'front porch', 'tea', 'bookstore'], { f: { energy: 0.36, acousticness: 0.7, valence: 0.6 } }],
  [['sunset', 'golden hour', 'evening', 'dusk', 'twilight', 'after work'], { f: { energy: 0.48, valence: 0.58 } }],
  [['afternoon', 'midday', 'daytime'], { f: { energy: 0.58, valence: 0.62 } }],
  // ---------- tempo ----------
  [['fast', 'faster', 'quick', 'uptempo', 'up tempo', 'up-tempo', 'speedy', 'rapid', 'high tempo', 'high bpm', 'racing'], { f: { tempo: 138 } }],
  [['slow', 'slower', 'slowed', 'ballad', 'ballads', 'downtempo', 'down tempo', 'slow jams', 'slow jam', 'slow songs', 'low tempo', 'low bpm', 'unhurried'], { f: { tempo: 76, energy: 0.32 } }],
  [['mid tempo', 'midtempo', 'mid-tempo', 'steady', 'medium tempo', 'moderate', 'medium'], { f: { tempo: 105 } }],
  // ---------- danceability ----------
  [['dance', 'dancing', 'danceable', 'dancey', 'dance party', 'groove', 'groovy', 'grooves', 'club', 'clubbing', 'two step', 'two-step', 'line dance', 'line dancing', 'boogie', 'bop', 'bops', 'twerk', 'funky', 'funk', 'disco', 'rhythmic', 'catchy', 'head bob', 'head nod', 'swing'], { f: { danceability: 0.78 } }],
  [['not danceable', 'no beat', 'beatless', 'freeform'], { f: { danceability: 0.3 } }],
  // ---------- acoustic / produced ----------
  [['acoustic', 'unplugged', 'stripped', 'stripped down', 'stripped back', 'campfire', 'guitar and voice', 'folky', 'folk', 'raw', 'organic', 'piano', 'piano ballads', 'fingerpicking', 'singer songwriter', 'singer-songwriter', 'coffeehouse', 'banjo', 'fiddle', 'strings', 'orchestral'], { f: { acousticness: 0.8 } }],
  [['electric', 'produced', 'polished', 'electronic', 'synth', 'synths', 'synthy', 'edm', 'techno', 'house', 'bass', 'bassy', 'heavy bass', '808', '808s', 'full band', 'big production', 'distorted', 'electric guitar', 'auto tune', 'autotune'], { f: { acousticness: 0.12 } }],
  // ---------- vocals ----------
  [['instrumental', 'instrumentals', 'no vocals', 'no lyrics', 'no words', 'without vocals', 'without lyrics', 'without words', 'ambient', 'soundtrack', 'lo-fi', 'lofi', 'lo fi', 'beats to study'], { f: { instrumentalness: 0.82, speechiness: 0.04 } }],
  [['vocals', 'vocal', 'lyrics', 'lyrical', 'storytelling', 'story songs', 'stories', 'voices', 'harmonies', 'harmony', 'choir'], { f: { instrumentalness: 0.02 } }],
  // ---------- other settings ----------
  // ---------- more moods ----------
  [['heartfelt', 'emotional', 'vulnerable', 'raw emotion', 'tearjerker', 'tear jerker', 'touching', 'meaningful'], { f: { valence: 0.35, energy: 0.38, acousticness: 0.55 } }],
  [['soulful', 'soul', 'gospel', 'bluesy', 'smoky', 'sultry', 'jazzy', 'jazz', 'lounge vibes', 'velvety'], { f: { energy: 0.42, acousticness: 0.55, danceability: 0.55 } }],
  [['twangy', 'twang', 'honky tonk', 'honkytonk', 'dive bar', 'boot scootin', 'boot scooting', 'saloon', 'barn dance'], { f: { energy: 0.66, valence: 0.68, danceability: 0.66, acousticness: 0.45 } }],
  [['worship', 'praise', 'prayer', 'prayerful', 'devotional', 'spiritual', 'reverent', 'sunday service', 'quiet time', 'hymns', 'hymn'], { f: { energy: 0.4, valence: 0.58, acousticness: 0.55 } }],
  [['tired', 'exhausted', 'drained', 'worn out', 'burnt out', 'burned out', 'hungover', 'sick day', 'recovering', 'rest', 'resting', 'recharge'], { f: { energy: 0.28, valence: 0.5, acousticness: 0.6 } }],
  [['bored', 'boredom', 'restless', 'antsy'], { f: { energy: 0.7, valence: 0.66 } }],
  [['nervous', 'jittery', 'on edge', 'big day', 'interview', 'test day', 'game day'], { f: { energy: 0.62, valence: 0.62 }, say: 'steady and upbeat' }],
  [['healing', 'moving on', 'getting over', 'self love', 'self-love', 'better days', 'fresh start', 'new beginnings', 'brand new day'], { f: { valence: 0.62, energy: 0.5 } }],
  [['chaotic', 'frantic', 'hectic', 'unhinged', 'feral', 'mosh', 'moshing', 'headbang', 'headbanging', 'pit'], { f: { energy: 0.95, valence: 0.4, acousticness: 0.08 } }],
  [['anthemic', 'stadium', 'arena', 'fist pumping', 'fist-pumping', 'big chorus', 'huge chorus', 'singalong chorus'], { f: { energy: 0.82, valence: 0.66, instrumentalness: 0.02 } }],
  [['shoegaze', 'atmospheric', 'spacey', 'spacy', 'cosmic', 'starry', 'stargazing', 'under the stars', 'night sky'], { f: { energy: 0.35, valence: 0.45, instrumentalness: 0.3 } }],
  [['majestic', 'sweeping', 'soaring', 'uplifting strings'], { f: { energy: 0.6, valence: 0.55, acousticness: 0.5 } }],
  [['hooky', 'earworm', 'earworms', 'poppy', 'radio friendly', 'radio-friendly', 'singles'], { f: { valence: 0.7, danceability: 0.7, energy: 0.68 } }],
  // ---------- more activities and places ----------
  [['gardening', 'yard work', 'yardwork', 'mowing', 'mowing the lawn', 'painting', 'drawing', 'crafting', 'crafts', 'knitting', 'woodworking', 'garage', 'working on the truck', 'fixing'], { f: { energy: 0.55, valence: 0.66, acousticness: 0.45 } }],
  [['fishing', 'hunting', 'camping', 'tailgate party', 'deer stand', 'out on the water', 'creek', 'river', 'lake house', 'pontoon'], { f: { energy: 0.5, valence: 0.66, acousticness: 0.6 } }],
  [['farm', 'ranch', 'countryside', 'country roads', 'dirt road', 'dirt roads', 'small town', 'hometown', 'field', 'fields', 'pasture', 'barn'], { f: { energy: 0.55, valence: 0.64, acousticness: 0.6 } }],
  [['mountains', 'mountain', 'forest', 'woods', 'desert', 'canyon', 'national park', 'outdoors', 'nature', 'trail'], { f: { energy: 0.48, valence: 0.6, acousticness: 0.62 } }],
  [['ocean', 'seaside', 'coast', 'coastal', 'surf', 'surfing', 'waves', 'sandy', 'boardwalk'], { f: { valence: 0.75, energy: 0.6, acousticness: 0.45 } }],
  [['city', 'downtown', 'urban', 'rooftop', 'skyline', 'subway', 'metro', 'streets', 'big city'], { f: { energy: 0.66, danceability: 0.68, acousticness: 0.2 } }],
  [['bar', 'pub', 'brewery', 'happy hour', 'drinks', 'drinking', 'beer', 'beers', 'whiskey', 'shots'], { f: { energy: 0.7, valence: 0.7, danceability: 0.66 } }],
  [['travel', 'traveling', 'travelling', 'flight', 'plane', 'airport', 'train', 'train ride', 'bus ride', 'long drive', 'adventure', 'wanderlust', 'exploring'], { f: { energy: 0.55, valence: 0.62, tempo: 112 } }],
  [['skating', 'skateboarding', 'skate', 'snowboarding', 'skiing', 'bmx', 'dirt bike', 'four wheeling', 'mudding', 'off road', 'off-road'], { f: { energy: 0.86, valence: 0.62, tempo: 135 } }],
  [['lunch', 'lunch break', 'noon', 'midafternoon', 'late afternoon', 'weekend', 'saturday', 'saturday morning', 'day off', 'free day'], { f: { energy: 0.58, valence: 0.7 } }],
  [['monday', 'mondays', 'monday morning', 'back to work', 'grind', 'hustle', 'on the grind', 'get stuff done', 'getting stuff done', 'to do list'], { f: { energy: 0.68, valence: 0.6, tempo: 118 } }],
  // ---------- more weather ----------
  [['hot', 'heat', 'heat wave', 'heatwave', 'humid', 'sweaty', 'scorching'], { f: { energy: 0.7, valence: 0.72, danceability: 0.7 } }],
  [['crisp', 'chilly', 'brisk', 'windy', 'breeze', 'cool evening', 'first frost'], { f: { energy: 0.45, valence: 0.55, acousticness: 0.55 } }],
  [['clear skies', 'blue skies', 'beautiful day', 'nice day', 'perfect day'], { f: { valence: 0.8, energy: 0.62 } }],
  // These change filters and options, so only clear, direct phrases count. Anything vaguer
  // ("church", "kids", "festive", "variety") leaves your settings alone.
  [['clean songs', 'clean versions', 'clean only', 'clean lyrics', 'keep it clean', 'no explicit', 'not explicit', 'nothing explicit', 'family friendly', 'family-friendly', 'kid friendly', 'kid-friendly', 'radio edit', 'radio edits', 'no swearing', 'no cussing', 'no cursing', 'no bad words', 'no profanity', 'safe for work', 'sfw'], { explicit: false, say: 'no explicit songs' }],
  [['explicit ok', 'explicit is fine', 'explicit allowed', 'allow explicit', 'explicit songs', 'uncensored', 'nsfw'], { explicit: true, say: 'explicit OK' }],
  [['christmas', 'xmas', 'christmas music', 'christmas songs', 'holiday music', 'holiday songs', 'hanukkah'], { holiday: 'only', say: 'holiday songs only' }],
  [['deep cuts', 'deep cut', 'hidden gems', 'hidden gem', 'b sides', 'b-sides', 'album tracks', 'rarities', 'songs i never play', 'songs i rarely play'], { hits: -0.8, say: 'deep cuts' }],
  [['my favorites', 'my favourites', 'favorites only', 'greatest hits', 'my top songs', 'most played', 'on repeat', 'songs i love', 'my go-to', 'my go to'], { hits: 0.8, say: 'your favorites' }],
  [['build up', 'builds up', 'ramp up', 'ramping up', 'crescendo', 'gets faster', 'getting faster', 'starts slow'], { flow: 'build', say: 'builds up' }],
  [['wind down', 'winding down', 'cool down', 'cooldown', 'cool-down', 'come down', 'comedown', 'ease off', 'taper off', 'fade out', 'end of night', 'end of the night'], { flow: 'winddown', f: { energy: 0.4 }, say: 'winds down' }],
  [['rise and fall', 'warm up and cool down', 'up and down', 'peaks in the middle'], { flow: 'arc', say: 'rises then falls' }],
  [['shuffle', 'mix it up', 'even energy'], { flow: 'even', say: 'even energy' }],
  [['live versions', 'live recordings', 'live songs', 'in concert', 'live albums'], { live: true, say: 'live versions OK' }],
  [['no repeats', 'no repeat artists', 'no artist twice', 'one per artist', 'one song per artist', 'one song each', 'one song from each', 'different artist every song'], { perArtist: 1, say: 'one song per artist' }],
];

const BOOST = /\b(very|super|really|extra|so|ultra|most|max|maximum|extremely|incredibly|insanely|hella|mega|crazy|totally|fully|pure|all)\s+$/;
const SOFTEN = /\b(a bit|a little|a little bit|slightly|kinda|kind of|somewhat|sort of|bit|semi|mildly|moderately|fairly|lightly|pretty)\s+$/;
const NEGATE = /\b(not|no|non|never|without|less|nothing|isn'?t|aren'?t|don'?t|dont|avoid|skip|minus|zero|anything but|nothing too)\s+(too\s+|very\s+|that\s+|so\s+|super\s+|really\s+|any\s+|overly\s+)?$/;
const STOP = new Set(('a an and the or but for with of to in on at by from my me i im i\'m we us our you your it its this that these those some any just want need give make play songs song music tracks track ' +
  'playlist mix vibe vibes vibey feel feeling feels like kind type sort something stuff things please also really more less much lot lots ' +
  'while when then than about around into out up over be is are was being been get got have has had do does can could should would ' +
  'time day days night today tonight week weekend one two three few bit little all only mostly maybe good great nice best perfect ' +
  'style genre era version versions sound sounds sounding listen listening hear while during after before').split(' '));

export type Parsed = {
  ranges: Vibe['ranges'];
  preset?: string; // a preset named in the text, used as the starting point
  crates: string[]; // crates to select
  subs: Record<string, string[]>; // crate → the only sub-crates to keep
  explicit?: boolean; holiday?: HolidayMode; hits?: number; flow?: Flow; skipLive?: boolean; perArtist?: number;
  length?: { n: number; byTime: boolean };
  years?: [number, number]; // 0 / 9999 = open-ended
  understood: string[];
  settings: string[]; // the part of `understood` that sets length, years, BPM, crates or filters (not the sound)
  unknown: string[]; // words it didn't use, so you can rephrase
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NUMS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, hundred: 100 };
const num = (w: string) => (/^\d/.test(w) ? parseFloat(w) : NUMS[w] ?? NaN);

/** Edit distance, capped: only used for near-misses like "energitic". */
function close(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

/** `crates` maps each crate name to its sub-crates, so "outlaw country" or "hip-hop" picks them. */
export function parseVibeText(input: string, crates: Record<string, string[]>, thisYear = new Date().getFullYear()): Parsed {
  let text = ` ${input.toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”"]/g, ' ').replace(/[,;!?.:()]+(?!\d)/g, ' , ').replace(/&/g, ' and ').replace(/\s+/g, ' ')} `;
  const out: Parsed = { ranges: {}, crates: [], subs: {}, understood: [], settings: [], unknown: [] };
  const setting = (x: string) => { out.understood.push(x); out.settings.push(x); };
  const used = (from: number, to: number) => { text = text.slice(0, from) + ' '.repeat(to - from) + text.slice(to); };
  const take = (re: RegExp) => { const m = text.match(re); if (m) used(m.index!, m.index! + m[0].length); return m; };

  // ---------- Length: "90 minutes", "1.5 hours", "an hour and a half", "half an hour", "30 songs", "2 hrs" ----------
  let len: { n: number; byTime: boolean } | undefined;
  let m = take(/\b(\d+(?:\.\d+)?|an?|one|two|three|four|five)\s+(?:and\s+a\s+half\s+)?hours?\s+and\s+a\s+half\b/);
  if (m) len = { n: Math.round((num(m[1]) + 0.5) * 60), byTime: true };
  if (!len && (m = take(/\bhalf\s+an?\s+hour\b/))) len = { n: 30, byTime: true };
  if (!len && (m = take(/\b(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|ten|fifteen|twenty|thirty|forty|fifty|sixty|ninety)\s*(?:-\s*)?(hours?|hrs?|hr|h|minutes?|mins?|min)\b/)
      ?? take(/\b(\d+(?:\.\d+)?)\s*m\b/) ?? take(/\b(\d+|ten|fifteen|twenty|thirty|forty|fifty|sixty|hundred)\s*(songs?|tracks?)\b/))) {
    if (!m[2]) m[2] = 'minutes';
    const n = num(m[1]);
    if (!isNaN(n)) len = /^(song|track)/.test(m[2]) ? { n: Math.round(n), byTime: false } : { n: Math.round(/^h/.test(m[2]) ? n * 60 : n), byTime: true };
  }
  if (len && len.n > 0) {
    out.length = { n: Math.min(len.byTime ? 600 : 100, len.n), byTime: len.byTime };
    setting(out.length.byTime ? `${out.length.n} minutes` : `${out.length.n} songs`);
  }

  // ---------- Tempo: "120 bpm", "120-130 bpm", "around 90 bpm" ----------
  if ((m = take(/\b(\d{2,3})\s*(?:-|to|–)\s*(\d{2,3})\s*bpm\b/))) {
    const lo = Math.min(+m[1], +m[2]), hi = Math.max(+m[1], +m[2]);
    out.ranges.tempo = { min: lo, max: hi, ideal: (lo + hi) / 2 };
    setting(`${lo}–${hi} BPM`);
  } else if ((m = take(/\b(\d{2,3})\s*bpm\b/))) {
    out.ranges.tempo = rangeAround('tempo', +m[1], 8);
    setting(`${m[1]} BPM`);
  }

  // ---------- Crates and sub-crates from your own library, longest names first ----------
  const names: { name: string; crate: string; sub?: string }[] = [];
  for (const [crate, subs] of Object.entries(crates)) {
    if (crate === 'Not in library' || crate === 'No crate') continue;
    names.push({ name: crate, crate });
    subs.filter((s) => s !== 'Other').forEach((sub) => names.push({ name: sub, crate, sub }));
  }
  names.sort((a, b) => b.name.length - a.name.length);
  for (const n of names) {
    const base = n.name.toLowerCase();
    const variants = new Set([base, base.replace(/-/g, ' '), base.replace(/-/g, ''), base.replace(/&/g, 'and'), base.replace(/\s+/g, '')]);
    for (const v of variants) {
      const mm = text.match(new RegExp(`(^|[^a-z])${esc(v)}(?![a-z])`));
      if (!mm) continue;
      if (!out.crates.includes(n.crate)) out.crates.push(n.crate);
      if (n.sub) out.subs[n.crate] = [...(out.subs[n.crate] ?? []), n.sub];
      setting(n.sub ? `${n.sub} (${n.crate})` : `${n.crate} crate`);
      used(mm.index! + mm[1].length, mm.index! + mm[0].length);
      break;
    }
  }

  // ---------- Years: "90s", "2000s", "'80s", "2010-2015", "since 2018", "before 2000", "new", "throwback" ----------
  const yr = (y: string) => (y.length === 2 ? (+y > 30 ? 1900 : 2000) + +y : +y);
  if ((m = take(/\b((?:19|20)\d\d)\s*(?:-|to|–|through|thru|and)\s*((?:19|20)\d\d)\b/))) out.years = [Math.min(+m[1], +m[2]), Math.max(+m[1], +m[2])];
  else if ((m = take(/\b(?:since|after|from|post)\s+((?:19|20)\d\d)\b/))) out.years = [+m[1], 9999];
  else if ((m = take(/\b(?:before|until|till|pre|older than)\s+((?:19|20)\d\d)\b/))) out.years = [0, +m[1] - 1];
  else if ((m = take(/\b(early|mid|late)\s*-?\s*'?((?:19|20)?\d0)'?s\b/))) { const d = yr(m[2]); out.years = m[1] === 'early' ? [d, d + 3] : m[1] === 'mid' ? [d + 3, d + 6] : [d + 6, d + 9]; }
  else if ((m = take(/(?:^|\s)'?((?:19|20)?\d0)'?s\b/))) { const d = yr(m[1]); out.years = [d, d + 9]; }
  else if ((m = take(/\b(?:in\s+)?((?:19|20)\d\d)\b/))) out.years = [+m[1], +m[1]];
  else if ((m = take(/\b(brand new|new releases?|new music|new songs|new stuff|newer songs|newer stuff|newest|latest|recent songs|recent releases|recently released|this year|modern)\b/))) out.years = m[1] === 'this year' ? [thisYear, thisYear] : m[1] === 'modern' ? [thisYear - 10, 9999] : [thisYear - 2, 9999];
  else if ((m = take(/\b(throwbacks?|old school|oldies|old songs|older songs|old stuff|classics?|vintage|retro)\b/))) out.years = [0, thisYear - (m[1] === 'oldies' || m[1] === 'vintage' ? 40 : 10)];
  if (out.years) setting(out.years[1] === 9999 ? `released ${out.years[0]} or later` : out.years[0] === 0 ? `released ${out.years[1]} or earlier` : out.years[0] === out.years[1] ? `released in ${out.years[0]}` : `released ${out.years[0]}–${out.years[1]}`);


  // ---------- A preset by name: the starting point ----------
  const targets = new Map<FeatureKey, number[]>();
  for (const p of [...PRESETS].sort((a, b) => b.name.length - a.name.length)) {
    const v = p.name.toLowerCase().replace(/&/g, 'and');
    const mm = text.match(new RegExp(`(^|[^a-z])${esc(v)}(?![a-z])`));
    if (!mm) continue;
    out.preset = p.name;
    out.understood.push(`${p.name} preset`);
    used(mm.index! + mm[1].length, mm.index! + mm[0].length);
    break;
  }

  // ---------- Vibe words ----------
  const apply = (p: string, e: Effect, at: number, shown: string) => {
    const before = text.slice(Math.max(0, at - 28), at);
    const neg = NEGATE.test(before), boost = BOOST.test(before), soft = SOFTEN.test(before);
    if (e.f) {
      for (const [k, t0] of Object.entries(e.f) as [FeatureKey, number][]) {
        const [lo, hi] = SCALE[k];
        const midV = (lo + hi) / 2;
        let t = neg ? hi + lo - t0 : t0; // "not sad" flips sad around the middle
        if (neg && k !== 'tempo') t = midV + (t - midV) * 0.6; // and doesn't go all the way to the other end
        if (boost) t = midV + (t - midV) * 1.3;
        if (soft) t = midV + (t - midV) * 0.55;
        targets.set(k, [...(targets.get(k) ?? []), Math.min(hi, Math.max(lo, t))]);
      }
    }
    if (e.explicit != null) out.explicit = neg ? !e.explicit : e.explicit;
    if (e.holiday) out.holiday = neg ? 'skip' : e.holiday;
    if (e.hits != null) out.hits = neg ? -e.hits / 2 : e.hits;
    if (e.flow && !neg) out.flow = e.flow;
    if (e.live != null) out.skipLive = neg ? true : !e.live;
    if (e.perArtist != null && !neg) out.perArtist = e.perArtist;
    const isSetting = e.explicit != null || e.holiday != null || e.hits != null || e.flow != null || e.live != null || e.perArtist != null;
    (isSetting ? setting : (x: string) => out.understood.push(x))(neg ? `not ${shown}` : boost ? `very ${shown}` : soft ? `a bit ${shown}` : e.say && e.say !== p ? `${shown} (${e.say})` : shown);
  };
  const phrases = WORDS.flatMap(([ps, e]) => ps.map((p) => [p, e] as const)).sort((a, b) => b[0].length - a[0].length);
  const seenPhrase = new Set<string>();
  for (const [p, e] of phrases) {
    if (seenPhrase.has(p)) continue; // listed twice: first (longest-group) wins
    // Plurals and simple forms too: "bangers", "chilling", "relaxing", "danced".
    const tail = /^[a-z]{4,}$/.test(p) ? '(?:s|es|ed|ing|y|ier|iest)?' : '';
    const mm = text.match(new RegExp(`(^|[^a-z0-9])${esc(p)}${tail}(?![a-z])`));
    if (!mm) continue;
    seenPhrase.add(p);
    const at = mm.index! + mm[1].length;
    apply(p, e, at, p);
    used(at, mm.index! + mm[0].length);
  }

  // ---------- Near-misses for what's left: "energitic", "acustic", "melancolic" ----------
  const single = phrases.filter(([p]) => /^[a-z]{6,}$/.test(p));
  for (const w of [...text.matchAll(/[a-z][a-z'-]*/g)]) {
    const word = w[0];
    if (word.length < 6 || STOP.has(word)) continue;
    const hit = single.find(([p]) => close(word, p, word.length >= 9 ? 2 : 1));
    if (hit) { apply(hit[0], hit[1], w.index!, `${hit[0]} (from “${word}”)`); used(w.index!, w.index! + word.length); }
  }

  // Words it didn't use at all, so you know what to rephrase.
  out.unknown = [...new Set([...text.matchAll(/[a-z][a-z'-]+/g)].map((x) => x[0]))]
    .filter((x) => x.length >= 3 && !STOP.has(x) && !/^(very|super|really|extra|so|not|no|without|less|bit|kinda|somewhat|slightly|mostly|pretty|kind|sort|and|but|with)$/.test(x))
    .slice(0, 6);

  // ---------- Combine ----------
  const base = out.preset ? PRESETS.find((p) => p.name === out.preset)! : null;
  for (const [k, ts] of targets) {
    if (out.ranges[k]) continue; // an exact BPM wins
    if (base?.ranges[k]) ts.push(base.ranges[k]!.ideal); // the preset counts as one more voice
    const ideal = ts.reduce((a, b) => a + b, 0) / ts.length;
    out.ranges[k] = rangeAround(k, ideal, undefined, k === 'speechiness' || k === 'instrumentalness' ? 0.6 : undefined);
  }
  if (base) for (const [k, r] of Object.entries(base.ranges) as [FeatureKey, NonNullable<Vibe['ranges'][FeatureKey]>][]) if (!out.ranges[k]) out.ranges[k] = { ...r };
  // Keep speechiness sane: skits and talk are filtered anyway, so only cap it.
  if (out.ranges.speechiness) out.ranges.speechiness = { ...out.ranges.speechiness, min: 0 };
  if (out.ranges.instrumentalness && out.ranges.instrumentalness.ideal < 0.15) out.ranges.instrumentalness = { min: 0, max: 0.3, ideal: 0.02, weight: 0.5 };
  return out;
}
