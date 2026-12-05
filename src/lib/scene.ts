import { aiRun, hasAI, IMAGE_MODEL } from './cfai';
// What's in a photo, from Cloudflare Workers AI (ResNet-50 image recognition) on your own Cloudflare account (lib/cfai.ts).
// The recognizer knows about 1,000 everyday things and places (ImageNet). Only the ones that say
// something about a mood are mapped here, each to a scene that nudges the color-based vibe.
export type Scene = {
  name: string; // shown as the vibe name, e.g. "Beach Day"
  saw: string; // what it recognized, e.g. "seashore"
  nudge: { energy?: number; valence?: number; acoustic?: number; dance?: number; tempo?: number };
};

type Rule = { name: string; words: string[]; nudge: Scene['nudge'] };
const RULES: Rule[] = [
  { name: 'Beach Day', words: ['seashore', 'sandbar', 'coral reef', 'bikini', 'maillot', 'swimming trunks', 'catamaran', 'sailboat', 'yawl', 'beach wagon', 'snorkel', 'scuba diver', 'surf'], nudge: { valence: 0.15, energy: 0.05, acoustic: -0.05 } },
  { name: 'Lake Day', words: ['lakeside', 'boathouse', 'canoe', 'paddle', 'dock', 'breakwater'], nudge: { valence: 0.08, energy: -0.08, acoustic: 0.15 } },
  { name: 'Mountain Air', words: ['alp', 'valley', 'cliff', 'promontory', 'volcano', 'mountain tent', 'geyser', 'mountain bike'], nudge: { energy: 0, acoustic: 0.15, valence: 0.05 } },
  { name: 'Snow Day', words: ['ski', 'snowmobile', 'dogsled', 'snowplow', 'bobsled'], nudge: { acoustic: 0.1, valence: 0.05, energy: -0.05 } },
  { name: 'Cozy Night In', words: ['fire screen', 'quilt', 'candle', 'teddy', 'four-poster', 'studio couch', 'sleeping bag', 'pillow', 'rocking chair'], nudge: { energy: -0.2, acoustic: 0.2, dance: -0.1, tempo: -12 } },
  { name: 'Coffee Shop', words: ['espresso', 'coffee mug', 'coffeepot', 'cup', 'teapot', 'bagel', 'croissant', 'french loaf'], nudge: { energy: -0.12, acoustic: 0.15, valence: 0.05 } },
  { name: 'Dinner Party', words: ['restaurant', 'dining table', 'plate', 'red wine', 'wine bottle', 'goblet', 'pizza', 'carbonara', 'hotpot', 'meat loaf', 'potpie', 'guacamole', 'burrito', 'cheeseburger', 'hotdog', 'ice cream', 'trifle', 'chocolate sauce'], nudge: { valence: 0.1, dance: 0.05 } },
  { name: 'Drinks Out', words: ['beer glass', 'beer bottle', 'cocktail shaker', 'eggnog'], nudge: { energy: 0.1, dance: 0.15, valence: 0.05 } },
  { name: 'Live Show', words: ['stage', 'electric guitar', 'microphone', 'drum', 'spotlight', 'loudspeaker', 'acoustic guitar', 'banjo', 'violin', 'grand piano', 'upright', 'cello', 'trombone', 'cornet', 'sax'], nudge: { energy: 0.15, dance: 0.05, acoustic: -0.05 } },
  { name: 'Road Trip', words: ['sports car', 'convertible', 'pickup', 'jeep', 'minivan', 'car wheel', 'racer', 'cab', 'limousine', 'grille', 'motor scooter', 'moped', 'trailer truck', 'recreational vehicle', 'gas pump'], nudge: { energy: 0.1, valence: 0.1, tempo: 8 } },
  { name: 'City Lights', words: ['streetcar', 'trolleybus', 'traffic light', 'street sign', 'parking meter', 'suspension bridge', 'steel arch bridge', 'palace', 'planetarium', 'triumphal arch', 'cinema', 'fountain'], nudge: { dance: 0.12, energy: 0.05, acoustic: -0.1 } },
  { name: 'Workout', words: ['dumbbell', 'barbell', 'running shoe', 'balance beam', 'horizontal bar', 'parallel bars', 'punching bag', 'basketball', 'soccer ball', 'football helmet', 'tennis ball', 'volleyball', 'rugby ball', 'jersey'], nudge: { energy: 0.3, valence: 0.05, dance: 0.1, tempo: 18, acoustic: -0.15 } },
  { name: 'Back Roads', words: ['barn', 'tractor', 'harvester', 'thresher', 'plow', 'hay', 'cowboy hat', 'cowboy boot', 'ox', 'sorrel', 'worm fence', 'picket fence', 'corn'], nudge: { acoustic: 0.15, valence: 0.05 } },
  { name: 'Sanctuary', words: ['church', 'altar', 'monastery', 'mosque', 'stupa', 'organ', 'bell cote'], nudge: { energy: -0.2, acoustic: 0.2, tempo: -10 } },
  { name: 'Focus Mode', words: ['library', 'bookcase', 'bookshop', 'book jacket', 'desk', 'laptop', 'notebook', 'desktop computer', 'monitor', 'computer keyboard', 'mouse', 'fountain pen', 'ballpoint'], nudge: { energy: -0.15, dance: -0.1, valence: 0, tempo: -6 } },
  { name: 'Garden Hour', words: ['daisy', "yellow lady's slipper", 'flowerpot', 'greenhouse', 'birdhouse', 'patio', 'lawn mower', 'hummingbird', 'butterfly', 'monarch', 'bee'], nudge: { valence: 0.1, acoustic: 0.15, energy: -0.05 } },
  { name: 'Holiday Cheer', words: ['christmas stocking', 'jack-o\'-lantern', 'pinwheel', 'balloon', 'party'], nudge: { valence: 0.2, energy: 0.1 } },
  { name: 'Puppy Love', words: ['retriever', 'labrador', 'beagle', 'corgi', 'poodle', 'terrier', 'shepherd', 'husky', 'pug', 'spaniel', 'tabby', 'tiger cat', 'persian cat', 'siamese', 'egyptian cat'], nudge: { valence: 0.15, energy: -0.05 } },
];

// Whole words only, so "bar" never matches "barn".
const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ruleFor = (label: string) => {
  const l = label.toLowerCase();
  return RULES.find((r) => r.words.some((w) => new RegExp(`(^|[^a-z])${esc(w)}($|[^a-z])`).test(l)));
};

/** Asks your Cloudflare account's image recognizer what's in a small copy of the photo. Returns null when
 *  AI isn't set up, nothing mood-worthy is recognized, or Cloudflare can't be reached. */
export async function recognize(small: Blob): Promise<Scene | null> {
  if (!hasAI()) return null;
  try {
    const labels = await aiRun<{ label: string; score: number }[]>(IMAGE_MODEL, { image: [...new Uint8Array(await small.arrayBuffer())] }, 12000);
    // The best-scoring label that maps to a scene, as long as the recognizer was fairly sure.
    for (const x of (labels ?? []).slice(0, 5)) {
      const rule = ruleFor(x.label);
      if (rule && x.score >= 0.12) return { name: rule.name, saw: x.label.toLowerCase().split(',')[0], nudge: rule.nudge };
    }
    return null;
  } catch { return null; }
}
