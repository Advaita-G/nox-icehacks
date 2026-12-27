import test from 'node:test';
import assert from 'node:assert/strict';
import { asksProblem, isProblemScene, measureFinish, motionPoints, readProblem, reportProblem } from '../src/physics/problems.ts';
import { initPhysics, Physics, SAMPLE_EVERY } from '../src/physics/engine.ts';
import { AssistantActions } from '../src/assistant/actions.ts';

await initPhysics();
const g = 9.81;
/** Runs the built scene in the real solver, exactly as the bench records it. */
function simulate(problem) {
  const physics = new Physics(problem.scene), samples = [physics.sample()], ticks = Math.round(problem.seconds * 120) + 6;
  for (let i = 1; i <= ticks; i++) { const sample = physics.step(); if (i % SAMPLE_EVERY === 0 || i === ticks) samples.push(sample); }
  physics.free(); return samples;
}
const roll = (h, angle, gravity) => Math.sqrt(2 * h / Math.sin(angle * Math.PI / 180) / (gravity * Math.sin(angle * Math.PI / 180) / 1.4));

const friend = [
  "The ramp is inclined at 35 degrees and the ball is coming down from a height of 30 ft. How long would it take for the ball to come down on the moon, and how long on Earth's normal gravity?",
  "so there's a ramp at thirty-five degrees and a ball is coming down and the elevated height is about thirty feet how long would it take on the moon and how long on earth's normal gravity",
  'A 5 kg ball rolls down a 35° ramp that is 30 feet high. How long does it take on the Moon and on Earth?',
];
for (const [i, question] of friend.entries()) test(`the ramp question is solved and simulated on both worlds, wording ${i + 1}`, () => {
  const { solved } = readProblem(question), samples = simulate(solved);
  assert.deepEqual(solved.finishes.map(f => f.label), ['on the Moon', 'on Earth']);
  for (const [finish, gravity] of [[solved.finishes[0], 1.62], [solved.finishes[1], g]]) {
    assert.ok(Math.abs(finish.expected - roll(9.144, 35, gravity)) < 1e-6);
    assert.ok(Math.abs(measureFinish(samples, finish).value / finish.expected - 1) < .002);
  }
  assert.match(reportProblem(solved, samples), /Moon: 6\.93 s[^\n]*\nEarth: 2\.82 s[^\n]*\nSimulation measured 6\.93 s on the Moon and 2\.82 s on Earth\./);
  assert.match(solved.why, /weight does not change/);
});

