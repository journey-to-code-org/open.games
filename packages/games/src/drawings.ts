// Drawings a computer player knows how to make at Draw & Guess: a few dozen of the things to draw,
// each as the strokes a person might use (an outline, then the paint pot inside it). The computer
// draws one stroke a turn, with a little wobble of its own each time, so no two come out the same.
// Points run 0 to 1000 across and down, as a canvas's do.
import { CANVAS_SIZES, STROKE_POINTS, type WordStroke } from "./word.js";

/** A stroke as a drawing is written: its points as pairs, a pen, a width; or a fill at one place. */
interface Sketch {
  at: [number, number][];
  color: number;
  size?: number;
  fill?: boolean;
}

// Pens, by name (indexes into CANVAS_COLORS).
const BLACK = 0, RED = 1, ORANGE = 2, YELLOW = 3, GREEN = 4, BLUE = 5, PURPLE = 6, BROWN = 7, WHITE = 8, PINK = 9, SKY = 10, LIME = 11, GREY = 12, SKIN = 13, NAVY = 14;

const TAU = Math.PI * 2;
/** Points round an ellipse, from angle a to b (radians, 0 is to the right, going clockwise on screen). */
const arc = (cx: number, cy: number, rx: number, ry: number, a = 0, b = TAU, n = 28): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = a + ((b - a) * i) / n;
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];
  });
const ring = (cx: number, cy: number, r: number, n = 28) => arc(cx, cy, r, r, 0, TAU, n);
const oval = (cx: number, cy: number, rx: number, ry: number, n = 28) => arc(cx, cy, rx, ry, 0, TAU, n);
const line = (...pts: [number, number][]) => pts;
const closed = (...pts: [number, number][]) => [...pts, pts[0]!];

const ink = (at: [number, number][], color = BLACK, size = 1): Sketch => ({ at, color, size });
const paint = (x: number, y: number, color: number): Sketch => ({ at: [[x, y]], color, fill: true });

/** Rays round a point, for suns and stars of light. */
const rays = (cx: number, cy: number, r1: number, r2: number, n: number, color: number): Sketch[] =>
  Array.from({ length: n }, (_, i) => {
    const t = (i / n) * TAU;
    return ink(line([cx + r1 * Math.cos(t), cy + r1 * Math.sin(t)], [cx + r2 * Math.cos(t), cy + r2 * Math.sin(t)]), color, 1);
  });

const star = (cx: number, cy: number, r: number): [number, number][] =>
  closed(...Array.from({ length: 10 }, (_, i) => {
    const t = -Math.PI / 2 + (i * Math.PI) / 5;
    const k = i % 2 ? r * 0.42 : r;
    return [cx + k * Math.cos(t), cy + k * Math.sin(t)] as [number, number];
  }));

