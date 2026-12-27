/**
 * Reads a written or spoken mechanics problem, solves it with the standard formulas and builds the matching scene,
 * so the answer can be simulated and measured. Pure: no DOM, no network, no model.
 * Anything it cannot fully account for returns undefined; it never guesses past an unused number.
 */
import { emptyScene, LIMITS, validateScene } from './scene.ts';
import type { Scene, SceneObject, Vec3 } from './scene.ts';
import { DT, Physics } from './engine.ts';
import type { Sample } from './engine.ts';
import { object } from './examples.ts';
import { readFormula, show } from './formulas.ts';
import { ZERO } from './math.ts';

export type Dim = 'length' | 'speed' | 'angle' | 'mass' | 'time' | 'accel' | 'force' | 'stiffness' | 'area' | 'density' | 'rate' | 'turns' | 'energy' | 'power' | 'impulse' | 'number';
export interface Quantity { value: number; dim: Dim; raw: string; before: string; after: string; index: number; used: boolean }
interface World { name: string; where: string; g: number }
/** What the simulation must reach. `expected` is in simulated units; divide by the scales to get real ones. */
export interface Finish { label: string; id: string; kind: 'travel' | 'land' | 'peak' | 'period' | 'speed' | 'rebound'; axis: Vec3; distance: number; expected: number; range?: number }
export interface Problem { formula?: boolean; answer: string; why: string; scene?: Scene; seconds: number; finishes: Finish[]; lengthScale: number; timeScale: number }
export type ProblemReading = { solved: Problem } | { ask: string; unit?: string };

const WORLDS: [RegExp, string, string, number][] = [
  [/\b(?:earth|normal gravity|regular gravity)\b/, 'Earth', 'on Earth', 9.81], [/\b(?:moon|lunar)\b/, 'Moon', 'on the Moon', 1.62], [/\bmars\b/, 'Mars', 'on Mars', 3.71],
  [/\bmercury\b/, 'Mercury', 'on Mercury', 3.7], [/\bvenus\b/, 'Venus', 'on Venus', 8.87], [/\bjupiter\b/, 'Jupiter', 'on Jupiter', 24.79],
  [/\bsaturn\b/, 'Saturn', 'on Saturn', 10.44], [/\buranus\b/, 'Uranus', 'on Uranus', 8.87], [/\bneptune\b/, 'Neptune', 'on Neptune', 11.15], [/\bpluto\b/, 'Pluto', 'on Pluto', .62],
];
const LENGTHS = 'km|kilomet(?:er|re)s?|cm|centimet(?:er|re)s?|mm|millimet(?:er|re)s?|met(?:er|re)s?|ft|feet|foot|inch(?:es)?|in(?=\\s*(?:[,.;)]|$|long|high|tall|wide|in\\b))|yards?|yd|miles?|m';
const UNITS: [Dim, string, (unit: string) => number][] = [
  ['density', 'kg\\s*\\/\\s*m(?:\\^?3|³)', () => 1],
  ['area', '(?:cm(?:\\^?2|²)|square centimet(?:er|re)s?)', () => 1e-4], ['area', '(?:m(?:\\^2|²)|square met(?:er|re)s?)', () => 1],
  ['accel', '(?:m\\s*\\/\\s*s(?:\\s*\\/\\s*s|\\^?2|²)|met(?:er|re)s? per second(?: squared| per second)|ft\\s*\\/\\s*s(?:\\^?2|²)|feet per second squared)', u => /^f/.test(u) ? .3048 : 1],
  ['speed', '(?:km\\s*\\/\\s*h(?:r|our)?|kph|kmh|kilomet(?:er|re)s? (?:per|an) hour)', () => 1 / 3.6], ['speed', '(?:mph|mi\\s*\\/\\s*hr?|miles? (?:per|an) hour)', () => .44704],
  ['speed', '(?:ft\\s*\\/\\s*s|fps|(?:feet|foot) (?:per|a) second)', () => .3048], ['speed', '(?:cm\\s*\\/\\s*s|centimet(?:er|re)s? per second)', () => .01], ['speed', '(?:m\\s*\\/\\s*s(?:ec)?|mps|met(?:er|re)s? (?:per|a) second)', () => 1],
  ['energy', '(?:kj|kilojoules?|j|joules?)', u => /^k/.test(u) ? 1000 : 1],
  ['power', '(?:kw|kilowatts?|w|watts?)', u => /^k/.test(u) ? 1000 : 1],
  ['impulse', '(?:(?:ns|n(?:ewtons?)?[\\s·⋅*.-]+s)(?:ec(?:ond)?s?)?|kg[\\s·⋅*]*m\\s*\\/\\s*s)', () => 1],
  ['rate', '(?:hz|rps|times (?:per|each|a|every) second|(?:rev(?:olution)?s?|turns?|rotations?)\\s*(?:\\/\\s*s(?:ec)?|(?:per|each|a) second))', () => 2 * Math.PI],
  ['rate', '(?:rpm|times (?:per|each|a|every) minute|(?:rev(?:olution)?s?|turns?|rotations?)\\s*(?:\\/\\s*min|per minute))', () => Math.PI / 30], ['rate', '(?:rad(?:ian)?s?\\s*(?:\\/\\s*s(?:ec)?|(?:per|each|a) second))', () => 1],
  ['turns', '(?:rev(?:olution)?s?|turns?|rotations?)', () => 1],
  ['stiffness', '(?:n\\s*\\/\\s*cm)', () => 100], ['stiffness', '(?:n\\s*\\/\\s*m|newtons? (?:per|a) met(?:er|re))', () => 1],
  ['mass', '(?:kg|kilos?|kilograms?|lbs?|pounds?|oz|ounces?|tons?|tonnes?|grams?|g)', u => /^k/.test(u) ? 1 : /^(?:l|p)/.test(u) ? .45359237 : /^o/.test(u) ? .0283495 : /^t/.test(u) ? 1000 : .001],
  ['angle', '(?:°|º|deg(?:ree)?s?|rad(?:ian)?s?)', u => /^r/.test(u) ? 1 : Math.PI / 180],
  ['force', '(?:kn|kilonewtons?)', () => 1000], ['force', '(?:n|newtons?)', () => 1],
  ['time', '(?:ms|milliseconds?|minutes?|mins?|hours?|hrs?|h|seconds?|secs?|s)', u => /^mil|^ms/.test(u) ? .001 : /^m/.test(u) ? 60 : /^h/.test(u) ? 3600 : 1],
  ['length', `(?:${LENGTHS})`, u => /^k/.test(u) ? 1000 : /^c/.test(u) ? .01 : /^(?:mm|milli)/.test(u) ? .001 : /^f/.test(u) ? .3048 : /^in/.test(u) ? .0254 : /^y/.test(u) ? .9144 : /^mile/.test(u) ? 1609.344 : 1],
];
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const UNIT_WORD = '(?=[\\s-]+(?:point |joule|watt|rpm|rps|rad|rev|turns?\\b|rotations?\\b|j\\b|w\\b|n\\b|degrees?|deg|met|feet|foot|ft|inch|kilo|gram|pound|newton|second|minute|hour|mile|yard|centi|milli|km|kg|cm|m\\b|s\\b|lbs?\\b))';

/** Spoken numbers become digits, but only directly before a unit: "one ball" stays a word. */
function digits(text: string): string {
  const one = ONES.join('|'), ten = TENS.join('|');
  const small = (word?: string) => word ? Math.max(0, ONES.indexOf(word)) : 0;
  return text.replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\s+/g, ' ')
    .replace(/(?<![\w.])(-?\d+\.?\d*) to (-?\d+\.?\d*) ?(mph|m\/s|km\/h|kph|ft\/s|miles per hour|meters per second)(?![\w^²\/])/g, '$1 $3 to $2 $3')
    .replace(new RegExp(`\\b(?:(a|${one}) hundred(?: and)?[ -]?)?(?:(${ten})(?:[ -](${one}))?|(${one}))?((?: point (?:${one}))+)?${UNIT_WORD}`, 'g'), (match, hundred, tens, unit, single, point) => {
      if (!hundred && !tens && !single) return match;
      const whole = (hundred ? (hundred === 'a' ? 1 : small(hundred)) * 100 : 0) + (tens ? (TENS.indexOf(tens) + 2) * 10 : 0) + small(unit) + small(single);
      return `${whole}${point ? `.${point.trim().split(/ ?point /).filter(Boolean).map((w: string) => small(w)).join('')}` : ''}`;
    });
}
function quantities(text: string): Quantity[] {
  const found: Quantity[] = [], pattern = /(?<![\w.])-?(?:\d+\.?\d*|\.\d+)/g;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const start = match.index, end = start + match[0].length, tail = text.slice(end);
    let dim: Dim = 'number', size = 1, length = 0;
    for (const [kind, source, factor] of UNITS) {
      const unit = new RegExp(`^[\\s-]*(${source})(?![a-z0-9²³^/])`).exec(tail);
      if (unit) { dim = kind; size = factor(unit[1]!); length = unit[0].length; break; }
    }
    const raw = text.slice(start, end + length), previous = found.at(-1);
    if (dim === 'length' && previous?.dim === 'length' && /f(?:t|eet|oot)$/.test(previous.raw) && /in(?:ch(?:es)?)?$/.test(raw) && /^(?: and)? ?$/.test(text.slice(previous.index + previous.raw.length, start))) {
      previous.value += Number(match[0]) * size; previous.raw = text.slice(previous.index, end + length); previous.after = text.slice(end + length, end + length + 45); continue;
    }
    found.push({ value: Number(match[0]) * size, dim, raw, index: start, used: false, before: text.slice(Math.max(0, start - 45), start), after: text.slice(end + length, end + length + 45) });
    pattern.lastIndex = Math.max(end, end + length);
  }
  return found;
}

