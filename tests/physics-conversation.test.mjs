import test from 'node:test';
import assert from 'node:assert/strict';
import { manualCommand } from '../src/input/manual.ts';
import { AssistantActions } from '../src/assistant/actions.ts';
import { readPhysics } from '../src/assistant/measure.ts';
import { rampBall } from '../src/physics/examples.ts';
import { initPhysics, Physics } from '../src/physics/engine.ts';
await initPhysics();

test('speech and typed mass changes resolve labels and preserve units', () => {
  const setup = rampBall();
  for (const text of ["Set the ball’s mass to two kilograms.", "change the mass of the ball to 2 kg", "make the ball 2000 grams"]) {
    const command = manualCommand(text, setup, 'ramp', 'id');
    assert.deepEqual(command.operations, [{ type:'set-property', property:'mass', id:'ball', value:2 }]);
  }
  assert.equal(manualCommand('make the ball 2 meters wide',setup,'ball','id'), undefined);
  assert.throws(() => manualCommand('set its mass to 0 kg',setup,'ball','id'), /positive/);
  setup.objects.push({...setup.objects.at(-1),id:'other',label:'Ball'});
  assert.throws(() => manualCommand("set the ball's mass to 3 kg",setup,'ball','id'), /more than one/i);
});

test('speed, position, gravity and mass use the current solver sample without stopping or editing', async () => {
  const scene = rampBall(), physics = new Physics(scene);
  try {
    for(let step=0;step<60;step++) physics.step();
    const before=physics.sample();
    const value=before.bodies.find(o=>o.objectId==='ball');
    const actions=new AssistantActions({ measure: text => readPhysics(text,scene,physics.sample(),'ball') });
    const reply=async text=>(await actions.handle(text)).message;
    assert.ok((await reply('Nox, how fast is the ball moving?')).includes(value.speed.toFixed(3)+' m/s'));
    assert.ok((await reply('Where is the ball?')).includes(value.position.x.toFixed(3)));
    assert.match(await reply("what's its mass?"), /1 kg/);
    assert.match(await reply('What is gravity?'), /-9.81/);
    assert.match(await reply('How fast is the cart?'), /couldn.t find/i);
    assert.deepEqual(physics.sample(),before);
  } finally {physics.free()}
});

test('specialist scene phrases keep customization in review',async () => {
  const actions=new AssistantActions({create:name=>name,review: async()=>({message:'review',changes:[],reviewRequired:true})});
  assert.equal((await actions.handle('Can you simulate a pendulum?')).message,'pendulum');
  assert.equal((await actions.handle('simulate a pendulum with a 20 kg weight')).message,'review');
});

test('timed commands stop on a solver tick and a new play drops the previous limit', async () => {
  const { Workbench } = await import('../src/physics/experiments.ts');
  const bench = new Workbench(rampBall());
  try {
    const actions = new AssistantActions({ run: seconds => { bench.play(seconds); return 'running'; } });
    await actions.handle('Nox, run for two seconds.');
    for (let i = 0; i < 300 && bench.running; i++) bench.tick();
    assert.equal(bench.running, false);
    assert.equal(bench.physics.ticks, 240);
    assert.equal(bench.selected.run.samples.at(-1).simulationTime, 2);
    assert.throws(() => bench.play(30), /duration/);
    await actions.handle('Run for 0.1 seconds');
    bench.pause();
    bench.play();
    for (let i = 0; i < 13; i++) bench.tick();
    assert.equal(bench.running, true);
  } finally { bench.physics.free(); }
});

test('Moon comparison uses the same starting pose, retains the baseline, and stops at the same tick', async () => {
  const { Workbench } = await import('../src/physics/experiments.ts');
  const bench = new Workbench(rampBall());
  try {
    assert.throws(() => bench.prepareMoonRun(), /at least/);
    const initial = bench.sample.bodies;
    bench.play(2);
    for (let i = 0; i < 240; i++) bench.tick();
    const first = bench.sample;
    const actions = new AssistantActions({ moon: () => { const seconds = bench.prepareMoonRun(); bench.play(seconds); return String(seconds); } });
    assert.equal((await actions.handle('Compare with Moon gravity')).message, '2');
    assert.deepEqual(bench.sample.bodies, initial);
    for (let i = 0; i < 300 && bench.running; i++) bench.tick();
    assert.equal(bench.running, false);
    assert.equal(bench.sample.simulationTime, first.simulationTime);
    assert.deepEqual(bench.experiment.baseline.run.samples.at(-1), first);
    const speed = sample => sample.bodies.find(b => b.objectId === 'ball').speed;
    assert.ok(speed(bench.sample) < speed(first));
    assert.throws(() => bench.prepareMoonRun(), /already pinned/);
  } finally { bench.physics.free(); }
});

test('graph and step commands have local actions without requiring a comparison baseline', async () => {
  const actions = new AssistantActions({ measurements: () => 'plot', step: () => 'step' });
  assert.equal((await actions.handle('Can you show me the graph?')).message, 'plot');
  assert.equal((await actions.handle('Step forward.')).message, 'step');
});