/** The drawings, by the word they're of. */
const DRAWINGS: Record<string, Sketch[]> = {
  apple: [ink(closed(...arc(500, 570, 260, 250, -1.2, 4.34, 30), [500, 350]), BLACK, 1), paint(500, 600, RED), ink(line([500, 350], [520, 200]), BROWN, 2), ink(closed([525, 230], [640, 170], [700, 220], [600, 260]), GREEN, 1), paint(620, 215, GREEN)],
  banana: [ink(line([200, 350], [260, 560], [400, 700], [600, 720], [780, 620], [830, 520], [760, 560], [600, 620], [430, 580], [320, 470], [250, 330], [200, 350]), BLACK, 1), paint(560, 650, YELLOW), ink(line([200, 350], [180, 300]), BROWN, 2)],
  cherry: [ink(ring(360, 680, 120), BLACK, 1), paint(360, 680, RED), ink(ring(640, 660, 120), BLACK, 1), paint(640, 660, RED), ink(line([370, 560], [450, 380], [540, 250]), GREEN, 1), ink(line([630, 540], [600, 380], [540, 250]), GREEN, 1), ink(closed([540, 250], [640, 190], [700, 240], [600, 280]), GREEN, 1), paint(620, 240, GREEN)],
  pear: [ink(line([500, 220], [430, 260], [400, 380], [330, 500], [300, 640], [360, 790], [500, 840], [640, 790], [700, 640], [670, 500], [600, 380], [570, 260], [500, 220]), BLACK, 1), paint(500, 650, LIME), ink(line([500, 220], [520, 130]), BROWN, 2)],
  carrot: [ink(closed([380, 300], [620, 300], [500, 880]), BLACK, 1), paint(500, 420, ORANGE), ink(line([420, 420], [470, 430]), BLACK, 0), ink(line([540, 560], [580, 550]), BLACK, 0), ink(line([470, 680], [510, 690]), BLACK, 0), ink(line([460, 300], [400, 140]), GREEN, 2), ink(line([500, 300], [500, 120]), GREEN, 2), ink(line([540, 300], [610, 150]), GREEN, 2)],
  pizza: [ink(closed([500, 860], [200, 220], [800, 220]), BLACK, 1), ink(arc(500, 220, 300, 60, Math.PI, TAU), BROWN, 3), paint(500, 420, YELLOW), ink(ring(420, 360, 45), RED, 1), paint(420, 360, RED), ink(ring(580, 400, 45), RED, 1), paint(580, 400, RED), ink(ring(500, 560, 45), RED, 1), paint(500, 560, RED)],
  cake: [ink(closed([250, 500], [750, 500], [750, 800], [250, 800]), BLACK, 1), paint(500, 700, PINK), ink(line([250, 560], [330, 610], [420, 560], [500, 610], [580, 560], [670, 610], [750, 560]), WHITE, 2), ink(closed([480, 500], [520, 500], [520, 330], [480, 330]), BLACK, 0), paint(500, 420, SKY), ink(line([500, 320], [480, 280], [500, 230], [520, 280], [500, 320]), ORANGE, 1), paint(500, 285, YELLOW)],
  cupcake: [ink(closed([310, 520], [690, 520], [620, 840], [380, 840]), BLACK, 1), paint(500, 700, SKY), ink(line([400, 540], [430, 820]), BLACK, 0), ink(line([500, 540], [500, 820]), BLACK, 0), ink(line([600, 540], [570, 820]), BLACK, 0), ink(closed([290, 520], [300, 420], [380, 360], [440, 300], [500, 260], [560, 300], [620, 360], [700, 420], [710, 520]), BLACK, 1), paint(500, 420, PINK), ink(ring(500, 220, 40), RED, 1), paint(500, 220, RED)],
  lollipop: [ink(ring(500, 340, 220), BLACK, 1), paint(500, 340, PINK), ink(arc(500, 340, 140, 140, 0, 5.5), WHITE, 2), ink(arc(500, 340, 60, 60, 0, 5.5), WHITE, 2), ink(line([500, 560], [500, 900]), BROWN, 2)],
  cup: [ink(closed([280, 340], [640, 340], [610, 780], [310, 780]), BLACK, 1), paint(460, 560, RED), ink(arc(640, 520, 110, 110, -1.4, 1.4), BLACK, 2), ink(line([400, 290], [420, 230], [400, 170]), GREY, 1), ink(line([500, 290], [520, 230], [500, 170]), GREY, 1)],
  candle: [ink(closed([420, 420], [580, 420], [580, 860], [420, 860]), BLACK, 1), paint(500, 640, PINK), ink(line([500, 420], [500, 360]), BLACK, 1), ink(line([500, 360], [450, 280], [500, 160], [550, 280], [500, 360]), ORANGE, 1), paint(500, 290, YELLOW)],
  house: [ink(closed([250, 480], [750, 480], [750, 850], [250, 850]), BLACK, 1), paint(400, 700, YELLOW), ink(closed([200, 490], [500, 200], [800, 490]), BLACK, 1), paint(500, 400, RED), ink(closed([440, 850], [440, 680], [560, 680], [560, 850]), BLACK, 1), paint(500, 760, BROWN), ink(closed([300, 560], [400, 560], [400, 640], [300, 640]), BLACK, 1), paint(350, 600, SKY), ink(closed([600, 560], [700, 560], [700, 640], [600, 640]), BLACK, 1), paint(650, 600, SKY)],
  tent: [ink(closed([500, 220], [150, 800], [850, 800]), BLACK, 1), paint(330, 650, GREEN), ink(closed([500, 450], [400, 800], [600, 800]), BLACK, 1), paint(500, 700, BROWN), ink(line([500, 220], [500, 120]), BLACK, 1), ink(closed([500, 120], [600, 150], [500, 180]), RED, 1)],
  ladder: [ink(line([350, 120], [350, 880]), BROWN, 2), ink(line([650, 120], [650, 880]), BROWN, 2), ...[220, 360, 500, 640, 780].map((y) => ink(line([350, y], [650, y]), BROWN, 2))],
  umbrella: [ink(arc(500, 450, 330, 260, Math.PI, TAU), BLACK, 1), ink(line([170, 450], [280, 420], [390, 450], [500, 420], [610, 450], [720, 420], [830, 450]), BLACK, 1), paint(500, 330, RED), ink(line([500, 440], [500, 780], [480, 830], [430, 840], [400, 800]), BLACK, 2)],
  clock: [ink(ring(500, 500, 330), BLACK, 2), paint(500, 300, WHITE), ...Array.from({ length: 12 }, (_, i) => { const t = (i / 12) * TAU; return ink(line([500 + 290 * Math.cos(t), 500 + 290 * Math.sin(t)], [500 + 260 * Math.cos(t), 500 + 260 * Math.sin(t)]), BLACK, 1); }), ink(line([500, 500], [500, 300]), BLACK, 2), ink(line([500, 500], [640, 560]), RED, 1)],
  glasses: [ink(ring(320, 520, 140), BLACK, 2), ink(ring(680, 520, 140), BLACK, 2), paint(320, 520, SKY), paint(680, 520, SKY), ink(arc(500, 520, 40, 30, Math.PI, TAU), BLACK, 2), ink(line([180, 500], [100, 440]), BLACK, 2), ink(line([820, 500], [900, 440]), BLACK, 2)],
  hat: [ink(oval(500, 720, 360, 70), BLACK, 1), paint(500, 730, NAVY), ink(closed([330, 700], [350, 300], [650, 300], [670, 700]), BLACK, 1), paint(500, 500, NAVY), ink(closed([340, 620], [660, 620], [662, 680], [338, 680]), RED, 1), paint(500, 650, RED)],
  crown: [ink(closed([220, 750], [220, 380], [360, 560], [500, 300], [640, 560], [780, 380], [780, 750]), BLACK, 1), paint(500, 650, YELLOW), ink(ring(500, 640, 50), RED, 1), paint(500, 640, RED), ink(ring(330, 650, 35), BLUE, 1), paint(330, 650, BLUE), ink(ring(670, 650, 35), BLUE, 1), paint(670, 650, BLUE)],
  key: [ink(ring(280, 500, 140), BLACK, 2), paint(280, 400, YELLOW), ink(ring(280, 500, 50), BLACK, 1), ink(line([420, 500], [850, 500]), BLACK, 3), ink(line([760, 500], [760, 620]), BLACK, 3), ink(line([680, 500], [680, 590]), BLACK, 3)],
  envelope: [ink(closed([170, 300], [830, 300], [830, 720], [170, 720]), BLACK, 1), paint(400, 650, WHITE), ink(line([170, 300], [500, 540], [830, 300]), BLACK, 1), ink(ring(500, 560, 40), RED, 1), paint(500, 560, RED)],
  book: [ink(closed([150, 250], [500, 300], [850, 250], [850, 780], [500, 830], [150, 780]), BLACK, 1), ink(line([500, 300], [500, 830]), BLACK, 1), paint(320, 520, BLUE), paint(680, 520, BLUE), ...[400, 480, 560].map((y) => ink(line([560, y], [790, y - 20]), WHITE, 1))],
  kite: [ink(closed([500, 120], [720, 380], [500, 720], [280, 380]), BLACK, 1), paint(500, 300, RED), paint(500, 500, YELLOW), ink(line([280, 380], [720, 380]), BLACK, 1), ink(line([500, 120], [500, 720]), BLACK, 1), ink(line([500, 720], [460, 800], [540, 860], [480, 940]), BLACK, 1), ink(line([470, 790], [440, 770]), RED, 2), ink(line([520, 860], [560, 840]), BLUE, 2)],
  balloon: [ink(oval(500, 380, 220, 270), BLACK, 1), paint(500, 380, RED), ink(closed([480, 650], [520, 650], [540, 690], [460, 690]), RED, 1), ink(line([500, 690], [470, 780], [530, 860], [490, 950]), BLACK, 1), ink(arc(430, 290, 80, 120, Math.PI * 1.1, Math.PI * 1.5), WHITE, 2)],
  ball: [ink(ring(500, 500, 300), BLACK, 2), paint(380, 380, RED), ink(line([210, 430], [790, 430]), WHITE, 3), ink(line([220, 580], [780, 580]), WHITE, 3)],
  sun: [ink(ring(500, 500, 190), ORANGE, 2), paint(500, 500, YELLOW), ...rays(500, 500, 240, 380, 12, ORANGE)],
  moon: [ink(closed(...arc(500, 500, 300, 300, (100 / 180) * Math.PI, (260 / 180) * Math.PI, 24), ...arc(620, 500, 250, 250, (250 / 180) * Math.PI, (110 / 180) * Math.PI, 20)), BLACK, 1), paint(280, 500, YELLOW)],
  star: [ink(star(500, 520, 360), BLACK, 1), paint(500, 520, YELLOW)],
  cloud: [ink(line(...arc(330, 560, 140, 140, 0.5 * Math.PI, 1.5 * Math.PI, 12), ...arc(470, 420, 160, 160, Math.PI, 2 * Math.PI, 14), ...arc(660, 480, 150, 150, 1.3 * Math.PI, 2.5 * Math.PI, 14), [330, 700]), BLACK, 1), paint(500, 550, SKY)],
  rain: [ink(line(...arc(330, 380, 130, 130, 0.5 * Math.PI, 1.5 * Math.PI, 12), ...arc(470, 260, 150, 150, Math.PI, 2 * Math.PI, 14), ...arc(650, 320, 140, 140, 1.3 * Math.PI, 2.5 * Math.PI, 14), [330, 510]), BLACK, 1), paint(500, 390, GREY), ...[[320, 600], [460, 640], [600, 600], [380, 760], [540, 780], [680, 740]].map(([x, y]) => ink(line([x!, y!], [x! - 25, y! + 70]), BLUE, 2))],
  rainbow: [RED, ORANGE, YELLOW, GREEN, BLUE, PURPLE].map((c, i) => ink(arc(500, 760, 400 - i * 45, 400 - i * 45, Math.PI, TAU, 30), c, 2)).flat(),
  lightning: [ink(closed([560, 100], [300, 520], [480, 520], [380, 900], [700, 420], [520, 420], [660, 100]), BLACK, 1), paint(500, 420, YELLOW)],
  snowman: [ink(ring(500, 720, 190), BLACK, 1), ink(ring(500, 420, 140), BLACK, 1), ink(ring(500, 200, 100), BLACK, 1), ink(ring(465, 185, 12), BLACK, 1), ink(ring(535, 185, 12), BLACK, 1), ink(closed([500, 215], [580, 235], [500, 240]), ORANGE, 1), ink(line([370, 400], [220, 300]), BROWN, 2), ink(line([630, 400], [780, 300]), BROWN, 2), ...[380, 450, 680].map((y) => ink(ring(500, y, 18), BLACK, 1))],
  tree: [ink(closed([450, 900], [450, 640], [550, 640], [550, 900]), BLACK, 1), paint(500, 780, BROWN), ink(closed(...arc(500, 420, 280, 240, 0.6 * Math.PI, 2.4 * Math.PI, 30)), BLACK, 1), paint(500, 400, GREEN)],
  flower: [...[0, 1, 2, 3, 4].map((i) => { const t = (i / 5) * TAU - Math.PI / 2; return ink(ring(500 + 150 * Math.cos(t), 360 + 150 * Math.sin(t), 95), BLACK, 1); }), ...[0, 1, 2, 3, 4].map((i) => { const t = (i / 5) * TAU - Math.PI / 2; return paint(500 + 190 * Math.cos(t), 360 + 190 * Math.sin(t), PINK); }), ink(ring(500, 360, 80), BLACK, 1), paint(500, 360, YELLOW), ink(line([500, 520], [500, 920]), GREEN, 2), ink(closed([500, 760], [640, 680], [600, 760]), GREEN, 1), paint(590, 735, GREEN)],
  cactus: [ink(closed([440, 880], [440, 250], [500, 190], [560, 250], [560, 880]), BLACK, 1), paint(500, 500, GREEN), ink(line([440, 560], [330, 560], [300, 520], [300, 380], [340, 380], [350, 500], [440, 500]), BLACK, 1), paint(320, 450, GREEN), ink(line([560, 480], [670, 480], [700, 440], [700, 330], [660, 330], [650, 420], [560, 420]), BLACK, 1), paint(680, 380, GREEN), ink(closed([380, 880], [620, 880], [600, 950], [400, 950]), BROWN, 1)],
  mushroom: [ink(line(...arc(500, 500, 330, 270, Math.PI, TAU, 30), [170, 500]), BLACK, 1), paint(500, 400, RED), ink(closed([420, 500], [580, 500], [600, 820], [400, 820]), BLACK, 1), paint(500, 660, WHITE), ink(ring(380, 400, 45), WHITE, 1), paint(380, 400, WHITE), ink(ring(560, 330, 55), WHITE, 1), paint(560, 330, WHITE), ink(ring(680, 440, 35), WHITE, 1), paint(680, 440, WHITE)],
  fish: [ink(oval(440, 500, 260, 160), BLACK, 1), paint(440, 520, ORANGE), ink(closed([690, 500], [860, 360], [860, 640]), BLACK, 1), paint(800, 500, ORANGE), ink(ring(300, 460, 25), BLACK, 1), paint(300, 460, BLACK), ink(line([200, 540], [250, 530]), BLACK, 1), ink(arc(470, 500, 40, 110, -1.2, 1.2), BLACK, 1)],
  snail: [ink(line(...Array.from({ length: 50 }, (_, i) => { const t = i / 49 * 3.2 * Math.PI; const r = 40 + t * 35; return [560 + r * Math.cos(t), 480 + r * Math.sin(t)] as [number, number]; })), BROWN, 2), ink(line([200, 760], [850, 760], [900, 700], [880, 640], [800, 620]), BLACK, 1), ink(line([240, 760], [220, 620], [260, 520]), BLACK, 1), ink(line([255, 530], [230, 420]), BLACK, 1), ink(line([265, 530], [310, 430]), BLACK, 1), ink(ring(230, 410, 15), BLACK, 1), ink(ring(312, 420, 15), BLACK, 1)],
  butterfly: [ink(oval(500, 500, 30, 220), BLACK, 1), paint(500, 500, BLACK), ink(oval(330, 380, 170, 140), BLACK, 1), paint(330, 380, PURPLE), ink(oval(670, 380, 170, 140), BLACK, 1), paint(670, 380, PURPLE), ink(oval(360, 630, 130, 110), BLACK, 1), paint(360, 630, SKY), ink(oval(640, 630, 130, 110), BLACK, 1), paint(640, 630, SKY), ink(line([490, 290], [420, 170]), BLACK, 1), ink(line([510, 290], [580, 170]), BLACK, 1)],
  spider: [ink(ring(500, 540, 150), BLACK, 1), paint(500, 540, BLACK), ink(ring(500, 340, 80), BLACK, 1), paint(500, 340, BLACK), ...[-1, 1].flatMap((side) => [0, 1, 2, 3].map((i) => ink(line([500 + side * 120, 480 + i * 45], [500 + side * 280, 380 + i * 70], [500 + side * 360, 480 + i * 90]), BLACK, 1))), ink(ring(470, 330, 15), WHITE, 1), ink(ring(530, 330, 15), WHITE, 1), ink(line([500, 100], [500, 260]), GREY, 0)],
  snake: [ink(line([180, 780], [300, 650], [450, 700], [550, 800], [700, 760], [760, 600], [640, 480], [480, 470], [400, 360], [480, 240], [640, 230]), GREEN, 3), ink(ring(690, 230, 70), GREEN, 2), paint(690, 230, GREEN), ink(ring(710, 210, 12), BLACK, 1), ink(line([760, 240], [830, 250], [860, 220]), RED, 1), ink(line([830, 250], [860, 280]), RED, 1)],
  heart: [ink(line([500, 820], [230, 560], ...arc(350, 380, 150, 150, 0.8 * Math.PI, 2 * Math.PI, 14), ...arc(650, 380, 150, 150, Math.PI, 2.2 * Math.PI, 14), [500, 820]), BLACK, 1), paint(500, 550, RED)],
  diamond: [ink(closed([300, 300], [700, 300], [840, 450], [500, 860], [160, 450]), BLACK, 1), ink(line([160, 450], [840, 450]), BLACK, 1), ink(line([300, 300], [400, 450], [500, 860], [600, 450], [700, 300]), BLACK, 1), paint(250, 420, SKY), paint(500, 600, SKY), paint(500, 380, SKY)],
  arrow: [ink(line([150, 700], [780, 300]), BROWN, 2), ink(closed([780, 300], [690, 300], [850, 220], [770, 390]), BLACK, 1), paint(770, 300, GREY), ink(line([150, 700], [110, 620]), RED, 2), ink(line([150, 700], [80, 740]), RED, 2), ink(line([190, 675], [150, 600]), RED, 2), ink(line([190, 675], [120, 720]), RED, 2)],
  flag: [ink(line([250, 900], [250, 120]), BROWN, 2), ink(line([250, 150], [450, 110], [600, 190], [780, 150], [780, 450], [600, 490], [450, 410], [250, 450]), BLACK, 1), paint(500, 300, RED)],
  ghost: [ink(line([270, 800], ...arc(500, 420, 230, 260, Math.PI, TAU, 24), [730, 800], [660, 740], [590, 800], [500, 740], [420, 800], [340, 740], [270, 800]), BLACK, 1), paint(500, 500, WHITE), ink(oval(420, 420, 35, 50), BLACK, 1), paint(420, 420, BLACK), ink(oval(580, 420, 35, 50), BLACK, 1), paint(580, 420, BLACK), ink(oval(500, 560, 45, 55), BLACK, 1)],
  sailboat: [ink(closed([180, 640], [820, 640], [700, 800], [300, 800]), BLACK, 1), paint(500, 720, BROWN), ink(line([500, 640], [500, 140]), BLACK, 2), ink(closed([520, 160], [520, 600], [800, 600]), BLACK, 1), paint(600, 500, WHITE), ink(closed([480, 220], [480, 600], [250, 600]), BLACK, 1), paint(420, 520, RED), ink(line([100, 840], [220, 810], [340, 850], [460, 815], [580, 850], [700, 815], [820, 850], [920, 820]), BLUE, 2)],
  car: [ink(closed([140, 620], [140, 500], [300, 480], [380, 340], [640, 340], [740, 480], [860, 520], [860, 620]), BLACK, 1), paint(500, 560, RED), ink(closed([400, 360], [500, 360], [500, 470], [330, 470]), BLACK, 1), paint(450, 420, SKY), ink(closed([530, 360], [620, 360], [700, 470], [530, 470]), BLACK, 1), paint(590, 420, SKY), ink(ring(300, 640, 80), BLACK, 2), paint(300, 640, GREY), ink(ring(700, 640, 80), BLACK, 2), paint(700, 640, GREY)],
  rocket: [ink(line([420, 720], [420, 360], [500, 140], [580, 360], [580, 720], [420, 720]), BLACK, 1), paint(500, 500, WHITE), ink(ring(500, 400, 50), BLACK, 1), paint(500, 400, SKY), ink(closed([420, 560], [320, 740], [420, 700]), BLACK, 1), paint(395, 660, RED), ink(closed([580, 560], [680, 740], [580, 700]), BLACK, 1), paint(605, 660, RED), ink(closed([440, 730], [560, 730], [500, 900]), ORANGE, 1), paint(500, 770, YELLOW)],
  bell: [ink(line([290, 740], [330, 640], [340, 440], ...arc(500, 440, 160, 190, Math.PI, TAU, 16), [660, 640], [710, 740], [290, 740]), BLACK, 1), paint(500, 560, YELLOW), ink(ring(500, 790, 50), BLACK, 1), paint(500, 790, BROWN), ink(arc(500, 230, 50, 40, Math.PI, TAU), BLACK, 2)],
  bone: [ink(line([300, 440], [700, 440], ...arc(760, 400, 70, 70, 0.75 * Math.PI, 2 * Math.PI, 10), ...arc(760, 600, 70, 70, 0, 1.25 * Math.PI, 10), [700, 560], [300, 560], ...arc(240, 600, 70, 70, 1.75 * Math.PI, 3 * Math.PI, 10), ...arc(240, 400, 70, 70, Math.PI, 2.25 * Math.PI, 10), [300, 440]), BLACK, 1), paint(500, 500, WHITE)],
  eye: [ink(line([150, 500], ...arc(500, 700, 420, 330, 1.25 * Math.PI, 1.75 * Math.PI, 18), [850, 500], ...arc(500, 300, 420, 330, 0.25 * Math.PI, 0.75 * Math.PI, 18), [150, 500]), BLACK, 1), paint(250, 500, WHITE), ink(ring(500, 500, 140), BLACK, 1), paint(500, 420, BLUE), ink(ring(500, 500, 60), BLACK, 1), paint(500, 500, BLACK)],
  donut: [ink(ring(500, 500, 300), BLACK, 1), ink(ring(500, 500, 100), BLACK, 1), ink(line(...arc(500, 500, 250, 250, 0, TAU, 20)), PINK, 3), paint(500, 290, PINK), ...[[400, 300, BLUE], [620, 330, YELLOW], [330, 560, GREEN], [650, 620, BLUE], [480, 700, YELLOW]].map(([x, y, c]) => ink(line([x!, y!], [x! + 30, y! + 25]), c!, 1))],
  egg: [ink(oval(500, 530, 240, 320), BLACK, 1), paint(500, 530, WHITE), ink(arc(430, 420, 60, 120, Math.PI * 1.05, Math.PI * 1.45), GREY, 1)],
  igloo: [ink(line([150, 760], ...arc(500, 760, 350, 380, Math.PI, TAU, 30), [150, 760]), BLACK, 1), paint(400, 600, WHITE), ...[[180, 640, 820, 640], [230, 520, 770, 520], [320, 420, 680, 420]].map(([a, b, c, d]) => ink(line([a!, b!], [c!, d!]), SKY, 1)), ink(closed(...arc(500, 760, 100, 130, Math.PI, TAU, 12)), BLACK, 1), paint(500, 720, NAVY)],
  volcano: [ink(closed([120, 860], [420, 380], [580, 380], [880, 860]), BLACK, 1), paint(500, 700, BROWN), ink(line([420, 380], [470, 460], [520, 390], [560, 450], [580, 380]), RED, 2), ink(line([450, 370], [400, 240], [480, 270], [500, 150], [540, 260], [620, 220], [560, 370]), RED, 1), paint(500, 300, ORANGE), ink(oval(420, 120, 60, 40), GREY, 1), ink(oval(560, 80, 80, 50), GREY, 1)],
  mountain: [ink(closed([80, 860], [380, 260], [560, 600], [680, 420], [920, 860]), BLACK, 1), paint(400, 750, GREY), ink(line([320, 380], [360, 420], [400, 380], [440, 400], [380, 260], [320, 380]), BLACK, 1), paint(380, 330, WHITE)],
  island: [ink(line(...arc(500, 760, 320, 110, Math.PI, TAU, 20), [180, 760]), BLACK, 1), paint(500, 720, YELLOW), ink(line([520, 670], [540, 500], [520, 320]), BROWN, 3), ...[[300, 330], [400, 220], [640, 220], [740, 340]].map(([x, y]) => ink(line([520, 320], [(520 + x!) / 2, y! - 60], [x!, y!]), GREEN, 3)), ink(line([80, 800], [200, 780], [320, 820], [440, 790], [560, 820], [680, 790], [800, 820], [920, 790]), BLUE, 2)],
  wheel: [ink(ring(500, 500, 320), BLACK, 3), ink(ring(500, 500, 260), BLACK, 1), ink(ring(500, 500, 50), BLACK, 2), ...Array.from({ length: 8 }, (_, i) => { const t = (i / 8) * TAU; return ink(line([500 + 55 * Math.cos(t), 500 + 55 * Math.sin(t)], [500 + 255 * Math.cos(t), 500 + 255 * Math.sin(t)]), BLACK, 1); })],
  trophy: [ink(line([320, 220], [680, 220], [660, 420], ...arc(500, 420, 160, 160, 0, Math.PI, 14), [320, 220]), BLACK, 1), paint(500, 380, YELLOW), ink(arc(320, 330, 90, 90, 0.5 * Math.PI, 1.5 * Math.PI), BLACK, 2), ink(arc(680, 330, 90, 90, -0.5 * Math.PI, 0.5 * Math.PI), BLACK, 2), ink(line([500, 580], [500, 720]), BLACK, 3), ink(closed([360, 720], [640, 720], [640, 820], [360, 820]), BLACK, 1), paint(500, 770, BROWN)],
  bed: [ink(closed([150, 560], [850, 560], [850, 700], [150, 700]), BLACK, 1), paint(500, 630, BLUE), ink(line([150, 380], [150, 820]), BROWN, 3), ink(line([850, 520], [850, 820]), BROWN, 3), ink(oval(270, 520, 90, 45), BLACK, 1), paint(270, 520, WHITE)],
  chair: [ink(line([340, 180], [340, 860]), BROWN, 3), ink(line([340, 520], [680, 520]), BROWN, 3), ink(line([680, 520], [680, 860]), BROWN, 3), ink(line([340, 260], [520, 260]), BROWN, 2), ink(line([340, 380], [520, 380]), BROWN, 2)],
  door: [ink(closed([320, 120], [680, 120], [680, 900], [320, 900]), BLACK, 1), paint(500, 500, BROWN), ink(closed([380, 200], [620, 200], [620, 440], [380, 440]), BLACK, 1), ink(ring(620, 540, 25), BLACK, 1), paint(620, 540, YELLOW)],
};