/** Question, text the answer must contain. Expected values are worked out independently of the solver. */
const known = [
  ['How long does it take a ball to fall from 20 m?', '2.02 s'],
  ['How long does it take a 10 kg and a 1 kg ball to fall 20 m?', '2.02 s'],
  ['A stone hits the ground at 25 m/s. From what height was it dropped?', '31.9 m'],
  ['A ball is dropped and falls for 3 seconds. How far did it fall?', '44.1 m'],
  ['A ball is thrown straight up at 15 m/s. How high does it go?', '11.5 m'],
  ['A ball is thrown downward at 5 m/s from a 30 m building. When does it land?', '2.02 s'],
  ['How much does a 70 kg person weigh on the moon?', '113 N'],
  ['A ball rolls off a 1.2 m high table horizontally at 3 m/s. How far from the table does it land?', '1.48 m'],
  ['A cannon fires at 30 m/s at 60 degrees from a cliff 80 m high. How far does it go?', '112 m'],
  ['What speed is needed to launch a ball 50 m at 45 degrees?', '22.1 m/s'],
  ['A car accelerates from rest at 3 m/s^2 for 6 seconds. How far does it go?', '54 m'],
  ['A car goes from 0 to 60 mph in 4 seconds. What is its acceleration?', '6.71 m/s²'],
  ['A bus slows down from 25 m/s to 10 m/s in 5 s. What is the deceleration?', '-3 m/s²'],
  ['A car travelling at 20 m/s skids to a stop, the coefficient of friction is 0.7. How far does it skid?', '29.1 m'],
  ['A 10 kg box is pushed with a force of 50 N with coefficient of friction 0.3. What is the acceleration?', '2.06 m/s²'],
  ['A 10 kg box is pushed with 20 N, friction coefficient 0.5. Does it move?', 'does not move'],
  ['What is the kinetic energy of a 2 kg ball moving at 3 m/s?', '9 J'],
  ['A train travels 120 km in 2 hours. What is its speed?', '60 km/h'],
  ['A block slides down a 10 m long incline at 30 degrees with a coefficient of friction of 0.2. How long does it take?', '2.5 s'],
  ['A box sits on a 10 degree ramp 5 m long with coefficient of friction 0.4. Does it slide?', 'does not slide'],
  ['A ball rolls up a 20 degree ramp at 6 m/s. How far does it go?', '7.51 m'],
  ['A cylinder rolls down a 3 m high, 25 degree slope. How fast is it at the bottom?', '6.26 m/s'],
  ['A pendulum 1.5 m long is released from 60 degrees. What is its speed at the bottom?', '3.84 m/s'],
  ['How long must a pendulum be to have a period of 2 seconds?', '0.994 m'],
  ['A 0.5 kg mass on a spring with k = 200 N/m is pulled 10 cm. What is the period and maximum speed?', '0.314 s'],
  ['A 2 kg mass stretches a spring 10 cm. What is the spring constant?', '196 N/m'],
  ['A 2 kg ball moving at 3 m/s hits a 1 kg ball at rest. The collision is elastic. What are the final velocities?', '4 m/s'],
  ['A 1500 kg car at 20 m/s collides with a 1000 kg car at rest and they stick together. How fast do they move?', '12 m/s'],
  ['A 0.01 kg bullet at 400 m/s embeds in a 2 kg block at rest. How fast do they move?', '1.99 m/s'],
  ['A 0.2 kg ball moves in a circle of radius 0.8 m at 4 m/s. What is the centripetal force?', '4 N'],
  ['A car goes around a flat curve of radius 50 m with friction coefficient 0.8. What is the max speed?', '19.8 m/s'],
  ['Two masses, 3 kg and 5 kg, hang over a pulley. What is the acceleration and tension?', '36.8 N'],
  ['What is the terminal velocity of an 80 kg skydiver with area 0.7 m^2 and drag coefficient 1.0?', '42.8 m/s'],
  ['A ball is dropped from 2 m with a coefficient of restitution of 0.8. How high does it bounce?', '1.28 m'],
  ['A satellite orbits at 400 km. What is its speed?', '7,673 m/s'],
  ['A satellite has a period of 24 hours. How high does it orbit the Earth?', '35,870 km'],
  ['A person pulls a 20 kg sled with 100 N at an angle of 30 degrees. What is the acceleration?', '4.33 m/s²'],
  ['A person pulls a 20 kg sled with 100 N at an angle of 30 degrees. The coefficient of friction is 0.2. What is the acceleration?', '2.87 m/s²'],
  ['A 4 kg block on a table is tied over a pulley to a hanging 2 kg block. The coefficient of friction is 0.1. What is the acceleration?', '2.62 m/s²'],
];
for (const [question, expected] of known) test(`answers and simulates: ${question}`, () => {
  const reading = readProblem(question); assert.ok(reading?.solved, JSON.stringify(reading));
  const { solved } = reading; assert.ok(solved.answer.includes(expected), solved.answer); assert.ok(solved.scene, 'must be simulated');
  const samples = simulate(solved);
  for (const finish of solved.finishes) {
    const measured = measureFinish(samples, finish); assert.ok(measured, 'the run must reach its finish');
    assert.ok(Math.abs(measured.value - finish.expected) <= Math.max(.005, Math.abs(finish.expected) * .02), `${finish.kind} ${measured.value} expected ${finish.expected}`);
  }
  assert.match(reportProblem(solved, samples), /Simulation measured/); assert.doesNotMatch(reportProblem(solved, samples), /trust the formula|NaN|undefined|Infinity/);
});

