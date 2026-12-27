import type { Dim, Quantity } from './problems.ts';

export const show = (n: number): string => {
  const size = Math.abs(n); if (size < 1e-9) return '0';
  return size >= 1000 ? Math.round(n).toLocaleString('en-US') : size >= .001 ? String(Number(n.toPrecision(3))) : n.toExponential(2);
};

type Motion = { kind: 'steady'; mass: number; speed: number } | { kind: 'circle'; radius: number; speed: number }
  | { kind: 'spring'; mass: number; stiffness: number; stretch: number };
interface Answer { answer: string; why: string; motion?: Motion }

const goals = {
  height: /how high|height|rise|elevation|altitude/,
  length: /how far|distance|displacement|extension|compression|stretch|where|how much (?:does|will|would).*?(?:stretch|compress)/,
  radius: /radius|diameter/,
  time: /how long|how much time|when|time|duration|how many (?:hours|minutes|seconds)/,
  mass: /mass|how heavy|how many (?:kg|kilograms)/,
  power: /power|watt(?:age|s)?/,
  work: /work/,
  energy: /(?:(?:gravitational |elastic )?potential |kinetic |mechanical )?energy|ke|gpe|pe|joules?/,
  impulse: /impulse|change in (?:the )?momentum|momentum change/,
  stiffness: /(?:spring |force )constant|stiffness|how stiff|k/,
  force: /(?:average |mean |net |restoring )?(?:force|push|pull)|how hard|tension|newtons?/,
  weight: /(?:apparent )?weight|weighs?|scale|normal (?:force|reaction)/,
  rpm: /rpm|(?:revolutions|turns|rotations) (?:per|each|a) minute/,
  rps: /rps|hz|(?:rev(?:olution)?s?|turns|rotations) (?:per|each|a) second|rev\/s/,
  rate: /angular (?:speed|velocity|frequency)|rad(?:ians?)? *(?:\/ *s|per second)/,
  turns: /(?:full |complete )?(?:turns|rotations|revolutions|revs?)/,
  accel: /acceleration|how (?:fast|quickly) (?:does|will) [^?.]*accelerate/,
  speed: /how fast|how quickly|(?:linear |tangential |rim )?(?:speed|velocity)/,
  angle: /angle|angular displacement/,
  other: /momentum|frequency|period|pressure|efficiency|temperature|friction|coefficient|direction|ratio|torque/,
};

/** Read the first target in the question clause, never a unit or a noun from the givens. */
function requested(text: string, facts: Quantity[]) {
  let words = text;
  for (const q of facts.slice().reverse()) words = words.slice(0, q.index) + '#' + words.slice(q.index + q.raw.length);
  const cues = [...words.matchAll(/\b(?:how|where|what|which|find|calculate|determine|compute|solve for|give me|convert|express)\b/g)];
  const when = words.search(/\bwhen\b/);
  const ask = words.slice(cues.at(-1)?.index ?? (when >= 0 ? when : words.lastIndexOf('.') + 1)).trim();
  let goal: keyof typeof goals | undefined, first = Infinity;
  for (const key of Object.keys(goals) as (keyof typeof goals)[]) {
    const index = ask.search(new RegExp(`\\b(?:${goals[key].source})\\b`));
    if (index >= 0 && index < first) { goal = key; first = index; }
  }
  if (first > 65 || /^(?:what|which) (?:is |are )?(?:the )?(?:color|colour|type|name|shape|unit|symbol|formula|equation|direction|ratio|difference|percentage)\b/.test(ask) || /\b(?:and|or) (?:the |its )?(?:mass|speed|time|power|work|height|force|momentum|energy|distance|velocity|acceleration)\b/.test(ask)) return;
  if (goal === 'speed' || goal === 'rate' || goal === 'other') {
    if (/\b(?:in|to|as) (?:rps|hz|revolutions per second)\b/.test(ask)) return 'rps';
    if (/\b(?:in|to|as) (?:rpm|revolutions per minute)\b/.test(ask)) return 'rpm';
    if (/\b(?:in|to|as) (?:rad\/s|radians per second)\b/.test(ask)) return 'rate';
  }
  return goal;
}

const lift = /\b(?:lift(?:s|ed|ing)?|rais(?:e[sd]?|ing)|hoist\w*|climb\w*)\b/;
const rest = /\b(?:at rest|from rest|stationary|released|dropped|from a (?:stop|standstill))\b/;
const stop = /\b(?:stops?|stopped|stopping|to (?:a )?(?:rest|stop|halt)|brought to rest)\b/;