/** The things a computer player can draw. */
export const DRAWABLE: readonly string[] = Object.keys(DRAWINGS);

/** Whether a computer player can draw this. */
export const canDraw = (word: string) => Object.hasOwn(DRAWINGS, word);

/** How many strokes a computer player's drawing of this has, or 0 if it can't draw it. */
export const strokesToDraw = (word: string) => DRAWINGS[word]?.length ?? 0;

const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)));

/** How far apart a hand's points are, along a line (in thousandths of the page). */
const SPACING = 16;
/** How fast a hand draws, in thousandths of the page a millisecond, give or take. */
const SPEED = 0.75;

/** A stroke's points, placed on the page (shifted and scaled for this drawing). */
const placed = (sketch: Sketch, shift: { dx: number; dy: number; k: number }): [number, number][] =>
  sketch.at.map(([x, y]) => [500 + (x - 500) * shift.k + shift.dx, 500 + (y - 500) * shift.k + shift.dy]);

/** How long a line is, along its points. */
const lengthOf = (pts: [number, number][]) => pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1]), 0);

/**
 * A line as a hand draws it: points every so often along it, drifting slowly to one side and back
 * (a wave or two of a few thousandths, not a jitter on every point), a straight run bowing a little,
 * and a shape that comes back to where it began going a touch past its start, so it's closed (the
 * paint pot needs it closed) the way a quick hand closes it.
 */
