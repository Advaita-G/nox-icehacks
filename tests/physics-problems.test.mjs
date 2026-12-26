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
