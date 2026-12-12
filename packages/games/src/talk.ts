// Table talk for the kit games: the same cast, in their own voices, saying hello, reacting to a
// moment (reactToMoment), and reacting when a game ends. (Answers to people's chat come from the shared reply lines.)
import { personaFor, type Voice } from "@journey-to-code/rules";
import type { KitGameId, KitSummary } from "./kit.js";
import { isBoardGame, isFieldGame, isSportGame } from "./registry.js";

type Event = "hello" | "won" | "lost" | "someoneWon";

const LINES: Record<Voice, Partial<Record<Event, string[]>>> = {
  warm: { hello: ["Hi everybody! Good luck 🍀", "Ooh, a new game. Be nice to me 😊"], won: ["I won?! Good game everybody ❤️"], lost: ["Good game! I'll get you next time 😅"], someoneWon: ["Congrats! 🎉", "Well played 👏"] },
  dry: { hello: ["Deal 'em.", "Let's go."], won: ["GG.", "That's how it's done."], lost: ["Yeah, yeah. GG."], someoneWon: ["GG.", "Not bad."] },
  goofy: { hello: ["Card party! 🎉", "Who's ready to lose to me? 😂"], won: ["WINNER WINNER 🍗😂", "Woohoo! 🎉🤪"], lost: ["I meant to do that 😂"], someoneWon: ["🎉🎉", "Bow down! 👑😂"] },
  sharp: { hello: ["Good luck. You'll need it 😏"], won: ["As expected 😏", "🏆"], lost: ["Rematch. Now. 😤"], someoneWon: ["Well played. Rematch?"] },
  quiet: { hello: ["👋"], won: ["GG 🙂"], lost: ["GG"], someoneWon: ["👏"] },
  nervous: { hello: ["Oh gosh, okay, here we go 😬"], won: ["Wait, I won?? 😳🎉"], lost: ["I knew it 😩"], someoneWon: ["Congrats! You earned it 👏"] },
  dramatic: { hello: ["Let the games BEGIN 🎭"], won: ["VICTORY IS MINE 🏆✨"], lost: ["Betrayed by the cards 😩"], someoneWon: ["A worthy champion 👑"] },
};

/** At a board or on a green there are no cards to deal or blame: these stand in for the lines that mention them. */
const BOARD_LINES: Partial<Record<Voice, Partial<Record<Event, string[]>>>> = {
  dry: { hello: ["Your move.", "Let's go."] },
  goofy: { hello: ["Game time! 🎉", "Who's ready to lose to me? 😂"] },
  dramatic: { lost: ["Outplayed. For now 😩"] },
};

export interface KitRemark {
  seat: number;
  text: string;
  delay: number;
}
type Cast = { bots: { seat: number; name: string }[] };
type Rand = () => number;

function line(seat: number, name: string, event: Event, weight: number, rand: Rand, delay: [number, number], game?: KitGameId): KitRemark | null {
  const persona = personaFor(name);
  const voice = persona.voice ?? "warm";
  const options = (isBoardGame(game) || isSportGame(game) || isFieldGame(game) ? BOARD_LINES[voice]?.[event] : undefined) ?? LINES[voice][event] ?? LINES.warm[event];
  if (!options?.length || rand() > persona.chatty * weight) return null;
  return { seat, text: options[Math.floor(rand() * options.length)]!, delay: delay[0] + rand() * (delay[1] - delay[0]) };
}

export function kitGreet(cast: Cast, rand: Rand = Math.random, game?: KitGameId): KitRemark[] {
  return cast.bots
    .map((b) => line(b.seat, b.name, "hello", 0.8, rand, [800, 2500], game))
    .filter((r): r is KitRemark => r !== null)
    .slice(0, 2)
    .map((r, i) => ({ ...r, delay: r.delay + i * 1100 }));
}

/** When a game has just ended: the winners cheer, the rest congratulate. */
export function reactToKit(before: KitSummary, after: KitSummary, cast: Cast, rand: Rand = Math.random): KitRemark[] {
  if (!after.over || before.over) return [];
  const out = cast.bots
    .map((b) => line(b.seat, b.name, after.winners?.includes(b.seat) ? "won" : after.order?.at(-1) === b.seat ? "lost" : "someoneWon", 2, rand, [500, 2400], after.game))
    .filter((r): r is KitRemark => r !== null);
  return out.slice(0, 3).map((r, i) => ({ ...r, delay: r.delay + i * 900 }));
}

// ---- A moment (a strike, a Yacht, checkmate: `Moment` on a sport's or a board's view) ------------

type MomentEvent = "niceOne" | "myMoment" | "myOuch" | "theirOuch";