test('the camera gets the whole path, and a question scene is marked so the Moon button cannot change it', () => {
  const { solved } = readProblem('A ball is thrown at 20 m/s at an angle of 40 degrees. How far does it go on Earth and the Moon?');
  const points = motionPoints(solved), range = solved.finishes[1].range;
  assert.ok(Math.abs(Math.max(...points.map(p => p.x)) - range) < range * .03); assert.equal(isProblemScene(solved.scene), true);
});
test('scene commands and live measurements are never taken as word problems', () => {
  for (const text of ['make the ramp 35 degrees', 'set the ball mass to 2 kg', 'move the ball 2 m left', 'how fast is the ball', 'how fast is the ball after 2 seconds', 'what is gravity', 'what is the mass of the ball',
    'create a ramp and run for 2 seconds', 'run for two seconds', 'compare with the moon', 'gravity -1.62', 'create a pendulum', 'increase the ramp height by 1 m']) assert.equal(readProblem(text), undefined, text);
});
test('a problem with facts the solver does not cover is not answered with a partial result', () => {
  for (const text of ['A ball is thrown at 20 m/s at 40 degrees toward a wall 30 m away. How high does it hit?', 'A car is moving at 20 m/s. A truck is 50 m behind at 30 m/s. When do they meet?',
    'A sled slides down a 30 degree hill 20 m long and then along flat snow for 15 m with friction 0.1. How fast is it at the end?', 'A hoop rolls down a 30 degree ramp 5 m long. How long does it take?']) {
    assert.equal(readProblem(text), undefined, text); assert.equal(asksProblem(text), true, text);
  }
});

function host(overrides = {}) {
  const calls = [];
  const names = ['demo', 'run', 'pause', 'reset', 'baseline', 'compare', 'save', 'source', 'select', 'cancel', 'apply'];
  return { calls, asksProblem, waiting: message => calls.push(`waiting:${message.slice(0, 13)}`),
    solve: text => { const reading = readProblem(text); return !reading ? undefined : 'ask' in reading ? reading : { run: () => { calls.push('solved'); return reading.solved.answer; } }; },
    ...Object.fromEntries(names.map(name => [name, () => { calls.push(name); return name; }])),
    review: async text => { calls.push(`review:${text}`); return { message: 'About 5 s.', reviewRequired: true, changes: ['scene'] }; }, ...overrides };
}
test('a missing value is asked for once and a short reply completes the question', async () => {
  for (const reply of ['35 degrees', '35', 'thirty five', "it's 35 degrees."]) {
    const h = host(), actions = new AssistantActions(h);
    assert.match((await actions.handle('How long does a ball take to roll down a 30 ft high ramp?')).message, /angle of the ramp/);
    assert.match((await actions.handle(reply)).message, /2\.82 s/, reply); assert.deepEqual(h.calls, ['solved']);
  }
  const h = host(), actions = new AssistantActions(h);
  await actions.handle('How long does a ball take to roll down a 30 ft high ramp?');
  assert.equal((await actions.handle('pause')).message, 'pause');
});
test('a question for the model is applied and run instead of waiting for a yes', async () => {
  const h = host(), actions = new AssistantActions(h), question = 'A hoop rolls down a 30 degree ramp 5 m long. How long does it take?';
  const result = await actions.handle(question);
  assert.deepEqual(h.calls, ['waiting:This question', `review:${question}`, 'apply', 'run']);
  assert.equal(result.reviewRequired, false); assert.match(result.message, /did not check its numbers/);
});
test('a failed model request is explained in plain words and leaves nothing half done', async () => {
  const h = host({ review: async () => { throw new Error('The AI service returned an error.'); } }), actions = new AssistantActions(h);
  await assert.rejects(actions.handle('A hoop rolls down a 30 degree ramp 5 m long. How long does it take?'), /could not solve this one/);
  assert.match((await actions.handle('How long does it take a ball to fall from 20 m?')).message, /2\.02 s/);
});
test('an ordinary edit still waits for confirmation', async () => {
  const h = host(), actions = new AssistantActions(h);
  assert.equal((await actions.handle('make the ramp 35 degrees')).reviewRequired, true); assert.deepEqual(h.calls, ['review:make the ramp 35 degrees']);
});