function byHand(pts: [number, number][], rand: () => number): [number, number][] {
  if (pts.length < 2) return pts;
  const shut = Math.hypot(pts[0]![0] - pts.at(-1)![0], pts[0]![1] - pts.at(-1)![1]) < 2;
  // Going past the start of a closed shape: the first stretch again, a bit of it.
  const path = shut && pts.length > 2 ? [...pts, pts[1]!].slice(0) : pts;
  const out: [number, number][] = [];
  const total = lengthOf(path);
  // A long line drifts more, and back and forth more often; a short one hardly at all (a rung, a ray).
  const wave = Math.min(3 + rand() * 4, total * 0.016);
  const waves = 0.5 + rand() * (total > 600 ? 1.5 : 0.5);
  const phase = rand() * Math.PI * 2;
  const bow = (rand() - 0.5) * Math.min(30, total * 0.04);
  let gone = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, ay] = path[i]!;
    const [bx, by] = path[i + 1]!;
    const seg = Math.hypot(bx - ax, by - ay);
    if (!seg) continue;
    const nx = -(by - ay) / seg;
    const ny = (bx - ax) / seg;
    const steps = Math.max(1, Math.round(seg / SPACING));
    // The last stretch past the start of a closed shape is cut short: a little over, not round again.
    const isOver = shut && i === path.length - 2;
    const upTo = isOver ? Math.max(1, Math.round(steps * 0.35)) : steps;
    for (let s = i === 0 ? 0 : 1; s <= upTo; s++) {
      const f = s / steps;
      const along = (gone + seg * f) / total;
      // Drift (slow waves along the whole line) and, on a two-point line, a bow in the middle. An
      // open line's ends stay where they were meant to be (the drift fades out towards them), so a
      // shape made of two strokes meeting (an umbrella's canopy and its edge) still meets.
      const ends = shut ? 1 : Math.sin(Math.min(1, along) * Math.PI);
      const off = wave * Math.sin(phase + along * Math.PI * 2 * waves) * ends + (pts.length === 2 ? bow * Math.sin(along * Math.PI) : 0);
      out.push([ax + (bx - ax) * f + nx * off, ay + (by - ay) * f + ny * off]);
    }
    gone += seg;
  }
  return out;
}