/** Each voice's lines for a moment: someone else's good one (cheered) or bad one (ribbed), and their own. */
const MOMENT_LINES: Record<Voice, Partial<Record<MomentEvent, string[]>>> = {
  warm: {
    niceOne: ["Ooh, nice one! 👏", "Look at you! 😊", "Well done! 👏", "Beautiful! ❤️"],
    myMoment: ["Oh! I did it! 😊", "Would you look at that 🥰", "Yay! 🎉"],
    myOuch: ["Oh dear 😅", "Oops! 🙈", "Oh well, next time 😊"],
    theirOuch: ["Aw, bad luck 😕", "Oh no! You'll get it back ❤️", "So close 😅"],
  },
  dry: {
    niceOne: ["Not bad. 👍", "Huh. Okay. 👍", "Lucky. 🙄"],
    myMoment: ["Yep. 😎", "As planned.", "😎"],
    myOuch: ["Figures. 🙄", "Ugh.", "Of course. 😤"],
    theirOuch: ["Heh. 😏", "Tough break.", "Oof. 😏"],
  },
  goofy: {
    niceOne: ["WHAT 🤯", "Do that again!! 🔥🔥", "Okay show-off 😂"],
    myMoment: ["Did everybody see that?! 🥳", "I'm a genius 🤓", "Put it on the fridge! 😎"],
    myOuch: ["I meant to do that 🤡", "Nobody saw that 🙈", "Ow 😭😂"],
    theirOuch: ["Oopsie 🤭", "Hahaha sorry 😂", "That's going in the highlight reel 🤣"],
  },
  sharp: {
    niceOne: ["Good. 👏", "Respect. 👏", "Hm, well played."],
    myMoment: ["Mine 😏", "💪", "Exactly 😈"],
    myOuch: ["Argh. 😤", "Hmph.", "That won't happen again. 😣"],
    theirOuch: ["😈", "I'll take it. 😏", "Shame. 😏"],
  },
  quiet: {
    niceOne: ["👏", "🙂"],
    myMoment: ["🙂", "😌"],
    myOuch: ["😑", "Hm."],
    theirOuch: ["🙂"],
  },
  nervous: {
    niceOne: ["Wow!! How?! 🤩", "Teach me that 🤩", "You're so good 😳"],
    myMoment: ["Wait, that worked?! 😲", "I did it?! 🥹", "Was that me?? 😳"],
    myOuch: ["Sorry! Sorry! 😬", "I panicked 😰", "Oh no 🙈"],
    theirOuch: ["Oh! Are you okay? 😬", "That happens to me all the time 😅"],
  },
  dramatic: {
    niceOne: ["MAGNIFICENT 😭👏", "I'm not crying, you're crying 😭", "Poetry. Pure poetry ✨"],
    myMoment: ["Behold! ✨", "They'll write songs about this 🎭", "I am UNSTOPPABLE 💅"],
    myOuch: ["Betrayed by fate 😩", "Why. Why me 😭", "The tragedy 🎭"],
    theirOuch: ["The drama! 😱", "Oh, the humanity 🎭", "Gasp 😱"],
  },
};

/** What a moment is to the talk: whose, how big, good or bad (a game's `Moment` will do). */
export interface MomentSaid {
  seat: number | null;
  size: 1 | 2 | 3;
  mood: "good" | "bad";
}

function momentLine(seat: number, name: string, event: MomentEvent, weight: number, rand: Rand, delay: [number, number]): KitRemark | null {
  const persona = personaFor(name);
  const options = MOMENT_LINES[persona.voice ?? "warm"][event] ?? MOMENT_LINES.warm[event];
  if (!options?.length || rand() > persona.chatty * weight) return null;
  return { seat, text: options[Math.floor(rand() * options.length)]!, delay: delay[0] + rand() * (delay[1] - delay[0]) };
}

/**
 * What the bots say about a moment: the one whose moment it is, if it's a bot, crows or groans;
 * one of the others cheers a good one or ribs a bad one. The bigger the moment, the likelier they
 * speak; a small one mostly passes without a word. Never more than two.
 */
export function reactToMoment(m: MomentSaid, cast: Cast, rand: Rand = Math.random): KitRemark[] {
  const out: KitRemark[] = [];
  const own = cast.bots.find((b) => b.seat === m.seat);
  const weight = [0, 0.25, 0.6, 1.3][m.size]!;
  if (own) {
    const r = momentLine(own.seat, own.name, m.mood === "good" ? "myMoment" : "myOuch", weight, rand, [500, 1300]);
    if (r) out.push(r);
  }
  const others = cast.bots.filter((b) => b.seat !== m.seat);
  for (const b of others.sort(() => rand() - 0.5)) {
    const r = momentLine(b.seat, b.name, m.mood === "good" ? "niceOne" : "theirOuch", weight * (m.mood === "good" ? 0.9 : 0.6), rand, [1100, 2400]);
    if (r) {
      out.push(r);
      break;
    }
  }
  return out.slice(0, 2);
}