// Each answer names just the requested value. The explanation carries the physical assumptions.
const formulas = [
  ['A 500 g cart accelerates at 6 m/s². What net force acts on it?', '3 N'],
  ['How much force accelerates 12 kg at 2.5 m/s^2?', '30 N'],
  ['What is the mass if 24 N accelerates an object at 4 m/s²?', '6 kg'],
  ['At 3 m/s² a body needs a net force of 45 newtons. Find its mass.', '15 kg'],
  ['What acceleration does a 15 N net force give a 5 kg cart?', '3 m/s²'],
  ['On a frictionless surface, 250 grams is pushed by 2 N. Calculate the acceleration.', '8 m/s²'],
  ['A block slides down a 30 degree incline with friction coefficient 0.2. Find its acceleration.', '3.21 m/s²'],
  ['With μ = 0.25, what is the acceleration of a 4 kg crate sliding down a 45° ramp?', '5.2 m/s²'],
  ['An elevator rises at a constant speed of 3 m/s. What does the scale read for a 70 kg passenger?', '687 N'],
  ['Find the apparent weight of a 50 kg person descending in a lift at steady velocity.', '491 N'],
  ['A bus passes at 12 m/s as a car starts from rest at 3 m/s². When does the car catch up?', '8 s'],
  ['A police car accelerates from rest at 4 m/s^2 as a truck passes at 20 m/s. How far before it catches the truck?', '200 m'],
  ['A wheel of radius 20 cm rolls without slipping at 5 revolutions per second. How fast is it moving?', '6.28 m/s'],
  ['How far does a bicycle wheel of diameter 70 cm roll in 12 turns?', '26.4 m'],
  ['A wheel rolls 10 m without slipping. Its radius is 25 cm. How many rotations does it make?', '6.37 turns'],
  ['A disk spins at 3 rev/s. What is its angular velocity?', '18.8 rad/s'],
  ['How many revolutions per second is 240 rpm?', '4 rev/s'],
  ['A 2 kg rock is dropped from 5 m. What is its kinetic energy just before hitting the ground?', '98.1 J'],
  ['How much work is done lifting a 10 kg box 2 m?', '196 J'],
  ['A rope pulls at 60 degrees with 80 N over 5 m. Calculate the work done.', '200 J'],
  ['It takes 300 J of work to push a crate 6 m. What force was applied?', '50 N'],
  ['How far can a 15 N force move a box doing 90 joules of work?', '6 m'],
  ['A 50 N force does 100 J of work over 4 m. At what angle was the force applied?', '60 degrees'],
  ['A crane does 12 kJ of work in 8 s. What is its average power?', '1,500 W'],
  ['Find the power needed to lift 50 kg through 3 m in 5 seconds.', '294 W'],
  ['How long does a 200 W motor need to do 1 kJ of work?', '5 s'],
  ['For 2 minutes a motor delivers 0.5 kW. How much energy is transferred?', '60,000 J'],
  ['A 3 kg object has a kinetic energy of 54 J. What is its speed?', '6 m/s'],
  ['At 36 km/h its kinetic energy is 200 joules. Find the mass.', '4 kg'],
  ['What is the KE of a 500 g ball at 4 m/s?', '4 J'],
  ['Find the gravitational potential energy of a 4 kg mass 5 m above the ground.', '196 J'],
  ['At what height does a 2 kg rock have 98.1 J of potential energy?', '5 m'],
  ['A load 3 m high stores 90 J of GPE. With g = 10 m/s², what is its mass?', '3 kg'],
  ['How fast will a coaster be going at 10 m if it starts at rest at 30 m?', '19.8 m/s'],
  ['A roller coaster starts at rest at 40 m high. How fast is it going at the bottom?', '28 m/s'],
  ['Starting at 6 m/s, a sled slides down a frictionless hill of height 5 m. Find its final speed.', '11.6 m/s'],
  ['A frictionless cart goes uphill at 14 m/s. How high can it rise before stopping?', '9.99 m'],
  ['A 1 kg ball at 3 m/s goes west then 3 m/s east in 2 s. What is the average force?', '3 N'],
  ['A 0.15 kg baseball moving at 40 m/s is hit back at 50 m/s. The contact lasts 0.01 s. What is the average force?', '1,350 N'],
  ['Over 20 ms a 200 g ball slows from 12 m/s to rest. Find the mean force magnitude.', '120 N'],
  ['What impulse does a 30 N force exert in 0.2 s?', '6 N·s'],
  ['A 0.5 kg ball hits a wall at 8 m/s and rebounds at 6 m/s. Find the change in momentum.', '7 N·s'],
  ['An impulse of 18 N s acts over 3 s. What was the average force?', '6 N'],
  ['A 60 kg person stands in an elevator accelerating upward at 2 m/s^2. What does the scale read?', '709 N'],
  ['In a lift with downward acceleration 1.5 m/s², find the apparent weight of a 70 kg rider.', '582 N'],
  ['A 60 km/h train leaves 1 hour before a 90 km/h train. How many hours before the faster catches up?', '2 h'],
  ['A train leaves at 60 km/h. Another leaves 1 hour later at 90 km/h. When does it catch up?', '2 h'],
  ['A cyclist at 8 m/s chases a runner 60 m ahead moving at 5 m/s. How long until the cyclist overtakes the runner?', '20 s'],
  ['Two trains start 240 km apart and travel toward each other at 50 km/h and 70 km/h. When do they meet?', '2 h'],
  ['Walking towards each other at 2 m/s and 3 m/s from 100 m apart, how far does the first walk before they meet?', '40 m'],
  ['A wheel spins at 120 rpm with radius 0.3 m. What is the speed of a point on the rim?', '3.77 m/s'],
  ['Find the tangential velocity of a wheel of diameter 80 cm rotating at 5 rad/s.', '2 m/s'],
  ['What angular speed in rpm corresponds to a wheel radius of 0.5 m and rim speed of 3 m/s?', '57.3 rpm'],
  ['A bike wheel has a radius of 35 cm and turns 3 times per second. How fast is the bike moving?', '6.6 m/s'],
  ['The wheels of a car have a diameter of 60 cm and rotate 600 times per minute. How fast is the car traveling?', '18.8 m/s'],
  ['A fan spins 5 times per second. What is its angular speed?', '31.4 rad/s'],
  ['A cyclist passes a parked car at 8 m/s. At that moment the car starts and accelerates at 2 m/s². How long until the car catches the cyclist?', '8 s'],
  ['A speeder at 30 m/s passes a parked police car. The police car accelerates at 3 m/s² right away. How far does it travel before it catches the speeder?', '600 m'],
  ['Convert 90 rpm to rad/s.', '9.42 rad/s'],
  ['A rotor turns at 10 radians per second. How many rpm is this?', '95.5 rpm'],
  ['How many turns does a fan make in 15 s at 240 rpm?', '60 turns'],
  ['At 12 rad/s, how many revolutions are made in 5 seconds?', '9.55 turns'],
  ['A wheel completes 60 rotations in 30 s. Find its angular speed.', '12.6 rad/s'],
  ['A bullet of mass 10 g moving at 400 m/s embeds in a 2 kg block on a string. How high does the block swing?', '0.202 m'],
  ['A suspended 990 g block is struck by a 10 g pellet at 200 m/s which sticks in it. Find the maximum rise.', '0.204 m'],
  ['A 20 kg child sits 3 m from the pivot of a seesaw. How far away must a 30 kg child sit to balance it?', '2 m'],
  ['On a balanced lever, 60 N acts 2 m from the fulcrum. What force is needed on the other side at 3 m?', '40 N'],
  ['A see-saw balances with 24 kg at 1.5 m. What mass sits opposite at 2 m?', '18 kg'],
  ['A spring with stiffness 300 N/m is compressed 4 cm. What force is needed?', '12 N'],
  ['How much force stretches a 2 N/cm spring by 80 mm?', '16 N'],
  ['A force of 45 N stretches a spring 15 cm. Find its stiffness.', '300 N/m'],
  ['By 5 cm a spring compresses under 4 newtons. What is the spring constant?', '80 N/m'],
  ['A spring has k = 100 N/m. How far will it stretch under a 25 N load?', '0.25 m'],
  ['What minimum speed keeps a car in contact at the top of a vertical loop of radius 5 m?', '7 m/s'],
  ['A vertical circle has diameter 8 m. How fast must the bucket move at the highest point to keep the string taut?', '6.26 m/s'],
];
for (const [question, expected] of formulas) test(question, () => {
  const { solved } = readProblem(question) ?? {};
  assert.equal(solved?.answer.match(/-?\d[\d,.]* [^ .]+/)?.[0], expected, solved?.answer ?? question);
  assert.equal(solved.answer.match(/\d[\d,.]*/g)?.length, 1, solved.answer);
  assert.match(solved.why, /Why/);
  if (!solved.scene) assert.doesNotMatch(reportProblem(solved, []), /too long/);
});

