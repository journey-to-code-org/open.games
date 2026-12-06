// Tower of Ryan's Wild mode, the parts that are only words and numbers: the mutators drafted after
// every boss, the weather that comes with a wave, the names a nemesis is given, what Ryan says, and
// the seed of the day. The rules that use them are in bulwark.ts.

/** Something that changes how a wave goes, picked with it and shown before it comes. */
export type BulwarkWeather = "quake" | "fog" | "rush" | "mum";
export const BULWARK_WEATHER: Record<BulwarkWeather, { label: string; hint: string; tone: string }> = {
  quake: { label: "Earthquake", hint: "The ground cracks open new road, and every tower is shaken (a fifth of what it can take).", tone: "brown" },
  fog: { label: "Fog", hint: "Every tower reaches a hex less this wave (never less than one).", tone: "grey" },
  rush: { label: "Gold rush", hint: "This wave comes twice as thick and half again as fast, and drops three times the gold.", tone: "gold" },
  mum: { label: "Ryan's mum visits", hint: "Very slow, very tough, and she only wants to see the gate. She costs no lives, only your dignity (and some points).", tone: "pink" },
};
export const BULWARK_WEATHERS = Object.keys(BULWARK_WEATHER) as BulwarkWeather[];

/** Drafted one of three after every boss wave is held: each good for something, most cursed with something else. */
export type BulwarkMutator = "overclock" | "small" | "fatcats" | "longarms" | "glass" | "pincher" | "thick" | "compound";
export const BULWARK_MUTATOR: Record<BulwarkMutator, { label: string; hint: string; tone: string }> = {
  overclock: { label: "Overclock", hint: "Towers reload twice as fast. Every wave costs 2 gold a tower in upkeep.", tone: "orange" },
  small: { label: "Small and quick", hint: "Creeps have 30% less in them, and move 30% faster.", tone: "teal" },
  fatcats: { label: "Fat cats", hint: "Creeps drop half again as much gold, and have a quarter more in them.", tone: "gold" },
  longarms: { label: "Long arms", hint: "Every tower that shoots reaches a hex further. Building and upgrading cost a quarter more.", tone: "blue" },
  glass: { label: "Glass cannons", hint: "Towers do half again as much damage, and can take half as much.", tone: "red" },
  pincher: { label: "Penny pincher", hint: "Building and upgrading cost a fifth less. Selling gives back 40%, not 70%.", tone: "green" },
  thick: { label: "Thick walls", hint: "Towers can take twice as much. They can't be sold.", tone: "grey" },
  compound: { label: "Compound interest", hint: "Gold in the bank earns 8% a wave, up to 300. Holding a wave pays nothing.", tone: "purple" },
};
export const BULWARK_MUTATORS = Object.keys(BULWARK_MUTATOR) as BulwarkMutator[];
/** The computer player's taste in mutators, best first. */
export const BOT_MUTATOR_TASTE: BulwarkMutator[] = ["longarms", "overclock", "glass", "pincher", "fatcats", "compound", "thick", "small"];

/** What the creep that got through comes back as. */
export const NEMESIS_NAMES = ["Gary", "Big Sue", "Keith", "Lil' Ron", "Dorothy", "Mr Pickles", "Trevor", "Brenda", "Kevin", "Auntie Val", "Steve from accounts", "The Duke"];

/** Ryan, grumbling. */
export const RYAN_GRUMBLES = [
  "Ugh, my knees.",
  "Do I look like a tower to you?",
  "Fine. FINE.",
  "Back in my day the creeps had manners.",
  "Who keeps building on the road?",
  "I'm not paid enough for this. I'm not paid at all.",
  "Mum, not now!",
  "Somebody put the kettle on.",
  "This is my gate. MY gate.",
  "Is it home time yet?",
];

/**
 * The seed of the day ("2026-12-06"): the same field and the same waves for everybody who plays
 * that day's run. A plain FNV-1a of the date's characters.
 */
export function bulwarkDailySeed(day: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < day.length; i++) {
    h ^= day.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
/** A day written as the daily run takes it: four digits, two, two. */
export const isBulwarkDay = (day: unknown): day is string => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day);

/**
 * Ascension: a stack of handicaps, each level adding one to all below it. Reaching wave 30 clears a
 * level (the screen remembers the highest cleared).
 */
export const BULWARK_ASCENSION = [
  "No handicap.",
  "Waves are tougher: a tenth more for every level.",
  "You start with less gold (15% less).",
  "Less of a breather between waves (9 seconds, not 12).",
  "A quarter fewer lives.",
  "Wild: weather comes half again as often.",
  "No interest on gold in the bank.",
  "Every boss wave brings one boss more.",
  "Towers cost a tenth more.",
  "Creeps move a tenth faster.",
  "One life.",
];
/** The wave that clears a level of ascension. */
export const BULWARK_ASCENSION_CLEAR = 30;