/** undefined leaves a legacy problem to its scene builder. null prevents a partial answer from another branch. */
export function readFormula(text: string, all: Quantity[], g: number, many: boolean): Answer | null | undefined {
  const has = (pattern: RegExp) => pattern.test(text);
  const goal = requested(text, all), facts = all.filter(q => !q.used);
  const of = (dim: Dim) => facts.filter(q => q.dim === dim);
  const value = (dim: Dim) => of(dim)[0]?.value;
  const mass = value('mass'), force = value('force'), distance = value('length'), time = value('time'), speed = value('speed');
  const work = value('energy'), power = value('power'), impulse = value('impulse'), rate = value('rate');
  const gravityGiven = facts.length !== all.length;
  const losses = text.replace(/\b(?:(?:ignore|ignoring|neglect\w*|without|no|negligible) (?:any |the )?(?:friction|air resistance|drag|energy loss(?:es)?)|(?:friction|air resistance|drag) (?:is |can be )?(?:ignored|negligible|neglected))\b/g, '');
  const incline = goal === 'accel' && has(/\b(?:incline[ds]?|ramp|slope|hill)\b/) && distance === undefined;
  const invalid = many || !incline && /\b(?:rough|friction)\b/.test(losses) ||
    /\b(?:inelastic spring|varying|variable force|nonlinear|drag|air resistance|loss(?:es)?|efficiency|damp\w*)\b/.test(losses) ||
    facts.some(q => !Number.isFinite(q.value) || q.value < 0 && !['speed', 'accel'].includes(q.dim) ||
      !q.value && ['mass', 'time', 'stiffness'].includes(q.dim));
  // Match a multiset, so duplicate or irrelevant measurements cannot silently disappear.
  const signature = facts.map(q => q.dim).sort().join(',');
  const fits = (...dims: Dim[]) => signature === dims.sort().join(',');
  const answer = (name: string, n: number, unit: string, why: string, motion?: Motion): Answer | null =>
    !goal || invalid || !Number.isFinite(n) || n < 0 && goal !== 'work' ? null : { answer: `${name} ${show(n)} ${unit}.`, why: `Why: ${why}`, motion };
  const radius = distance && has(/\b(?:(?:radius|diameter)\b|r\s*=)/) ? (has(/\bdiameter\b/) ? distance / 2 : distance) : undefined;
  const high = goal === 'height';
  const fast = goal === 'speed';

  if (incline) {
    const angle = value('angle'), friction = of('number')[0];
    if (!angle || angle <= 0 || angle >= Math.PI / 2 || has(/\b(?:roll\w*|static|uphill|up (?:the|an?)|pulley|applied|push\w*|pull\w*)\b/)) return null;
    if (friction && !/(?:friction|coefficient|\bmu|μ|µ)[^.,;?\d]{0,30}$/.test(friction.before)) return null;
    if (!friction && /\b(?:friction|rough|coefficient)\b/.test(losses)) return null;
    const dims: Dim[] = ['angle'];
    if (mass) dims.push('mass');
    if (friction) dims.push('number');
    if (!fits(...dims)) return null;
    const a = g * (Math.sin(angle) - (friction?.value ?? 0) * Math.cos(angle));
    if (a < 0 && !has(/\b(?:slides|sliding|moving)\b/)) return null;
    return answer(a < 0 ? 'Acceleration up the incline' : 'Acceleration down the incline', Math.abs(a), 'm/s²',
      'Along the incline, gravity gives g sin θ and sliding friction opposes it with μg cos θ. Mass cancels.');
  }

  if (!gravityGiven && !has(/\b(?:spring|friction|ramp|incline|pulley|elevator|lift|circle|centripetal|tension|gravity|weight|average|impact|collision|lever|balance|loop|work|energy|power)\b/)) {
    const a = value('accel'), why = 'Net force equals mass times acceleration.';
    if (goal === 'force' && fits('mass', 'accel')) return answer('Net force', mass! * a!, 'N', why);
    if (goal === 'mass' && a && fits('force', 'accel')) return answer('Mass', force! / a, 'kg', why);
    if (goal === 'accel' && fits('mass', 'force')) return answer('Acceleration', force! / mass!, 'm/s²', why);
    if (goal === 'force' && mass && a !== undefined || goal === 'mass' && force !== undefined && a !== undefined ||
      goal === 'accel' && mass && force !== undefined && value('angle') === undefined) return null;
  }

  if (has(/\b(?:loop(?:-the-loop)?|vertical circle|vertical circular (?:path|track))\b/)) {
    const loopRadius = radius ?? (has(/\b(?:rope|string)\b/) ? distance : undefined);
    if (!fast || !loopRadius || !has(/\b(?:top|highest point|apex)\b/) || has(/\b(?:bottom|base|lowest point)\b/) ||
      !has(/\b(?:min(?:imum)?|least|must|need\w*|just|taut|contact|slowest)\b/) || !fits('length') && !fits('length', 'mass')) return null;
    return answer('Minimum speed at the top', Math.sqrt(g * loopRadius), 'm/s', 'At the limit gravity alone supplies the inward force. Mass cancels, so v² = g × radius.');
  }

  if (has(/\b(?:elevator|apparent weight)\b/) || has(/\blift\b/) && has(/\b(?:scale|normal (?:force|reaction)|weighs?)\b/)) {
    const a = value('accel'), up = has(/\b(?:up(?:wards?)?|rising|ascending)\b/), down = has(/\b(?:down(?:wards?)?|falling|descending)\b/);
    if (goal !== 'weight' || !mass || !has(/\b(?:scale|apparent|normal|weigh\w*)\b/)) return null;
    if (fits('mass') && has(/\bfree[- ]?fall\w*\b/)) return answer('The scale reads', 0, 'N', 'In free fall the scale does not push on the rider.');
    if (fits('mass') && has(/\b(?:at rest|stationary)\b/) ||
      (fits('mass') || fits('mass', 'speed')) && has(/\b(?:steady|constant|uniform)[ -](?:speed|velocity|[\d.]+ ?m\/s)\b/))
      return answer('The scale reads', mass * g, 'N', 'At constant velocity acceleration is zero, so the scale balances gravity.');
    if (!fits('mass', 'accel') || a === undefined || up && down || a > 0 && !up && !down || up && a < 0) return null;
    const signed = (down ? -Math.abs(a) : a) * (has(/\b(?:slowing|slows|decelerat\w*)\b/) ? -1 : 1);
    return answer('The scale reads', mass * (g + signed), 'N', 'The scale balances weight and supplies the net upward force. Use mass × (g + upward acceleration).');
  }

  const embeds = has(/\b(?:embed\w*|lodg\w*|stick(?:s|ing)?|stuck|bur(?:y|ies|ied)|ballistic pendulum)\b/);
  if (embeds && (high || has(/\b(?:bullet|pellet|projectile|ballistic pendulum)\b/) && !fast)) {
    if (!high || !fits('mass', 'mass', 'speed') || !speed || !has(/\b(?:swing\w*|rise\w*|string|pendulum|hang\w*|suspend\w*|rope)\b/)) return null;
    const [first, second] = of('mass');
    const isProjectile = (q: Quantity) => /^\s*(?:\w+ )?(?:bullet|pellet|dart|projectile|slug|ball)\b/.test(q.after) ||
      /\b(?:bullet|pellet|dart|projectile|slug|ball) (?:of (?:mass )?|weighing |with (?:a )?mass (?:of )?)?$/.test(q.before);
    const isBlock = (q: Quantity) => /^\s*(?:\w+ )?(?:block|target|bob|pendulum)\b/.test(q.after) ||
      /\b(?:block|target|bob) (?:of (?:mass )?|weighing |with (?:a )?mass (?:of )?)?$/.test(q.before);
    const a = isProjectile(first!) || isBlock(second!), b = isProjectile(second!) || isBlock(first!);
    if (a === b) return null;
    const projectile = a ? first! : second!;
    const together = projectile.value * speed / (first!.value + second!.value);
    return answer('Maximum rise', together ** 2 / (2 * g), 'm', 'Momentum is conserved as the projectile sticks in the stationary block. The combined kinetic energy then becomes gravitational potential energy.');
  }

  const chase = has(/\b(?:catch(?:es|ing)?(?: up)?|overtak\w*|chas(?:e[sd]?|ing)|pursu\w*)\b/);
  if (chase || has(/\b(?:meet(?:s|ing)?|pass each other)\b/)) {
    const headOn = has(/\b(?:towards? (?:each other|one another)|head[- ]on|opposite directions?|approach(?:ing)? each other)\b/);
    const aCar = value('accel');
    if (aCar !== undefined) {
      if (gravityGiven || headOn || !chase || !(has(rest) || has(/\bparked\b/)) || !(aCar > 0) || !speed || speed < 0 ||
        !(fits('speed', 'accel') || fits('speed', 'accel', 'length') || fits('speed', 'accel', 'time'))) return null;
      if (distance !== undefined && !has(/\b(?:ahead|behind|head start|gap)\b/) || time && !has(/\b(?:later|delay\w*|head start)\b/)) return null;
      const lead = distance ?? speed * (time ?? 0);
      const t = (speed + Math.sqrt(speed ** 2 + 2 * aCar * lead)) / aCar;
      const why = 'From rest the pursuer travels ½at². Set this equal to the head start plus the leader’s speed times time, and take the positive time.';
      if (goal === 'time') return answer('Time from the accelerating start', t, 's', why);
      if (goal === 'length') return answer('Distance from the accelerating start', aCar * t ** 2 / 2, 'm', why);
      return null;
    }
    if (gravityGiven || !(fits('speed', 'speed', 'length') || fits('speed', 'speed', 'time')) ||
      headOn && chase || !headOn && !chase && !has(/\bsame direction\b/)) return null;
    const [one, two] = of('speed'), a = one!.value, b = two!.value;
    if (!(a > 0 && b > 0)) return null;
    const delay = time ?? 0;
    if (has(/\b(?:away from|moving apart|opposite ways)\b/) || delay && (headOn || !has(/\b(?:later|earlier|before|after|head start|delay\w*)\b/))) return null;
    const between = text.slice(one!.index + one!.raw.length, two!.index);
    const before = one!.before, after = two!.after.split(/[.?!]|\b(?:when|how|what)\b/)[0]!;
    // A gap belongs to the subject of "is behind" or "has a head start". A later departure
    // between two sentences belongs to the second traveler unless it explicitly compares them.
    const firstBehind = delay
      ? /\b(?:later|after|delay\w*)\b/.test(before) || /\b(?:later than|after (?:a|the)|starts? later than)\b/.test(between) ||
        /\b(?:earlier|before|head start)\b/.test(after)
      : /\b(?:behind|chas(?:es|ing)|pursu\w*|catch(?:es)? up (?:to|with))\b/.test(before) ||
        /\b(?:chas(?:es|ing)|pursu\w*|catch(?:es)? up (?:to|with)|is (?:\d[^.]* )?behind (?:a|the)|starts? [^.]*behind (?:a|the))\b/.test(between) ||
        /\bahead\b/.test(after) || /\bahead\b/.test(between) && !/\b(?:is|starts?|has) [^.]*ahead (?:of|by)\b/.test(between);
    const leader = firstBehind ? b : a, follower = firstBehind ? a : b;
    const gap = distance ?? leader * delay, closing = headOn ? a + b : follower - leader;
    if (!(gap > 0 && closing > 0)) return null;
    const t = gap / closing, why = headOn ? 'Divide the gap by the sum of the two speeds.' :
      'Divide the head start by the difference in speeds. Both speeds stay constant.';
    if (goal === 'time') {
      const fromLeader = delay && has(/\b(?:after|from|since) (?:the )?(?:first|earlier|slower)\b/);
      const seconds = fromLeader ? t + delay : t;
      const hours = has(/\b(?:hours?|hrs?|km\/h|mph)\b/) && !has(/\b(?:minutes?|seconds?)\b/);
      const minutes = has(/\b(?:minutes?|mins?)\b/) && !has(/\bseconds?\b/);
      return answer(delay ? `Time after the ${fromLeader ? 'earlier' : 'later'} departure` : 'Time until they meet',
        hours ? seconds / 3600 : minutes ? seconds / 60 : seconds, hours ? 'h' : minutes ? 'min' : 's', why);
    }
    if (goal !== 'length') return null;
    const first = has(/\b(?:first|former)\b/), second = has(/\b(?:second|latter)\b/);
    if (headOn && first === second) return null;
    const v = first ? a : second ? b : follower;
    const d = v * (t + (v === leader ? delay : 0)), km = has(/\bkm\b|kilomet/);
    return answer('Distance from the start', km ? d / 1000 : d, km ? 'km' : 'm', why + ' Multiply by the selected speed for the distance traveled.');
  }

  if (has(/\bspring\b/)) {
    if ((fast || has(/\b(?:period|frequency|oscillat\w*|how high|height|launch\w*)\b/)) && !['force', 'stiffness', 'length'].includes(goal ?? '')) return;
    const k = value('stiffness'), x = distance;
    if (has(/\b(?:long|length|relaxed|natural|unstretched|original)\b/) && !has(/\b(?:change in length|extension|stretche[sd]|compressed)\b/) || gravityGiven && !mass) return null;
    if (goal === 'force' && k && x !== undefined && fits('length', 'stiffness'))
      return answer('Spring force magnitude', k * x, 'N', 'The restoring force is stiffness × stretch or compression, back toward equilibrium.');
    if (goal === 'stiffness' && x && (fits('force', 'length') || fits('mass', 'length'))) {
      const stiffness = (force ?? mass! * g) / x;
      return answer('Spring stiffness', stiffness, 'N/m', 'Divide the applied force by the change in length.' + (mass ? ' At equilibrium the applied force is the hanging weight.' : ''),
        mass ? { kind: 'spring', stiffness, mass, stretch: x } : undefined);
    }
    if (goal === 'length' && k && (fits('force', 'stiffness') || fits('mass', 'stiffness')))
      return answer('Change in length', (force ?? mass! * g) / k, 'm', 'Divide the applied force by stiffness. A hanging load applies its weight.');
    if ((goal === 'energy' || goal === 'work') && k && x && fits('length', 'stiffness'))
      return answer('Elastic energy', k * x ** 2 / 2, 'J', 'The force rises linearly, so work = ½ × stiffness × stretch².');
    return null;
  }

  if (has(/\b(?:lever|see[- ]?saw|fulcrum|balance[sd]? (?:on|about) a pivot)\b/)) {
    const load = mass ? 'mass' : 'force';
    if (gravityGiven || !distance || !value(load) || !has(/\b(?:balanc\w*|equilibrium|level|horizontal)\b/)) return null;
    const why = 'Equal and opposite turning effects balance. Each is the load times its perpendicular distance from the pivot.';
    // Pair the complete side by its adjacent measurements, even when the question comes first.
    if (facts.length !== 3) return null;
    const [a, b, c] = facts as [Quantity, Quantity, Quantity];
    const split = (q: Quantity, next: Quantity) => /\b(?:what|where|how|balance[sd]?|opposite|other side|while|and)\b|[.;?]/.test(text.slice(q.index + q.raw.length, next.index));
    const otherFirst = a.dim === b.dim || b.dim !== c.dim && split(a, b) && !split(b, c);
    const needed = otherFirst ? b.value * c.value / a.value : a.value * b.value / c.value;
    if (goal === 'length' && fits(load, load, 'length')) return answer('Distance from the pivot', needed, 'm', why);
    if ((goal === load || goal === 'weight' && load === 'force') && fits(load, 'length', 'length')) return answer('Balancing load', needed, mass ? 'kg' : 'N', why);
    return null;
  }

  const turns = value('turns'), circle = 2 * Math.PI;
  // The speed of the whole bike is the rolling speed of its wheels, unless the bike stands still.
  const riding = has(/\bhow fast (?:is|does|will|was) the (?:bike|bicycle|cyclist|rider|car|cart|scooter|skateboard|truck|train) (?:mov|go|travel)/) &&
    !has(/\b(?:stationary|exercise|upside|stand|lifted|jacked|off the ground|spins? freely|stuck)\b/);
  const rolling = (riding || has(/\b(?:rolls?|rolling|rolled)\b/)) && has(/\b(?:wheels?|tires?|tyres?|bicycle|bike)\b/) && !has(/\b(?:ramp|slope|incline|hill)\b/);
  if (rolling || rate !== undefined || turns !== undefined || has(/\b(?:rpm|rps|rad\/s|angular (?:speed|velocity)|rim|tangential (?:speed|velocity)|revolutions?|rotations?)\b/)) {
    if (has(/\b(?:centripetal|inward|period)\b/) && (goal === 'force' || goal === 'other')) return;
    if (gravityGiven || has(/\b(?:accelerat\w*|slows?|speeds up)\b/)) return null;
    if (rolling) {
      if (/\b(?:slips?|slipping|skidding|top|bottom|contact point)\b/.test(text.replace(/\b(?:without|no) slip(?:ping)?\b/g, ''))) return null;
      const why = 'Without slipping, each turn moves the wheel forward by one circumference.';
      if (goal === 'length' && radius && turns && fits('length', 'turns'))
        return answer('Distance traveled', radius * circle * turns, 'm', why);
      if (goal === 'length' && radius && rate && time && fits('length', 'rate', 'time'))
        return answer('Distance traveled', radius * rate * time, 'm', why);
      if (goal === 'turns' && fits('length', 'length')) {
        const sizes = of('length').filter(q => /(?:radius|diameter)\s*(?:of|is|=)?\s*$/.test(q.before) || /^\s*(?:in )?(?:radius|diameter)\b/.test(q.after));
        if (sizes.length !== 1) return null;
        const r = sizes[0]!.value / (has(/\bdiameter\b/) ? 2 : 1), travel = of('length').find(q => q !== sizes[0])!;
        return answer('Number of turns', travel.value / (circle * r), 'turns', why);
      }
      if (fast && radius && rate && fits('length', 'rate')) return answer('Rolling speed', rate * radius, 'm/s', why);
    }
    if (fast && fits('rate', 'length') && radius && rate && has(/\b(?:rim|edge|point|tangential|linear|outer|tip|surface|periphery)\b/))
      return answer('Rim speed', rate * radius, 'm/s', 'Linear speed = angular speed in radians per second × radius.', { kind: 'circle', radius, speed: rate * radius });
    if (goal === 'radius' && fits('rate', 'speed') && rate && speed) {
      const diameter = has(/\bdiameter\b/);
      return answer(diameter ? 'Diameter' : 'Radius', speed / rate * (diameter ? 2 : 1), 'm', 'Divide rim speed by angular speed to get the radius.');
    }
    if (goal === 'turns' && fits('rate', 'time') && rate && time) {
      const total = rate * time / circle, full = has(/\b(?:complete|full|whole) (?:turns|rotations|revolutions)\b/);
      return answer(full ? 'Completed turns' : 'Number of turns', full ? Math.floor(total + 1e-10) : total, 'turns', 'Multiply angular speed by time and divide by 2π radians per turn.');
    }
    if (goal === 'angle' && fits('rate', 'time') && rate && time)
      return answer('Angle turned', rate * time, 'rad', 'Multiply angular speed by elapsed time.');
    if (goal === 'time' && fits('rate', 'turns') && turns && rate)
      return answer('Time taken', circle * turns / rate, 's', 'Divide the total angle in radians by the angular speed.');
    if (goal === 'rate' || goal === 'rpm' || goal === 'rps') {
      const omega = fits('rate') ? rate : fits('turns', 'time') ? circle * turns! / time! : fits('speed', 'length') && radius ? speed! / radius : undefined;
      if (!omega) return null;
      const why = fits('speed', 'length') ? 'Divide rim speed by radius. ' : fits('turns', 'time') ? 'Divide turns by time. ' : '';
      if (goal === 'rps') return answer('Rotation rate', omega / circle, 'rev/s', why + 'One revolution is 2π radians.');
      return answer('Angular speed', goal === 'rpm' ? omega * 60 / circle : omega, goal === 'rpm' ? 'rpm' : 'rad/s', why + 'One turn is 2π radians and one minute is 60 seconds.');
    }
    return null;
  }

  if (goal === 'impulse' || impulse !== undefined || has(/\b(?:impulse|(?:average|mean) (?:impact |contact |net )?force|force of impact)\b/) ||
    goal === 'force' && has(/\b(?:contact|rebound\w*|hit back|collision|impact|stopp?\w*|to rest|from rest)\b/)) {
    if (gravityGiven) return null;
    const why = 'Impulse is the change in momentum, equal to average force × contact time.';
    if (goal === 'impulse' && fits('force', 'time')) return answer('Impulse', force! * time!, 'N·s', why);
    if (goal === 'force' && fits('impulse', 'time')) return answer('Average force', impulse! / time!, 'N', why);
    if (goal === 'time' && fits('impulse', 'force')) return answer('Contact time', impulse! / force!, 's', why);
    const speeds = of('speed');
    const horizontal = has(/\b(?:east|west|left|right)\b/), vertical = has(/\b(?:north|south|upwards?|downwards?)\b/);
    if (horizontal && vertical) return null;
    const reverse = has(/\beast\b/) && has(/\bwest\b/) || has(/\bleft\b/) && has(/\bright\b/) ||
      has(/\bnorth\b/) && has(/\bsouth\b/) || has(/\bupwards?\b/) && has(/\bdownwards?\b/) || has(/\b(?:back|backwards?|rebounds?|bounces? off|revers\w*|opposite|returns?)\b/);
    if (!mass || !speeds.length || speeds.length > 2 || has(/\b(?:perpendicular|right angles?)\b/)) return null;
    if (speeds.length === 1 && (reverse || !has(stop) && !has(rest) && !has(/\bchange in (?:speed|velocity)\b/))) return null;
    if (speeds.length === 2 && (has(stop) || has(rest)) && speeds.every(q => q.value !== 0)) return null;
    const v = speeds[1]?.value ?? 0, delta = reverse ? Math.abs(speed!) + Math.abs(v) : Math.abs(speed! - v);
    const explanation = why + (reverse ? ' The direction reverses, so the speed magnitudes add.' : '');
    const inputs: Dim[] = speeds.length === 1 ? ['mass', 'speed'] : ['mass', 'speed', 'speed'];
    if (goal === 'impulse' && fits(...inputs)) return answer('Impulse magnitude', mass * delta, 'N·s', explanation);
    if (goal === 'force' && time && fits(...inputs, 'time')) return answer('Average force magnitude', mass * delta / time, 'N', explanation);
    return null;
  }

  const kinetic = has(/\b(?:kinetic energy|ke)\b/), potential = has(/\b(?:potential energy|gravitational energy|gpe|pe)\b/);
  const lifting = has(lift);
  if (power !== undefined || goal === 'power' || has(/\bpower\b/) && (time || work)) {
    if (gravityGiven && (!lifting || !mass && goal !== 'mass')) return null;
    const why = 'Power is work divided by elapsed time.';
    if (goal === 'power' && time && fits('energy', 'time')) return answer('Average power', work! / time, 'W', why);
    if (goal === 'time' && power && fits('energy', 'power')) return answer('Time needed', work! / power, 's', why);
    if ((goal === 'work' || goal === 'energy') && power && time && fits('power', 'time'))
      return answer('Work done', power * time, 'J', 'Work is power multiplied by elapsed time.');
    if (goal === 'power' && force && speed && fits('force', 'speed')) return answer('Power', force * speed, 'W', 'Power = forward force × speed.');
    if (goal === 'force' && power && speed && fits('power', 'speed')) return answer('Forward force', power / speed, 'N', 'Power = forward force × speed.');
    if (fast && power && force && fits('power', 'force')) return answer('Speed', power / force, 'm/s', 'Power = forward force × speed.');
    const load = lifting && mass ? mass * g : force;
    const input = lifting && mass ? 'mass' : 'force';
    const reason = why + (input === 'mass' ? ' Lifting work is weight × height.' : ' Work is forward force × distance.');
    if (goal === 'power' && load && distance && time && fits(input, 'length', 'time')) return answer('Average power', load * distance / time, 'W', reason);
    if (goal === 'time' && load && distance && power && fits(input, 'length', 'power')) return answer('Time needed', load * distance / power, 's', reason);
    if ((high || goal === 'length') && load && power && time && fits(input, 'power', 'time')) return answer('Distance', power * time / load, 'm', reason);
    if (!lifting && goal === 'force' && distance && power && time && fits('length', 'power', 'time')) return answer('Force', power * time / distance, 'N', reason);
    if (lifting && goal === 'mass' && distance && power && time && fits('length', 'power', 'time')) return answer('Mass', power * time / (g * distance), 'kg', reason);
    return null;
  }

  const coaster = has(/\b(?:coaster|rollercoaster|conservation of energy|energy conservation)\b/);
  const hill = has(/\b(?:hill|ramp|incline|slope|track|slide|uphill|downhill|bottom|vertical drop|skier|sled)\b/);
  const slides = hill && !has(/\b(?:pendulum|roll\w*|spring|pulley|rough|pushed|pulled)\b/) &&
    has(/\b(?:frictionless|smooth|without friction|no friction|at rest|from rest|released|at the bottom|uphill)\b/);
  const conversion = (fast || high || goal === 'energy') && has(/\b(?:bottom|ground|falls?|dropped|turns? into|convert\w*|becomes?|maximum height)\b/);
  if ((coaster || slides && (fast || high) || conversion && kinetic) && !of('angle').length) {
    const heights = of('length'), speeds = of('speed');
    if (facts.some(q => !['mass', 'length', 'speed'].includes(q.dim)) || of('mass').length > 1 ||
      has(/\b(?:long|along|length|distance|width|wide)\b/)) return null;
    const why = 'With no losses, a drop in height increases speed squared by twice gravity times the drop. Mass cancels.';
    if (fast && heights.length && heights.length <= 2 && speeds.length <= 1 && (has(rest) || speed !== undefined)) {
      const [a, b] = heights;
      const targetFirst = b && (/\b(?:speed|fast|velocity)[^.,;?]*$/.test(a!.before) || /\b(?:starts?|starting|initially|from rest)[^.,;?]*$/.test(b.before));
      const drop = (a!.value - (b?.value ?? 0)) * (targetFirst ? -1 : 1);
      if (drop < 0 && !speed || speeds.length && has(rest) || has(/\b(?:what|find|calculate) (?:is )?(?:the )?(?:initial|starting) speed\b/)) return null;
      return answer('Final speed', Math.sqrt((speed ?? 0) ** 2 + 2 * g * drop), 'm/s', why);
    }
    if (high && !heights.length && speeds.length === 1 && (has(stop) || has(rest) || has(/\b(?:maximum|uphill|rise)\b/)))
      return answer('Vertical height', speed! ** 2 / (2 * g), 'm', why);
    if (goal === 'energy' && kinetic && (has(rest) || has(/\bfalls?\b/)) && fits('mass', 'length'))
      return answer('Kinetic energy at the bottom', mass! * g * distance!, 'J', 'All gravitational energy lost becomes kinetic energy.');
    return null;
  }

  if (kinetic) {
    if (gravityGiven || potential) return null;
    const why = 'Kinetic energy is ½ × mass × speed².';
    if (goal === 'energy' && fits('mass', 'speed'))
      return answer('Kinetic energy', mass! * speed! ** 2 / 2, 'J', why, { kind: 'steady', mass: mass!, speed: Math.abs(speed!) });
    if (fast && fits('mass', 'energy')) {
      const v = Math.sqrt(2 * work! / mass!);
      return answer('Speed', v, 'm/s', why, { kind: 'steady', mass: mass!, speed: v });
    }
    if (goal === 'mass' && speed && fits('speed', 'energy')) return answer('Mass', 2 * work! / speed ** 2, 'kg', why);
    return null;
  }

  if (potential || lifting && force === undefined && (goal === 'work' || goal === 'energy' || work !== undefined)) {
    if (has(/\b(?:elastic|electric|wide|long|radius|length|incline|ramp|by gravity|by the gravitational force)\b/)) return null;
    const why = 'The gain in gravitational potential energy equals the lifting work against gravity, mass × gravity × height.';
    if ((goal === 'energy' || goal === 'work') && fits('mass', 'length'))
      return answer(goal === 'work' ? 'Work done' : 'Potential energy', mass! * g * distance!, 'J', why);
    if ((high || goal === 'length') && fits('mass', 'energy')) return answer('Height', work! / (mass! * g), 'm', why);
    if (goal === 'mass' && distance && fits('length', 'energy')) return answer('Mass', work! / (distance * g), 'kg', why);
    return null;
  }

  if (goal === 'work' || has(/\bwork\b/) || work !== undefined) {
    if (gravityGiven) return null;
    const angle = value('angle'), angles: Dim[] = angle === undefined ? [] : ['angle'];
    const perpendicular = has(/\bperpendicular\b/), opposite = has(/\bopposite\b/);
    if (angle !== undefined && (angle > Math.PI || perpendicular || opposite) || perpendicular && opposite) return null;
    const cos = perpendicular ? 0 : opposite ? -1 : Math.cos(angle ?? 0);
    const why = 'Work is force × distance' + (angle === undefined && !opposite && !perpendicular && goal !== 'angle' ? ' along the force.' : ' × cosine of the angle between them.');
    if (goal === 'work' && fits('force', 'length', ...angles)) return answer('Work done', force! * distance! * cos, 'J', why);
    if (Math.abs(cos) < 1e-9) return null;
    if (goal === 'force' && distance && fits('energy', 'length', ...angles)) return answer('Force', work! / (distance * cos), 'N', why);
    if (goal === 'length' && force && fits('energy', 'force', ...angles)) return answer('Distance', work! / (force * cos), 'm', why);
    if (goal === 'angle' && !opposite && !perpendicular && force && distance && fits('energy', 'force', 'length'))
      return answer('Angle', Math.acos(work! / (force * distance)) * 180 / Math.PI, 'degrees', why);
    return null;
  }
}