/** How long a hand takes over this stroke of a drawing, in ms (none for a fill: that's a tap). */
export function strokeMs(word: string, n: number, shift: { dx: number; dy: number; k: number }): number {
  const sketch = DRAWINGS[word]?.[n];
  if (!sketch || sketch.fill) return 0;
  return Math.round(160 + lengthOf(placed(sketch, shift)) / SPEED);
}

/**
 * The `n`th stroke of a computer player's drawing of `word`, as a hand draws it (`rand` for its
 * wobble): the whole picture shifted and scaled by `shift`, the same for all its strokes.
 */
export function drawingStroke(word: string, n: number, rand: () => number, shift: { dx: number; dy: number; k: number }): WordStroke | null {
  const sketch = DRAWINGS[word]?.[n];
  if (!sketch) return null;
  const at = placed(sketch, shift);
  if (sketch.fill) {
    const [x, y] = at[0]!;
    // A tap a little this way or that inside the shape.
    return { points: [clamp(x + (rand() - 0.5) * 16), clamp(y + (rand() - 0.5) * 16)], color: sketch.color, size: 0, fill: true };
  }
  const points = byHand(at, rand).flatMap(([x, y]) => [clamp(x), clamp(y)]);
  // Never more points than a stroke may have.
  const kept = points.length > STROKE_POINTS * 2 ? points.slice(0, STROKE_POINTS * 2) : points;
  const size = Math.min(CANVAS_SIZES.length - 1, sketch.size ?? 1);
  // Quicker or slower than usual, by a little.
  const ms = Math.max(1, Math.min(60_000, Math.round(strokeMs(word, n, shift) * (0.8 + rand() * 0.5))));
  return { points: kept, color: sketch.color, size, ms };
}