const degrees = (radians: number) => `${show(radians * 180 / Math.PI)}°`;
/** Largest 1, 2 or 5 times a power of ten that is not above the value. */
const nice = (value: number): number => { const power = 10 ** Math.floor(Math.log10(value) + 1e-9), lead = value / power; return (lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * power; };

/** Real motion is kept at real size and speed when it fits the bench. Otherwise it is a true scale model. */
function scales(span: number, seconds: number, speed: number, acceleration: number): { k: number; q: number } {
  const k = span >= 1.5 && span <= 24 ? 1 : nice((span > 24 ? 24 : 6) / span);
  let q = seconds > 14 ? nice(12 / seconds) : seconds < .8 ? Math.max(1, nice(2.4 / seconds)) : 1;
  q = Math.max(q, speed * k / 42, Math.sqrt(acceleration * k / 28));
  return { k, q };
}
const BUILT = 'Built from your question. To compare another world, ask the question again and name both worlds.';
/** Question scenes can hold several gravities or a scale model, so changing the one scene gravity would be wrong. */
export const isProblemScene = (scene: Scene): boolean => scene.assumptions[0] === BUILT;
const X: Vec3 = { x: 1, y: 0, z: 0 }, DOWN: Vec3 = { x: 0, y: -1, z: 0 }, UP: Vec3 = { x: 0, y: 1, z: 0 };
const turnZ = (angle: number) => ({ x: 0, y: 0, z: Math.sin(angle / 2), w: Math.cos(angle / 2) });
const join = (parts: string[]) => parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

class Setup {
  scene: Scene; worlds: World[]; k: number; q: number; top: number;
  constructor(name: string, worlds: World[], k: number, q: number, weightless = false) {
    this.scene = emptyScene(name); this.worlds = worlds; this.k = k; this.q = q;
    this.top = weightless ? 0 : Math.max(...worlds.map(w => w.g)) * k / q ** 2;
    this.scene.gravity = { x: 0, y: -this.top, z: 0 };
  }
  /** Lanes share one clock. A lane with weaker gravity gets the exact constant lift that leaves that world's gravity. */
  add(body: SceneObject, world?: World): SceneObject {
    this.scene.objects.push(body);
    if (world && !body.fixed && this.top) this.push(body, { x: 0, y: body.mass * (this.top - world.g * this.k / this.q ** 2), z: 0 }, 'gravity');
    return body;
  }
  push(body: SceneObject, vector: Vec3, name: string): void {
    if (Math.hypot(vector.x, vector.y, vector.z) > 1e-9) this.scene.forces.push({ id: `${body.id}-${name}`, body: body.id, vector, torque: { ...ZERO }, frame: 'world' });
  }
  floor(x: number, width: number, friction = .5, restitution = 0, top = -.03): void {
    const depth = Math.min(30, Math.max(6, this.worlds.length * 4 + 2));
    // Just under the finish line, so the finish is crossed cleanly before contact.
    this.scene.objects.push(object('platform', 'floor', { label: 'Ground', position: { x, y: top - .1, z: 0 }, width: Math.min(30, width), height: .2, depth, friction, restitution, fixed: true }));
  }
  /** Keeps a body that finished early on the ground while slower lanes are still moving. */
  stop(x: number): void {
    this.scene.objects.push(object('block', 'stop', { label: 'Ground stop', position: { x, y: .4, z: 0 }, width: .3, height: .9, depth: Math.min(30, Math.max(6, this.worlds.length * 4 + 2)), fixed: true, restitution: 0 }));
  }
  lane(index: number, gap = 3): number { return (index - (this.worlds.length - 1) / 2) * gap; }
  name(world: World, thing: string): string { return this.worlds.length > 1 ? `${world.name} ${thing}` : thing.charAt(0).toUpperCase() + thing.slice(1); }
  done(notes: string[]): Scene {
    if (this.worlds.length > 1) notes.push('All lanes run together. Each weaker-gravity body has a constant upward force, so its weight is exactly that world’s weight.');
    if (this.k !== 1) notes.push(`Scale model: 1 m in the problem is ${show(this.k)} m here.`);
    if (Math.abs(this.q - 1) > 1e-9) notes.push(`Time model: 1 s in the problem is ${show(this.q)} s here.`);
    this.scene.assumptions = [BUILT, ...notes].map(note => note.slice(0, 500));
    return validateScene(this.scene);
  }
}

function circularScene(worlds: World[], r: number, v: number) {
  const T = 2 * Math.PI * r / v, k = 2.5 / r, q = Math.max(T < 1.5 ? 3 / T : T > 10 ? 8 / T : 1, v * k / 20), setup = new Setup('Motion in a circle', worlds, k, q, true), turn = 2 * Math.PI / (T * q);
  setup.add(object('block', 'center', { label: 'Center', fixed: true, position: { x: 0, y: 1, z: 0 }, width: .25, height: .25, depth: .25 }));
  setup.add(object('ball', 'mover', { label: 'Moving body', position: { x: 2.5, y: 1, z: 0 }, width: .6, height: .6, depth: .6, friction: 0, velocity: { x: 0, y: 0, z: -turn * 2.5 }, angularVelocity: { x: 0, y: turn, z: 0 } }));
  setup.scene.constraints.push({ id: 'tether', type: 'hinge', bodyA: 'center', bodyB: 'mover', anchorA: { ...ZERO }, anchorB: { x: -2.5, y: 0, z: 0 }, axisA: { ...UP }, axisB: { ...UP } });
  return { setup, T, q };
}

function springScene(worlds: World[], stretch: number, w: number) {
  const T = 2 * Math.PI / w;
  const q = Math.max(T < 1 ? 2 / T : T > 9 ? 9 / T : 1, w / 12), setup = new Setup('Mass on a spring', worlds, 1 / stretch, q, true), rate = w / q;
  setup.add(object('block', 'wall', { label: 'Wall', fixed: true, position: { x: -3, y: 1, z: 0 }, width: .3, height: 1.4, depth: 1.4 }));
  setup.add(object('ball', 'mass', { label: 'Mass', position: { x: 1, y: 1, z: 0 }, width: .8, height: .8, depth: .8, friction: 0 }));
  setup.scene.constraints.push({ id: 'spring', type: 'spring', bodyA: 'wall', bodyB: 'mass', anchorA: { ...ZERO }, anchorB: { ...ZERO }, length: 3, stiffness: rate ** 2, damping: 0 });
  return { setup, rate };
}

const INSTANT = /^(?:make|set|change|increase|decrease|raise|lower|move|rotate|add|remove|delete|turn|double|halve|resize|scale|put|give|attach|connect|select|tilt)\b/;
const ASKS = /\?|\b(?:how (?:long|far|fast|high|much|many|tall|big|hard|heavy)|what|when|find|calculate|determine|compute|solve|convert|express|which|time (?:taken|it takes)|will it take|simulate|show me)\b/;
const OUTSIDE = /°\s*[cf]\b|\b(?:bank(?:ed|ing)|charges?|electric\w*|magnet\w*|current|volt\w*|circuits?|batter(?:y|ies)|resistors?|ohms?|amps?|amperes?|capacitors?|temperature\w*|thermal|heat\w*|cooling|kelvin|celsius|fahrenheit|gas|wind|water|river|boat|buoyan\w*|float\w*|fluid|lens|light|wave\w*|same time as|torque|ladder|rocket|tension in each)\b/;

/** scenesOnly skips the direct formulas, so their answers can borrow a scene the older builders already make. */
export function readProblem(input: string, scenesOnly = false): ProblemReading | undefined {
  const text = digits(input.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"')).trim();
  const all = quantities(text), asks = ASKS.test(text);
  const timeOnly = /\ban? \w+\b.*\b(?:falls?|fell|dropped)\b|\b(?:pendulum|satellite)\b.*\bperiod\b/.test(text) && all.some(q => q.dim === 'time');
  if (!all.some(q => q.dim !== 'number' && q.dim !== 'time') && !timeOnly || OUTSIDE.test(text) || !asks && INSTANT.test(text)) return undefined;
  const has = (pattern: RegExp) => pattern.test(text);
  const pick = (dim: Dim, test: (q: Quantity) => boolean = () => true): Quantity | undefined => { const q = all.find(q => q.dim === dim && !q.used && test(q)); if (q) q.used = true; return q; };
  const near = (before: RegExp, after?: RegExp) => (q: Quantity) => before.test(q.before) || !!after?.test(q.after);
  const imperial = all.some(q => /(?:ft|feet|foot|inch|mile|mph|yard|\bin)/.test(q.raw));
  const metres = (n: number) => `${show(n)} m${imperial ? ` (${show(n / .3048)} ft)` : ''}`;
  const road = !imperial && all.some(q => /km|kph|kilomet/.test(q.raw));
  const speed = (n: number) => `${show(n)} m/s${road ? ` (${show(n * 3.6)} km/h)` : imperial ? ` (${show(n / .44704)} mph)` : ''}`;

  const customG = pick('accel', near(/(?:\bg|gravity|gravitational (?:acceleration|field))\s*(?:is|of|=|as|to be|at)?\s*(?:about |around )?$/));
  let worlds: World[] = customG ? [{ name: 'Here', where: `with gravity ${show(customG.value)} m/s²`, g: Math.abs(customG.value) }]
    : WORLDS.map(([pattern, name, where, g]) => ({ name, where, g, at: text.search(pattern) })).filter(w => w.at >= 0).sort((a, b) => a.at - b.at).map(({ name, where, g }) => ({ name, where, g }));
  if (!worlds.length) worlds = [{ name: 'Earth', where: 'on Earth', g: 9.81 }];
  if (worlds.length > 4 || worlds.some(w => w.g < .1 || w.g > 28)) return undefined;
  const many = worlds.length > 1;
  const each = (line: (g: number) => string) => worlds.map(w => many ? `${w.name}: ${line(w.g)}` : `${line(w.g).replace(/^[a-z]/, c => c.toUpperCase())}${w.name === 'Earth' && !has(/\bearth\b/) ? '' : ` ${w.where}`}`).join('\n');

  const formula = scenesOnly ? undefined : readFormula(text, all, worlds[0]!.g, many);
  if (formula === null) return undefined;
  if (formula) {
    const { answer, why, motion } = formula;
    const solved: Problem = { answer, why, formula: true, seconds: 0, finishes: [], lengthScale: 1, timeScale: 1 };
    const animate = (setup: Setup, note: string, finish: Finish) => {
      solved.scene = setup.done([note]); solved.lengthScale = setup.k; solved.timeScale = setup.q;
      solved.seconds = finish.kind === 'period' ? 1.35 * finish.expected : 3;
      solved.finishes.push(finish);
    };
    if (motion?.kind === 'circle') {
      const { setup, T, q } = circularScene(worlds, motion.radius, motion.speed);
      animate(setup, 'The moving ball marks a point on the rim.', { label: '', id: 'mover', kind: 'period', axis: X, distance: 2.5, expected: T * q });
    } else if (motion?.kind === 'spring') {
      const { setup, rate } = springScene(worlds, motion.stretch, Math.sqrt(motion.stiffness / motion.mass));
      animate(setup, 'Equivalent horizontal oscillation around equilibrium, scaled to the same period.', { label: '', id: 'mass', kind: 'period', axis: X, distance: 1, expected: 2 * Math.PI / rate });
    } else if (motion?.kind === 'steady' && motion.speed && motion.mass >= LIMITS.massMin && motion.mass <= LIMITS.massMax) {
      const k = nice(6 / motion.speed), v = motion.speed * k, setup = new Setup('Steady motion', worlds, k, 1, true);
      setup.add(object('block', 'mover', { label: 'Moving body', position: { x: -1.5 * v, y: .5, z: 0 }, mass: motion.mass, velocity: { x: v, y: 0, z: 0 } }));
      animate(setup, 'The body moves freely at constant speed.', { label: '', id: 'mover', kind: 'speed', axis: X, distance: 0, expected: v });
    }
    // A scale in an elevator or a book on a shelf must not borrow a picture of something else.
    if (!solved.scene && /^(?:Acceleration|Force|Mass|Kinetic energy)\b/.test(answer)) {
      const built = readProblem(input, true);
      if (built && 'solved' in built && built.solved.scene) return { solved: { ...built.solved, answer, why } };
    }
    return { solved };
  }

  // Sizes of the moving body never change these answers unless a formula below asks for them.
  const area = pick('area'), airDensity = pick('density');
  const size = pick('length', near(/\b(?:radius|diameter)\s*(?:is|of|=)?\s*$/, /^\s*(?:in )?(?:radius|diameter|wide)\b/));
  const isRadius = !!size && !/diameter|wide/.test(size.before.slice(-14) + size.after.slice(0, 14));
  const smooth = has(/\b(?:frictionless|no friction|without friction|smooth|(?:ignor\w+|neglect\w*) friction|friction (?:is |can be )?(?:ignored|negligible|neglected))\b/);
  const muQuantity = pick('number', near(/(?:\bmu|μ|µ|friction)[^.,;?]{0,32}$/)), mu = muQuantity?.value;
  const restitution = pick('number', near(/restitution[^,;?]{0,16}$/))?.value;
  if (mu !== undefined && (mu < 0 || mu > 1.9) || restitution !== undefined && (restitution < 0 || restitution > 1)) return undefined;
  const masses = all.filter(q => q.dim === 'mass'); masses.forEach(q => { q.used = true; });
  const mass = masses[0]?.value;
  if (masses.some(q => !(q.value > 0))) return undefined;
  /** Every number must have a job. A leftover number means the problem says more than was understood. */
  const complete = () => all.every(q => q.used);
  const finish = (solved: Problem): ProblemReading | undefined => complete() ? { solved } : undefined;
  const build = (answer: string, why: (string | false | undefined)[], setup: Setup | undefined, notes: string[], seconds: number, finishes: Finish[]): ProblemReading | undefined => {
    if (!complete()) return undefined;
    const fits = setup && seconds <= LIMITS.seconds - .1;
    return finish({ answer, why: why.filter(Boolean).join('\n'), ...(fits ? { scene: setup.done(notes) } : {}), seconds: Math.max(.2, seconds), finishes: fits ? finishes : [], lengthScale: setup?.k ?? 1, timeScale: setup?.q ?? 1 });
  };
  const weightless = 'The weight does not change this answer. Heavy and light fall at the same rate without air.';
  const HEIGHT = near(/(?:height|elevat\w*|high|tall|altitude|vertical\w*|drop(?:ped|s)?(?: from)?|fall(?:s|ing)?(?: from)?|rises?|above)[^.,;?\d]{0,26}$/, /^\s*(?:high|tall|up\b|above|in height|of height|off the ground|height|elevation|vertical\w*|(?:cliff|building|tower|bridge|roof|table|drop|ledge|balcony)\b)/);
  const LONG = near(/(?:length|long|distance|along|ramp is|slope is)[^.,;?\d]{0,22}$/, /^\s*(?:long|in length|of length|length|along|down the|up the|(?:ramp|slope|incline|hill|slide)\b)/);

  // --- Orbits --------------------------------------------------------------------------------------------------------
  if (has(/\b(?:orbit\w*|satellites?)\b/)) {
    const planet = { Earth: [3.986e14, 6.371e6], Moon: [4.905e12, 1.7374e6], Mars: [4.283e13, 3.3895e6] }[worlds[0]!.name], up = pick('length'), period = up || size ? undefined : pick('time')?.value;
    if (many || !planet || masses.length > 1 || size && !isRadius) return undefined;
    const [pull, ground] = planet as [number, number], r = size ? size.value : up ? up.value + ground : period ? Math.cbrt(pull * (period / (2 * Math.PI)) ** 2) : 0;
    if (!r) return { ask: 'How high is the orbit above the ground, in kilometers?', unit: 'km high' };
    if (r <= ground) return undefined;
    const v = Math.sqrt(pull / r), T = 2 * Math.PI * r / v, setup = new Setup('Orbit', worlds, 5 / r, 10 / T, true), turn = 2 * Math.PI / 10, wide = Math.max(.3, 10 * ground / r - .3);
    setup.add(object('ball', 'planet', { label: worlds[0]!.name, fixed: true, position: { x: 0, y: 5, z: 0 }, width: wide, height: wide, depth: wide }));
    setup.add(object('ball', 'satellite', { label: 'Satellite', position: { x: 5, y: 5, z: 0 }, width: .5, height: .5, depth: .5, friction: 0, velocity: { x: 0, y: 0, z: -turn * 5 }, angularVelocity: { x: 0, y: turn, z: 0 } }));
    setup.scene.constraints.push({ id: 'pull', type: 'hinge', bodyA: 'planet', bodyB: 'satellite', anchorA: { ...ZERO }, anchorB: { x: -5, y: 0, z: 0 }, axisA: { ...UP }, axisB: { ...UP } });
    return build(`Orbit speed ${show(v)} m/s (${show(v * 3.6)} km/h).\nOne orbit takes ${show(T / 60)} minutes${T > 7200 ? ` (${show(T / 3600)} hours)` : ''}, at ${show((r - ground) / 1000)} km above the ground.`,
      [`Why: gravity gives exactly the inward pull. v = √(G × planet mass ÷ distance from the center), and that distance is ${show(r / 1000)} km.`, 'The satellite’s weight does not change this.'], setup, ['A light rod stands in for the pull of gravity.'], 13.5,
      [{ label: '', id: 'satellite', kind: 'period', axis: X, distance: 5, expected: 10 }]);
  }

  // --- Two bodies meeting -------------------------------------------------------------------------------------------
  if (has(/\b(?:collid\w*|collision|crash\w* into|rear-ends?|sticks? (?:together|to)|embeds?|lodges?|bumps? into|hits? (?:a|an|another|the)\b.*\b(?:rest|stationary|ball|cart|car|block|puck))\b/) && masses.length === 2) {
    const speeds = all.filter(q => q.dim === 'speed'); if (!speeds.length || speeds.length > 2) return undefined;
    speeds.forEach(q => { q.used = true; });
    const owner = (s: Quantity) => { const at = masses.findLastIndex(m => m.index < s.index); return at < 0 ? 0 : at; };
    const first = owner(speeds[0]!), v = [0, 0]; v[first] = Math.abs(speeds[0]!.value);
    if (speeds[1]) v[1 - first] = (has(/\b(?:opposite|towards? (?:each other|it|the first)|head[- ]on)\b/) || speeds[1].value < 0 ? -1 : 1) * Math.abs(speeds[1].value);
    let order = [first, 1 - first]; if (v[order[0]!]! < v[order[1]!]!) order = order.reverse();
    const [a, b] = order as [number, number], m1 = masses[a]!.value, m2 = masses[b]!.value, u1 = v[a]!, u2 = v[b]!;
    const stick = has(/\b(?:sticks?|stuck|perfectly inelastic|completely inelastic|totally inelastic|couples?|locks?|embeds?|lodges?|join|together after)\b/), elastic = has(/(?<!in)(?<!in-)\belastic(?:ally)?\b/);
    const e = restitution ?? (stick ? 0 : elastic ? 1 : undefined);
    if (e === undefined) return { ask: 'Do they stick together, or bounce apart with no energy lost? Say “stick together” or “elastic”.' };
    const w1 = (m1 * u1 + m2 * u2 - m2 * e * (u1 - u2)) / (m1 + m2), w2 = w1 + e * (u1 - u2);
    const lost = .5 * m1 * u1 ** 2 + .5 * m2 * u2 ** 2 - .5 * m1 * w1 ** 2 - .5 * m2 * w2 ** 2;
    const closing = u1 - u2, { q } = scales(4, 3 / closing, Math.max(u1, Math.abs(u2), Math.abs(w2)), 0), setup = new Setup('Collision', [worlds[0]!], 1, q, true);
    const unit = Math.min(20 / Math.max(m1, m2), Math.max(1, .1 / Math.min(m1, m2)));
    if (Math.min(m1, m2) * unit < LIMITS.massMin) return undefined;
    const hit = 3 / closing * q, total = Math.min(20, hit * 2.2);
    const part = (id: string, label: string, m: number, x: number, u: number) => setup.add(object('ball', id, { label, mass: m * unit, position: { x, y: 1.5, z: 0 }, velocity: { x: u / q, y: 0, z: 0 }, friction: 0, restitution: e }));
    part('a', `${show(m1)} kg`, m1, -4 - u1 * hit / q * .0, u1); part('b', `${show(m2)} kg`, m2, 0, u2);
    const says = (w: number) => Math.abs(w) < 1e-6 ? 'stops' : `moves at ${speed(Math.abs(w))}${w * u1 < 0 ? ' backward' : ''}`;
    return build(e === 0 ? `Together they move at ${speed(Math.abs(w1))}${w1 < -1e-6 ? ', in the direction of the second one' : ''}.` : `The ${show(m1)} kg one ${says(w1)}.\nThe ${show(m2)} kg one ${says(w2)}.`,
      ['Why: total momentum (mass × speed) stays the same.', `Before: ${show(m1)} × ${show(u1)} + ${show(m2)} × ${show(u2)} = ${show(m1 * u1 + m2 * u2)} kg·m/s.`, `Motion energy lost: ${show(Math.max(0, lost))} J.`], setup,
      ['No friction and no gravity along the track.'], total, [{ label: `the ${show(m1)} kg one`, id: 'a', kind: 'speed', axis: X, distance: 0, expected: w1 / q }, { label: `the ${show(m2)} kg one`, id: 'b', kind: 'speed', axis: X, distance: 0, expected: w2 / q }]);
  }
  if (masses.length > 1 && !has(/\b(?:pulley|atwood|fall|drop|dropped|ramp|slope|incline)\b/)) return undefined;

  // --- A block on a table pulled by a hanging weight ----------------------------------------------------------------
  if (masses.length === 2 && has(/\b(?:table|horizontal|surface|desk)\b/) && has(/\bhang\w*\b/)) {
    const hangs = masses.map(m => /hanging (?:a |an |the )?(?:mass of |weight of )?$/.test(m.before) || /^[ -]*(?:\w+ )?(?:(?:that|which) )?(?:is )?(?:hangs?|hanging)\b/.test(m.after)), index = hangs.indexOf(true);
    if (many || hangs.filter(Boolean).length !== 1 || has(/\b(?:incline\w*|ramp|slope)\b/)) return undefined;
    const low = masses[index]!.value, flat = masses[1 - index]!.value, g = worlds[0]!.g, slip = smooth ? 0 : mu ?? 0, a = g * (low - slip * flat) / (low + flat), given = pick('length')?.value, d = given ?? 1.5;
    if (a <= .01 || slip > 1.9) return undefined;
    const time = Math.sqrt(2 * d / a), { k, q } = scales(d * 2, time, a * time, g), setup = new Setup('Hanging weight pulls a block', worlds, k, q), D = d * k, top = D + 1.4, unit = Math.min(1, 10 / Math.max(low, flat)), tension = low * (g - a);
    if (Math.min(low, flat) * unit < LIMITS.massMin || D + 2.5 > 30) return undefined;
    setup.floor(0, 2 * D + 8);
    setup.add(object('block', 'table', { label: 'Table', fixed: true, position: { x: -(D + 2) / 2, y: top / 2, z: 0 }, width: D + 2, height: top, depth: 2, friction: slip, restitution: 0 }));
    setup.add(object('cylinder', 'pulley', { label: 'Pulley', fixed: true, position: { x: .3, y: top + .1, z: 0 }, rotation: { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }, width: .4, height: .2, depth: .4 }));
    const slider = setup.add(object('block', 'slider', { label: `${show(flat)} kg`, position: { x: -D - .9, y: top + .2, z: 0 }, width: .8, height: .4, depth: .6, mass: flat * unit, friction: slip, restitution: 0 }), worlds[0]);
    const weight = setup.add(object('block', 'weight', { label: `${show(low)} kg`, position: { x: .55, y: top - .55, z: 0 }, width: .5, height: .5, depth: .5, mass: low * unit, friction: 0, restitution: 0 }), worlds[0]);
    setup.push(slider, { x: tension * unit * k / q ** 2, y: 0, z: 0 }, 'rope-pull'); setup.push(weight, { x: 0, y: tension * unit * k / q ** 2, z: 0 }, 'rope-pull');
    for (const [id, x] of [['slider', -.2], ['weight', .2]] as const) setup.scene.constraints.push({ id: `line-${id}`, type: 'rope', bodyA: 'pulley', bodyB: id, anchorA: { x, y: 0, z: 0 }, anchorB: { x: id === 'slider' ? .4 : 0, y: id === 'slider' ? 0 : .25, z: 0 }, length: 100 });
    return build(`Acceleration ${show(a)} m/s², rope pull ${show(tension)} N${given ? `, ${show(time)} s to move ${metres(d)}` : ''}.`, [`Why: the hanging weight pulls both masses. a = ${slip ? `(${show(low)} − ${show(slip)} × ${show(flat)})` : show(low)} × gravity ÷ (${show(low)} + ${show(flat)}).`, mu === undefined && !smooth && 'You gave no friction, so I used none.', !given && 'You gave no distance, so I show 1.5 m.'], setup,
      ['Light rope and a pulley with no friction. The rope pull is applied to both bodies as the solved force.'], time * q, [{ label: '', id: 'slider', kind: 'travel', axis: X, distance: D, expected: time * q }]);
  }

  // --- Two weights over a pulley ------------------------------------------------------------------------------------
  if (has(/\b(?:pulley|atwood)\b/)) {
    if (masses.length !== 2 || has(/\b(?:table|incline\w*|ramp|slope|horizontal|surface)\b/) || mu !== undefined) return undefined;
    const light = Math.min(...masses.map(m => m.value)), heavy = Math.max(...masses.map(m => m.value)), ratio = (heavy - light) / (heavy + light);
    const given = pick('length')?.value, d = given ?? 2;
    if (ratio < 1e-6) return undefined;
    const times = worlds.map(w => Math.sqrt(2 * d / (ratio * w.g))), { k, q } = scales(d * 2, Math.max(...times), Math.max(...worlds.map(w => Math.sqrt(2 * ratio * w.g * d))), Math.max(...worlds.map(w => w.g)));
    const setup = new Setup('Two weights over a pulley', worlds, k, q), D = d * k, unit = Math.min(1, 10 / heavy) * Math.max(1, .1 / (light * Math.min(1, 10 / heavy))), top = 2 * D + 2.4;
    if (heavy * unit > LIMITS.massMax) return undefined;
    setup.floor(0, 8);
    worlds.forEach((w, i) => {
      const z = setup.lane(i), tension = 2 * light * heavy / (light + heavy) * unit * w.g * k / q ** 2;
      setup.add(object('cylinder', `pulley${i}`, { label: setup.name(w, 'pulley'), fixed: true, position: { x: 0, y: top, z }, rotation: { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }, width: 1.2, height: .2, depth: 1.2 }));
      for (const [id, label, m, x, y] of [['heavy', `${show(heavy)} kg`, heavy, .6, D + .3], ['light', `${show(light)} kg`, light, -.6, .4]] as const) {
        const body = setup.add(object('block', `${id}${i}`, { label: setup.name(w, label), position: { x, y, z }, width: .6, height: .6, depth: .6, mass: m * unit, friction: 0, restitution: 0 }), w);
        setup.push(body, { x: 0, y: tension, z: 0 }, 'rope-pull');
        setup.scene.constraints.push({ id: `line-${id}${i}`, type: 'rope', bodyA: `pulley${i}`, bodyB: `${id}${i}`, anchorA: { x, y: 0, z: 0 }, anchorB: { x: 0, y: .3, z: 0 }, length: 100 });
      }
    });
    return build(each(g => `acceleration ${show(ratio * g)} m/s², rope pull ${show(2 * light * heavy * g / (light + heavy))} N${given ? `, ${show(Math.sqrt(2 * d / (ratio * g)))} s to move ${metres(d)}` : ''}`),
      ['Why: the weight difference moves both masses.', `a = g × (${show(heavy)} − ${show(light)}) ÷ (${show(heavy)} + ${show(light)}).`, !given && 'You gave no distance, so I show a 2 m drop.'], setup,
      ['Light rope and a pulley with no friction. The rope pull is applied to both weights as the solved force.'], Math.max(...times) * q,
      worlds.map((w, i) => ({ label: w.where, id: `heavy${i}`, kind: 'travel', axis: DOWN, distance: D, expected: times[i]! * q })));
  }

  // --- Pendulum -----------------------------------------------------------------------------------------------------
  if (has(/\bpendulum\b/)) {
    const lengthGiven = pick('length')?.value ?? (size && !size.used ? size.value : undefined), period = lengthGiven ? undefined : pick('time')?.value, angle = pick('angle')?.value;
    if (!lengthGiven && !period) return { ask: 'How long is the pendulum, in meters?', unit: 'm long' };
    if (angle !== undefined && (angle <= 0 || angle > 2.6)) return undefined;
    const start = angle ?? 8 * Math.PI / 180, mean = (() => { let a = 1, b = Math.cos(start / 2); for (let i = 0; i < 12; i++) [a, b] = [(a + b) / 2, Math.sqrt(a * b)]; return a; })();
    const lengths = worlds.map(w => lengthGiven ?? w.g * (period! / (2 * Math.PI)) ** 2), L = Math.max(...lengths);
    const periods = worlds.map((w, i) => 2 * Math.PI * Math.sqrt(lengths[i]! / w.g) / mean), bottom = worlds.map((w, i) => Math.sqrt(2 * w.g * lengths[i]! * (1 - Math.cos(start))));
    const { k, q } = scales(L < 1.5 ? 1.5 : L, Math.max(...periods) * 1.5, Math.max(...bottom), Math.max(...worlds.map(w => w.g)));
    const setup = new Setup('Pendulum', worlds, k, q), pivot = L * k + 1;
    setup.floor(0, 10);
    worlds.forEach((w, i) => {
      const z = setup.lane(i, 2), l = lengths[i]! * k, bob = Math.min(.5, Math.max(.12, l * .2));
      setup.add(object('block', `pivot${i}`, { label: setup.name(w, 'pivot'), fixed: true, position: { x: 0, y: pivot, z }, width: .2, height: .2, depth: .2 }));
      setup.add(object('ball', `bob${i}`, { label: setup.name(w, 'pendulum'), position: { x: l * Math.sin(start), y: pivot - l * Math.cos(start), z }, width: bob, height: bob, depth: bob, friction: 0 }), w);
      setup.scene.constraints.push({ id: `string${i}`, type: 'spherical', bodyA: `pivot${i}`, bodyB: `bob${i}`, anchorA: { ...ZERO }, anchorB: { x: -l * Math.sin(start), y: l * Math.cos(start), z: 0 } });
    });
    const index = (g: number) => worlds.findIndex(w => w.g === g);
    return build(each(g => period ? `it must be ${metres(lengths[index(g)]!)} long` : `one full swing takes ${show(periods[index(g)]!)} s${angle ? `, and it passes the bottom at ${speed(bottom[index(g)]!)}` : ''}`),
      ['Why: time = 2π × √(length ÷ gravity).', angle !== undefined && angle > .26 && `A wide ${degrees(angle)} swing takes ${show((1 / mean - 1) * 100)}% longer than that short formula, and I included it.`, 'The weight does not change the time.'], setup,
      [angle === undefined ? 'No swing angle was given, so it starts at 8°.' : `It starts at rest, ${degrees(angle)} from straight down.`, 'Light string, no air drag.'], Math.max(...periods) * q * 1.35,
      worlds.map((w, i) => ({ label: w.where, id: `bob${i}`, kind: 'period', axis: X, distance: lengths[i]! * k * Math.sin(start), expected: periods[i]! * q })));
  }

  // --- Spring -------------------------------------------------------------------------------------------------------
  if (has(/\bspring\b/)) {
    const g = worlds[0]!.g, given = pick('stiffness')?.value, x = pick('length')?.value, force = pick('force')?.value;
    if (many || mu !== undefined || has(/\b(?:ramp|incline\w*|slope|damp\w*|dropped|falls?|vertical\w*)\b/) || x !== undefined && x <= 0) return undefined;
    const hanging = given === undefined && force === undefined && mass !== undefined && x !== undefined, k = given ?? (x ? (force ?? (mass ?? 0) * g) / x : 0);
    if (!(k > 0)) return { ask: 'How stiff is the spring, in newtons per meter? Or how far does a known weight stretch it?' };
    const m = mass ?? 1, stretch = x ?? (force ? force / k : .1), w = Math.sqrt(k / m), T = 2 * Math.PI / w;
    const { setup, rate } = springScene(worlds, stretch, w);
    const facts = [hanging || given === undefined ? `The spring stiffness is ${show(k)} N/m.` : '', x !== undefined && mass === undefined ? `It needs ${show(k * stretch)} N of force and stores ${show(.5 * k * stretch ** 2)} J.` : '',
      mass !== undefined ? `One full back-and-forth takes ${show(T)} s.` : '', x !== undefined && mass !== undefined && !hanging ? `Its top speed is ${speed(stretch * w)}.` : '',
      has(/\bhow high|height\b/) && x !== undefined && mass !== undefined ? `That energy can lift it ${metres(.5 * k * stretch ** 2 / (m * g))}.` : ''].filter(Boolean);
    return build(facts.join('\n'), ['Why: time = 2π × √(mass ÷ stiffness). Stored energy = ½ × stiffness × stretch².'], setup,
      ['It moves sideways with no friction.', ...(mass === undefined ? ['No mass was given, so I show 1 kg.'] : []), ...(x === undefined ? ['No stretch was given, so I show 0.1 m.'] : [])], 2 * Math.PI / rate * 1.35,
      [{ label: '', id: 'mass', kind: 'period', axis: X, distance: 1, expected: 2 * Math.PI / rate }]);
  }

  // --- Motion in a circle -------------------------------------------------------------------------------------------
  if (has(/\b(?:circle|circular|centripetal|whirl\w*|swung|curve|turntable|merry-go-round|carousel)\b/)) {
    const r = size ? (isRadius ? size.value : size.value / 2) : pick('length')?.value, given = pick('speed')?.value, spin = pick('rate')?.value, period = pick('time')?.value;
    if (many || !(r! > 0)) return many ? undefined : { ask: 'What is the radius of the circle, in meters?', unit: 'm radius' };
    const grip = mu !== undefined && !given && !spin && !period, v = given ?? (spin ? spin * r! : period ? 2 * Math.PI * r! / period : grip ? Math.sqrt(mu! * worlds[0]!.g * r!) : undefined);
    if (!v) return { ask: 'How fast does it move around the circle, in meters per second?', unit: 'm/s' };
    if (mu !== undefined && !grip) return undefined;
    const { setup, T, q } = circularScene(worlds, r!, v);
    return build(`${grip ? `The top safe speed is ${speed(v)}.\n` : ''}Inward acceleration ${show(v * v / r!)} m/s²${mass ? `, inward force ${show(mass * v * v / r!)} N` : ''}.\nOne turn takes ${show(T)} s at ${speed(v)}.`,
      ['Why: inward acceleration = speed² ÷ radius.', grip && 'Friction is the only inward pull, so top speed = √(friction × gravity × radius).'], setup, ['A light rod gives the inward pull in the model.'], T * q * 1.35,
      [{ label: '', id: 'mover', kind: 'period', axis: X, distance: 2.5, expected: T * q }]);
  }

  // --- Air drag -----------------------------------------------------------------------------------------------------
  const noAir = has(/\b(?:no|without|ignor\w+|neglect\w*|negligible) (?:any |the )?(?:air|drag|wind)\b|\bair resistance (?:is |can be )?(?:ignored|negligible|neglected)\b|\bin a vacuum\b/);
  if (has(/\b(?:terminal (?:velocity|speed)|drag|air resistance)\b/) && !noAir) {
    const cd = pick('number', near(/(?:drag|coefficient|\bcd)[^,;?]{0,20}$/))?.value, round = size && Math.PI * (isRadius ? size.value : size.value / 2) ** 2, A = area?.value ?? round, rho = airDensity?.value ?? 1.225;
    if (many || !has(/terminal/)) return undefined;
    if (!mass) return { ask: 'What is its mass, in kilograms?', unit: 'kg' };
    if (!A) return { ask: 'What is its front area, in square meters?', unit: 'square meters' };
    if (area) area.used = true; if (airDensity) airDensity.used = true;
    const drag = cd ?? (round ? .47 : 1), g = worlds[0]!.g, b = .5 * rho * drag * A / mass, v = Math.sqrt(g / b), time = 3.2 * v / g, fall = Math.log(Math.cosh(3.2)) / b;
    const { k, q } = scales(fall, time, v, g), setup = new Setup('Falling through air', worlds, k, q), H = fall * k;
    setup.floor(0, 8); setup.scene.environment.airDensity = 1.225;
    setup.add(object('ball', 'body', { label: 'Falling body', position: { x: 0, y: H + .6, z: 0 }, width: .8, height: .8, depth: .8, aerodynamics: { coefficient: 1, area: 2 * b / (k * 1.225) } }), worlds[0]);
    return build(`Its top falling speed is ${speed(v)}.`, ['Why: it stops speeding up when air drag equals its weight.', 'v = √(2 × weight ÷ (air density × drag number × area)).', cd === undefined && `You gave no drag number, so I used ${drag}.`], setup,
      [`Drag number ${drag}, air density ${show(rho)} kg/m³.`], time * q, [{ label: '', id: 'body', kind: 'speed', axis: DOWN, distance: 0, expected: v * Math.tanh(3.2) * k / q }]);
  }
  if (area || airDensity) return undefined;

  // --- Ramp ---------------------------------------------------------------------------------------------------------
  if (has(/\b(?:ramp|inclined?|incline plane|slope|hill|slide)\b/) && !has(/\b(?:pushed|pulled|force)\b/)) {
    const angleQ = pick('angle'), tall = pick('length', HEIGHT), long = pick('length', LONG) ?? (tall ? undefined : pick('length')), started = pick('speed')?.value ?? 0;
    // "30 ft" beside a slope with no other word is read as its height only when the text talks about height.
    let height = tall?.value, length = long?.value, angle = angleQ?.value;
    if (angle === undefined && height && length && height < length) angle = Math.asin(height / length);
    const upward = started > 0 && has(/\b(?:up (?:a|an|the|this)|uphill|upward)\b/);
    if (angle === undefined) return has(/\b(?:what|which|find|at what) (?:is )?(?:the )?(?:angle|incline|slope)\b/) || upward && !height ? undefined : { ask: 'What is the angle of the ramp, in degrees?', unit: 'degrees' };
    if (angle <= .008 || angle >= 1.5) return undefined;
    if (height && length && angleQ && Math.abs(length * Math.sin(angle) / height - 1) > .03) return undefined;
    if (!upward && !height && !length) return { ask: 'How high is the start, in meters?', unit: 'm high' };
    const roller = has(/\b(?:ball|sphere|marble|bowling)\b/), wheel = !roller && has(/\b(?:cylinder|dis[ck]|wheel|log|barrel)\b/), hollow = has(/\b(?:hollow|shell|hoop|ring|pipe|tube)\b/);
    if (hollow) return undefined;
    const s = Math.sin(angle), c = Math.cos(angle), inertia = roller ? .4 : wheel ? .5 : 0;
    const grips = inertia > 0 && !smooth && (mu === undefined || mu >= inertia / (1 + inertia) * Math.tan(angle)), slip = smooth ? 0 : mu ?? 0;
    if (upward && !grips && slip > 0 && inertia) return undefined;
    const accel = (g: number) => upward ? (grips ? g * s / (1 + inertia) : g * (s + slip * c)) : grips ? g * s / (1 + inertia) : g * (s - slip * c);
    const holds = !upward && accel(1) <= 1e-6; if (holds && started) return undefined;
    if (upward && (height || length)) return undefined;
    const L = upward ? Math.max(...worlds.map(w => started ** 2 / (2 * accel(w.g)))) : length ?? height! / s, reach = worlds.map(w => upward ? started ** 2 / (2 * accel(w.g)) : L);
    height = L * s;
    const times = worlds.map((w, i) => holds ? 3 : upward ? started / accel(w.g) : (Math.sqrt(started ** 2 + 2 * accel(w.g) * reach[i]!) - started) / accel(w.g)), ends = worlds.map(w => holds ? 0 : Math.sqrt(started ** 2 + 2 * accel(w.g) * L));
    const { k, q } = scales(L, Math.max(...times), upward ? started : Math.max(...ends), Math.max(...worlds.map(w => w.g))), setup = new Setup(roller ? 'Ball on a ramp' : 'Slide down a ramp', worlds, k, q);
    const D = L * k, r = Math.min(.45, Math.max(.2, D * .04)), margin = inertia ? r * 1.2 : r * 2, H = (D + 2 * margin) * s, base = H / Math.tan(angle), grip = inertia ? (grips ? 1.2 : slip) : slip;
    setup.floor(base / 2 + 2, base + 8, grip); setup.stop(base + 5.5);
    const along: Vec3 = { x: c, y: -s, z: 0 };
    worlds.forEach((w, i) => {
      const z = setup.lane(i), lift = inertia ? r : r * .6, at = upward ? D + margin : margin, dir = upward ? -1 : 1, v = started * k / q;
      setup.add(object('ramp', `ramp${i}`, { label: setup.name(w, 'ramp'), fixed: true, position: { x: base / 2, y: H / 2, z }, width: base, height: H, depth: 2, friction: grip, restitution: 0 }));
      setup.add(object(roller ? 'ball' : wheel ? 'cylinder' : 'block', `mover${i}`, {
        label: setup.name(w, roller ? 'ball' : wheel ? 'cylinder' : 'block'), position: { x: at * c + lift * s, y: H - at * s + lift * c, z }, width: 2 * r, height: wheel ? 1 : inertia ? 2 * r : 1.2 * r, depth: 2 * r,
        rotation: wheel ? { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 } : inertia ? { x: 0, y: 0, z: 0, w: 1 } : turnZ(-angle), friction: grip, restitution: 0,
        velocity: { x: dir * v * along.x, y: dir * v * along.y, z: 0 }, angularVelocity: { x: 0, y: 0, z: grips ? -dir * v / r : 0 },
      }), w);
    });
    if (holds) return build('It does not slide. Friction holds it.', [`Why: a slide starts only when tan(angle) is more than the friction number. Here ${show(Math.tan(angle))} is not more than ${show(slip)}.`], setup, [`Friction number ${show(slip)}.`], 3 * q,
      worlds.map((w, i) => ({ label: w.where, id: `mover${i}`, kind: 'speed', axis: along, distance: 0, expected: 0 })));
    const thing = roller ? 'ball' : wheel ? 'cylinder' : 'object', index = (g: number) => worlds.findIndex(w => w.g === g);
    return build(each(g => upward ? `it goes ${metres(reach[index(g)]!)} up the ramp in ${show(times[index(g)]!)} s` : `${show(times[index(g)]!)} s to the bottom, at ${speed(ends[index(g)]!)}`),
      [!upward && `The ramp is ${metres(height)} high and ${metres(L)} long at ${degrees(angle)}.`, `Why: the ${thing} ${grips ? `rolls, so a = gravity × sin(${degrees(angle)}) ÷ ${1 + inertia}` : `slides, so a = gravity × (sin(${degrees(angle)})${slip ? ` ${upward ? '+' : '−'} ${show(slip)} × cos(${degrees(angle)})` : ''})`} = ${worlds.map(w => show(accel(w.g))).join(' and ')} m/s².`,
        !upward && !started && 'Time = √(2 × length ÷ a).', 'The weight does not change the time.', !inertia && mu === undefined && !smooth && 'You gave no friction, so I used none.'], setup,
      [grips ? 'It rolls without slipping.' : `Friction number ${show(slip)}.`, 'No air drag.'], Math.max(...times) * q * (upward ? 1.15 : 1),
      worlds.map((w, i) => ({ label: w.where, id: `mover${i}`, kind: upward ? 'peak' : 'travel', axis: upward ? { x: -c, y: s, z: 0 } : along, distance: reach[i]! * k, expected: upward ? reach[i]! * k : times[i]! * q })));
  }

  // --- Thrown, dropped and bouncing ---------------------------------------------------------------------------------
  const flat = has(/\bhorizontal(?:ly)?\b/) && has(/\b(?:cliff|table|building|roof|thrown|throws?|launched|fired|shot|rolls? off|kicked|ledge|tower|bridge|drops?|dropped|plane|projectile)\b/), flies = has(/\b(?:throw\w*|toss\w*|launch\w*|fire[ds]?|shot|shoots?|kick\w*|projectile|cannon\w*|hit|golf|jump\w*|leaps?|rolls? off|runs? off|drives? off)\b/);
  const falls = has(/\b(?:drop\w*|fall\w*|fell|free[- ]?fall\w*|released?|potential energy|weigh[st]?|bounc\w*)\b/);
  if ((flat || flies || falls) && mu === undefined && !has(/\b(?:force|accelerat\w+ (?:at|of)|brak\w*|pushed|pulled)\b/)) {
    const angleQ = pick('angle'), v = pick('speed'), t = pick('time'), h = pick('length', HEIGHT) ?? (falls && !flat && !angleQ ? pick('length') : undefined);
    const tan = angleQ !== undefined || flat;
    if (has(/\bbounc\w*\b/) && restitution === undefined) return undefined;
    if (tan) {
      const angle = angleQ?.value ?? 0, y0 = h?.value ?? 0, span = v ? undefined : pick('length')?.value;
      if (t || restitution !== undefined || Math.abs(angle) >= 1.56 || y0 < 0 || !v && !span && !(flat && h)) return undefined;
      if (has(/\b(?:wall|hoop|basket|net|fence|goal)\b/)) return undefined;
      if (!v && !span) return { ask: 'How fast does it leave, in meters per second?', unit: 'm/s' };
      if (flat && !angleQ && !y0) return { ask: 'How high is it when it leaves, in meters?', unit: 'm high' };
      const c = Math.cos(angle), s = Math.sin(angle), launch = worlds.map(w => v?.value ?? Math.sqrt(w.g * span! ** 2 / (2 * c ** 2 * (y0 + span! * Math.tan(angle)))));
      if (launch.some(u => !(u > 0))) return undefined;
      if (angle < 0 && !y0) return undefined;
      const times = worlds.map((w, i) => (launch[i]! * s + Math.sqrt((launch[i]! * s) ** 2 + 2 * w.g * y0)) / w.g), ranges = times.map((time, i) => launch[i]! * c * time), tops = worlds.map((w, i) => y0 + Math.max(0, launch[i]! * s) ** 2 / (2 * w.g));
      const impact = Math.max(...worlds.map((w, i) => Math.sqrt(launch[i]! ** 2 + 2 * w.g * y0))), { k, q } = scales(Math.max(...ranges, ...tops), Math.max(...times), impact, Math.max(...worlds.map(w => w.g)));
      const setup = new Setup('Projectile', worlds, k, q), R = Math.max(...ranges) * k, r = .3; setup.floor(R / 2, Math.min(29, R + 6)); setup.stop(R / 2 + Math.min(29, R + 6) / 2 - .5);
      worlds.forEach((w, i) => {
        const z = setup.lane(i, 2.5), u = launch[i]! * k / q;
        if (y0 * k >= .1) setup.add(object('block', `ledge${i}`, { label: setup.name(w, 'ledge'), fixed: true, position: { x: -r - 1.05, y: y0 * k / 2, z }, width: 2, height: y0 * k, depth: 2 }));
        setup.add(object('ball', `ball${i}`, { label: setup.name(w, 'ball'), position: { x: 0, y: y0 * k + r, z }, width: 2 * r, height: 2 * r, depth: 2 * r, velocity: { x: u * c, y: u * s, z: 0 }, friction: .8, restitution: 0 }), w);
      });
      const index = (g: number) => worlds.findIndex(w => w.g === g);
      return build(each(g => `${span ? `it must leave at ${speed(launch[index(g)]!)}, and it flies ${show(times[index(g)]!)} s` : `${show(times[index(g)]!)} s in the air, lands ${metres(ranges[index(g)]!)} away`}${s > 0 ? `, top height ${metres(tops[index(g)]!)}` : ''}`),
        ['Why: sideways speed stays the same, and gravity changes only the up-and-down speed.', `Sideways ${show(launch[0]! * c)} m/s, ${s >= 0 ? 'up' : 'down'} ${show(Math.abs(launch[0]! * s))} m/s at the start.`, 'The weight does not matter without air.'], setup,
        [y0 ? `It leaves ${metres(y0)} above the landing level.` : 'It lands at the height where it started.', 'No air drag.'], Math.max(...times) * q,
        worlds.map((w, i) => ({ label: w.where, id: `ball${i}`, kind: 'land', axis: X, distance: y0 * k, expected: times[i]! * q, range: ranges[i]! * k })));
    }
    if (v && !flies && !has(/\b(?:upward|downward|up|down|initial\w*|hits?|reach\w*)\b/)) return undefined;
    const landing = v && !h && has(/\b(?:hits?|lands?|strikes?|reach\w*|impact)\b/) && !has(/\b(?:upwards?|straight up|thrown|throws?|tossed|launched)\b/), down = !!v && has(/\b(?:down|downwards?)\b/) && !has(/\bup(?:wards?)?\b/);
    const weighing = !h && !v && !t && !!mass && has(/\bweigh/), u = landing ? 0 : (v?.value ?? 0) * (down ? -1 : 1);
    if (!h && !v && !t && !weighing) return { ask: 'How high does it start, in meters?', unit: 'm high' };
    if (down && !h && !t || t && (v || h) || h && h.value <= 0 || u < 0 && !h) return undefined;
    const heights = worlds.map(w => h?.value ?? (t ? .5 * w.g * t.value ** 2 : landing ? v!.value ** 2 / (2 * w.g) : weighing ? 2 : 0));
    const times = worlds.map((w, i) => (u + Math.sqrt(u * u + 2 * w.g * heights[i]!)) / w.g), ends = worlds.map((w, i) => Math.sqrt(u * u + 2 * w.g * heights[i]!)), tops = worlds.map((w, i) => heights[i]! + (u > 0 ? u * u / (2 * w.g) : 0));
    if (restitution !== undefined && (u || many)) return undefined;
    const e = restitution ?? 0, rebound = e ** 2 * heights[0]!, total = Math.max(...times) + (e ? 1.25 * e * ends[0]! / worlds[0]!.g : 0);
    const { k, q } = scales(Math.max(...tops), total, Math.max(...ends), Math.max(...worlds.map(w => w.g))), setup = new Setup(u > 0 ? 'Thrown straight up' : 'Falling ball', worlds, k, q), r = .4;
    setup.floor(0, 10, .5, e, restitution === undefined ? -.03 : 0);
    worlds.forEach((w, i) => setup.add(object('ball', `ball${i}`, { label: setup.name(w, 'ball'), position: { x: setup.lane(i, 2), y: heights[i]! * k + r, z: 0 }, width: 2 * r, height: 2 * r, depth: 2 * r, velocity: { x: 0, y: u * k / q, z: 0 }, restitution: e }), w));
    const index = (g: number) => worlds.findIndex(w => w.g === g);
    const line = (g: number) => { const i = index(g); return weighing ? `it weighs ${show(mass! * g)} N (${show(mass! * g / 4.4482216)} lb)` : t || landing ? `it fell ${metres(heights[i]!)}${landing ? ` in ${show(times[i]!)} s` : ''}, and hits at ${speed(ends[i]!)}`
      : `${show(times[i]!)} s to ${u > 0 && !h ? 'come back down' : 'the ground'}, at ${speed(ends[i]!)}${u > 0 ? `, top height ${metres(tops[i]!)} after ${show(u / g)} s` : ''}${restitution !== undefined ? `, then it bounces up ${metres(rebound)}` : ''}`; };
    return build(each(line), [weighing ? 'Why: weight = mass × gravity. I also drop it from 2 m so you can see the pull.' : `Why: gravity adds the same speed each second. Fall time = √(2 × height ÷ gravity)${u ? ', plus the start speed' : ''}.`,
      restitution !== undefined && 'Bounce height = bounce number² × drop height.', !!mass && !weighing && !!heights[0] && `Energy from the height: ${show(mass * worlds[0]!.g * heights[0]!)} J ${worlds[0]!.where}.`, !weighing && weightless], setup,
      ['No air drag.', ...(weighing ? ['The 2 m drop is only for show.'] : [])], total * q,
      worlds.map((w, i) => restitution !== undefined ? { label: w.where, id: `ball${i}`, kind: 'rebound', axis: UP, distance: heights[i]! * k, expected: rebound * k } : { label: w.where, id: `ball${i}`, kind: 'land', axis: X, distance: heights[i]! * k, expected: times[i]! * q }));
  }

  // --- Straight line: speed, acceleration, force, friction ----------------------------------------------------------
  if (has(/\b(?:accelerat\w*|decelerat\w*|brak\w*|skid\w*|speeds? up|slows? down|stops?|rest|force|push\w*|pull\w*|friction|travel\w*|moves?|moving|drives?|velocity|speed|kinetic energy|momentum|slides?|sliding)\b/)) {
    const slant = has(/\bpull\w*\b/) && !has(/\bbelow\b/) && all.some(q => q.dim === 'force') ? pick('angle')?.value ?? 0 : 0;
    if (slant < 0 || slant > 1.4) return undefined;
    if ((slant ? /\b(?:up|down|average)\b/ : /\b(?:angle|up|down|average)\b/).test(text.replace(/\b(?:slow(?:s|ed|ing)?|speed(?:s|ed|ing)?) (?:up|down)\b/g, ''))) return undefined;
    const speeds = all.filter(q => q.dim === 'speed'), force = pick('force')?.value, given = pick('accel')?.value, d = pick('length')?.value, t = pick('time')?.value, g = worlds[0]!.g;
    if (speeds.length > 2 || many) return undefined; speeds.forEach(q => { q.used = true; });
    const stops = has(/\b(?:stops?|to rest|to a (?:stop|halt)|brak\w*|skid\w*)\b/) && speeds.length === 1, rest = has(/\b(?:from rest|from a stop|starts? at rest|starting at rest|initially at rest|at rest)\b/);
    if (force !== undefined && !mass) return { ask: 'What is its mass, in kilograms?', unit: 'kg' };
    if (rest && speeds.length > 1) return undefined;
    const reaching = speeds.length === 1 && (rest || /\b(?:to|reach\w*|final (?:speed|velocity)(?: of| is)?)\s*(?:a speed of )?$/.test(speeds[0]!.before));
    let u = speeds.length === 2 ? speeds[0]!.value : speeds.length === 1 && !reaching ? speeds[0]!.value : rest || force !== undefined || given !== undefined || reaching ? 0 : undefined;
    let v = speeds.length === 2 ? speeds[1]!.value : reaching ? speeds[0]!.value : stops ? 0 : undefined, a = given, time = t, distance = d;
    if (force !== undefined) { if (a !== undefined) return undefined; const lift = force * Math.sin(slant) / mass!; if (lift >= g) return undefined; const net = force * Math.cos(slant) / mass! - (smooth ? 0 : mu ?? 0) * (g - lift); if (net <= 0 && !u && slant) return undefined; if (net <= 0 && !u) {
      const setup = new Setup('Friction holds the box', worlds, 1, 1); setup.floor(0, 10, mu ?? 0, 0, 0);
      setup.push(setup.add(object('block', 'mover', { label: 'Box', position: { x: 0, y: .25, z: 0 }, width: 1.4, height: .5, depth: 1, friction: mu ?? 0, restitution: 0 }), worlds[0]), { x: force / mass!, y: 0, z: 0 }, 'push');
      return build('It does not move. Friction is stronger than the push.', [`Why: friction can hold up to ${show((mu ?? 0) * mass! * g)} N, and the push is ${show(force)} N.`], setup, ['Shown with a 1 kg box and the same push for each kilogram.'], 3, [{ label: '', id: 'mover', kind: 'speed', axis: X, distance: 0, expected: 0 }]);
    } if (net <= 0) return undefined; a = net; }
    else if (mu !== undefined) { if (a !== undefined) return undefined; a = -mu * g; v ??= 0; }
    else if (a !== undefined && (stops || has(/\b(?:decelerat\w*|slows? down)\b/))) a = -Math.abs(a);
    else if (a === undefined && speeds.length === 1 && v === undefined && !has(/\b(?:accelerat\w*|decelerat\w*|slows?|speeds? up)\b/)) a = 0;
    // Three known values fix the other two. A fourth must agree.
    if (u !== undefined && v !== undefined && a) { const T = (v - u) / a, S = (u + v) / 2 * T; if (T <= 0 || time !== undefined && Math.abs(time / T - 1) > .03 || distance !== undefined && Math.abs(distance / S - 1) > .03) return undefined; time = T; distance = S; }
    else if (u !== undefined && v !== undefined && time) { a = (v - u) / time; if (distance !== undefined) return undefined; distance = (u + v) / 2 * time; }
    else if (u !== undefined && v !== undefined && distance) { a = (v * v - u * u) / (2 * distance); time = 2 * distance / (u + v); }
    else if (u !== undefined && a !== undefined && time) { if (distance !== undefined) return undefined; v = u + a * time; distance = u * time + .5 * a * time ** 2; }
    else if (u !== undefined && a !== undefined && distance) { const square = u * u + 2 * a * distance; if (square < 0) return undefined; v = Math.sqrt(square); time = a ? (v - u) / a : distance / u; }
    else if (u !== undefined && distance && time) { a = 2 * (distance - u * time) / time ** 2; v = u + a * time; }
    else if (!speeds.length && distance && time && a === undefined && !has(/\b(?:accelerat\w*|force)\b/)) { u = v = distance / time; a = 0; }
    else if (u !== undefined && a !== undefined && (a || mass && has(/\b(?:kinetic energy|momentum)\b/))) { time = 3; v = u + a * time; distance = u * time + .5 * a * time ** 2; }
    else return u === undefined && a === undefined ? undefined : { ask: 'I need one more value. How long does it move, or how far?' };
    if (u! < 0 || v! < -1e-9 || !(time! > 0) || !(distance! > 0)) return undefined;
    const invented = t === undefined && d === undefined && speeds.length < 2 && !stops && !reaching && mu === undefined || force !== undefined && t === undefined && d === undefined && !reaching;
    const slowing = a! < -1e-9, rubs = slowing || force !== undefined && !smooth && !!mu, { k, q } = scales(distance!, time!, Math.max(u!, v!), rubs ? g : 0), setup = new Setup('Straight-line motion', worlds, k, q, !rubs), D = distance! * k, A = a! * k / q ** 2;
    // Braking is contact friction, so the body really stops instead of reversing.
    const rub = slowing ? -A / setup.top : force !== undefined && !smooth ? mu ?? 0 : 0;
    if (rub > 1.9 || Math.abs(A) * 5 > LIMITS.loads.force) return undefined;
    setup.floor(D / 2, D + 5, rub);
    setup.scene.objects[0]!.position.y = -.1;
    const body = setup.add(object('block', 'mover', { label: 'Moving body', position: { x: 0, y: .25, z: 0 }, width: 1.4, height: .5, depth: 1, mass: 1, friction: rub, restitution: 0, velocity: { x: u! * k / q, y: 0, z: 0 } }), worlds[0]);
    const raise = slant && rub ? force! * Math.sin(slant) / mass! * k / q ** 2 : 0;
    if (!slowing) setup.push(body, { x: A + rub * (setup.top - raise), y: raise, z: 0 }, 'push');
    const steady = Math.abs(a!) < 1e-9, end = Math.abs(v!) < 1e-9 && slowing;
    return build([steady ? `Steady speed ${speed(u!)}.` : `Acceleration ${show(a!)} m/s².`, !invented && (end ? `It stops in ${show(time!)} s, after ${metres(distance!)}.` : `It moves ${metres(distance!)} in ${show(time!)} s${steady ? '' : `, and ends at ${speed(v!)}`}.`),
      mass && force === undefined && !steady && `The force is ${show(Math.abs(mass * a!))} N.`, mass && has(/\b(?:kinetic energy|momentum)\b/) && `Motion energy ${show(.5 * mass * (steady ? u! : Math.max(u!, v!)) ** 2)} J, momentum ${show(mass * (steady ? u! : Math.max(u!, v!)))} kg·m/s.`].filter(Boolean).join('\n'),
      [slant ? `Why: only the forward part of the pull, ${show(force! * Math.cos(slant))} N, speeds it up.${mu ? ' The upward part makes friction smaller.' : ''} a = (forward pull − friction) ÷ mass.` : force !== undefined ? `Why: a = (push − friction) ÷ mass.` : mu !== undefined ? 'Why: friction slows it, so a = −friction number × gravity. The weight cancels out.' : steady ? 'Why: distance = speed × time.' : 'Why: end speed = start speed + a × time. Distance = middle speed × time.', invented && 'You gave no time or distance, so I show 3 s.'], setup,
      [slowing ? 'Friction with the ground does the slowing.' : 'Flat ground, no air drag.'], time! * q * (end ? 1.05 : 1), [{ label: '', id: 'mover', kind: end ? 'peak' : 'travel', axis: X, distance: D, expected: end ? D : time! * q }]);
  }
  return undefined;
}

/** Every place the moving bodies visit, so the camera can frame the whole motion before it starts. */
export function motionPoints(problem: Problem): Vec3[] {
  if (!problem.scene) return [];
  const moving = new Set(problem.scene.objects.filter(o => !o.fixed).map(o => o.id)), points: Vec3[] = [], physics = new Physics(problem.scene);
  try {
    for (let i = 0, ticks = Math.round(problem.seconds / DT); i <= ticks; i++) {
      const sample = physics.step(); if (i % 12 === 0 || i === ticks) points.push(...sample.bodies.filter(b => moving.has(b.objectId)).map(b => b.position));
    }
  } finally { physics.free(); }
  return points;
}

/** Reads the finish from recorded solver samples. Returns simulated units, or undefined when it was not reached. */
export function measureFinish(samples: readonly Sample[], finish: Finish): { value: number; range?: number } | undefined {
  const path = samples.flatMap(s => { const b = s.bodies.find(b => b.objectId === finish.id); return b ? [{ t: s.simulationTime, p: b.position, v: b.velocity }] : []; });
  const start = path[0]; if (!start || path.length < 2) return undefined;
  const along = (v: Vec3) => v.x * finish.axis.x + v.y * finish.axis.y + v.z * finish.axis.z, from = along(start.p);
  const cross = (reading: (at: typeof start) => number, after = 0) => {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!, b = path[i]!, x = reading(a), y = reading(b);
      if (b.t > after && x < 0 && y >= 0) { const f = x / (x - y); return { t: a.t + (b.t - a.t) * f, x: a.p.x + (b.p.x - a.p.x) * f - start.p.x }; }
    }
    return undefined;
  };
  if (finish.kind === 'speed') return { value: along(path.at(-1)!.v) };
  if (finish.kind === 'peak') return { value: Math.max(...path.map(s => along(s.p))) - from };
  if (finish.kind === 'rebound') {
    const low = path.reduce((best, s, i) => s.p.y < path[best]!.p.y - .02 ? i : best, 0);
    return { value: Math.max(...path.slice(low).map(s => s.p.y)) - (start.p.y - finish.distance) };
  }
  // The last recorded frame can fall one tick short of the line, so accept a finish within a tenth of a percent.
  if (finish.kind === 'travel') { const hit = cross(s => along(s.p) - from - finish.distance * .9999); return hit && { value: hit.t }; }
  if (finish.kind === 'land') { const hit = cross(s => s.v.y > 0 || s.t === 0 ? -1 : start.p.y - finish.distance * .9999 - s.p.y + (finish.distance ? 0 : 1e-6), finish.expected * .3); return hit && { value: hit.t, range: hit.x }; }
  const centre = start.p.x - finish.distance, a = cross(s => centre - s.p.x), b = a && cross(s => centre - s.p.x, a.t + finish.expected * .5);
  return a && b && { value: b.t - a.t };
}

/** The final words: the answer, what the simulation measured, then the reason. */
export function reportProblem(problem: Problem, samples: readonly Sample[]): string {
  const { k, q } = { k: problem.lengthScale, q: problem.timeScale }, read = problem.finishes.map(f => ({ f, got: measureFinish(samples, f) }));
  if (!problem.scene && problem.formula) return `${problem.answer}\n${problem.why}`;
  if (!problem.scene) return `${problem.answer}\nThis motion is too long to simulate in 30 seconds, so this is the formula answer only.\n${problem.why}`;
  if (!read.length || read.some(r => !r.got)) return `${problem.answer}\nThe run ended before I could measure it, so this is the formula answer only.\n${problem.why}`;
  const words = join(read.map(({ f, got }) => {
    const value = got!.value, tag = f.label ? ` ${/^the /.test(f.label) ? `for ${f.label}` : f.label}` : '';
    if (f.kind === 'speed') return `${show(Math.abs(value * q / k) < .005 ? 0 : value * q / k)} m/s${tag}`;
    if (f.kind === 'peak' || f.kind === 'rebound') return `${show(value / k)} m${tag}`;
    return `${show(value / q)} s${f.range ? ` and ${show(got!.range! / k)} m` : ''}${tag}`;
  }));
  const off = Math.max(...read.map(({ f, got }) => Math.abs(got!.value - f.expected) / Math.max(Math.abs(f.expected), .05)));
  if (problem.formula) return `${problem.answer}\nSimulation measured motion ${off > .02 ? 'more than 2% from the prediction' : 'consistent with the prediction'}.\n${problem.why}`;
  const model = [k !== 1 && `the size is ${k < 1 ? `1/${show(1 / k)}` : `${show(k)} times`} of real`, Math.abs(q - 1) > 1e-9 && `it plays ${q > 1 ? `${show(q)} times slower` : `${show(1 / q)} times faster`} than real`].filter(Boolean).join(' and ');
  return `${problem.answer}\nSimulation measured ${words}.${off > .02 ? ' That is more than 2% from the formula, so trust the formula.' : ''}\n${problem.why}${model ? `\nIn this scene ${model}. The answers above are real values.` : ''}`;
}

/** A question with physical numbers that expects an answer, not an edit of the current scene. */
export function asksProblem(input: string): boolean {
  const text = digits(input.toLowerCase()).trim();
  return ASKS.test(text) && !INSTANT.test(text) && quantities(text).some(q => q.dim !== 'number' && q.dim !== 'time');
}