test('an unsupported target, ambiguous direction or extra fact prevents a formula answer', () => {
  for (const question of [
    'A resistor dissipates 80 J in 4 s. What is its electric power?',
    'A heater raises the temperature using 100 J in 5 s. What power does it supply?',
    'A car starts from rest at 3 m/s². When does it catch up?',
    'A 3 kg object accelerates at 2 m/s² for 4 s. What is the net force?',
    'A 4 kg box is on a slope with friction 0.2. What is the acceleration?',
    'A wheel slips while rolling at 5 revolutions per second. The radius is 1 m. How fast does it travel?',
    'A stationary bike has a 35 cm radius wheel that turns 3 times per second. How fast is the bike moving?',
    'A cyclist passes a parked car at 8 m/s. How long until the car catches the cyclist?',
    'How much work does a 10 N force do?', 'What power lifts 15 kg in 3 s?',
    'A 4 kg ball has 20 J kinetic energy. What is its momentum?',
    'A 3 kg ball moving at 4 m/s for 2 s. What is its kinetic energy?',
    'What is the potential energy of a 2 kg box 3 m high and 1 m wide?',
    'A roller coaster starts 20 m high at rest. How long until it reaches the bottom?',
    'A 2 kg ball changes direction from north at 4 m/s to east at 3 m/s. What impulse acts?',
    'A 2 kg ball strikes a wall at 8 m/s for 0.1 s. What is the average force?',
    'An elevator accelerates at 2 m/s². What does a scale read for a 60 kg rider?',
    'Cars are 40 m apart at 5 m/s and 6 m/s. When will they meet?',
    'A 20 km/h bus starts 2 hours later than a 30 km/h bus. When will it catch up?',
    'How fast is the rim of a wheel rotating at 90 rpm?',
    'A 5 g bullet at 300 m/s embeds in a 1 kg block. How far does the block slide?',
    'A 30 kg child sits on a seesaw. Where should a 20 kg child sit?',
    'A spring is compressed 5 cm. How much force is required?',
    'A spring stretches 5 cm with 10 N in 3 s. Find the stiffness.',
    'Find the minimum speed at the bottom of a loop of radius 8 m.',
  ]) assert.equal(readProblem(question)?.solved, undefined, question);
});

test('a formula answer keeps a true scene and never borrows a wrong one', () => {
  const scene = question => readProblem(question).solved.scene;
  assert.ok(scene('A 5 kg box is pushed with a 20 N force on a frictionless floor. What is its acceleration?'));
  assert.ok(scene('A 5 kg object falls 10 m. What is its kinetic energy just before it hits the ground?'));
  assert.equal(scene('A 60 kg person stands in an elevator accelerating upward at 2 m/s^2. What does the scale read?'), undefined);
  assert.equal(scene('A 0.5 kg book sits on a shelf 1.8 m high. Find its gravitational potential energy.'), undefined);
});
