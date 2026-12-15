import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceSession } from '../src/assistant/voice.ts';

function fixture(overrides = {}) {
  const recognizers = [], states = [], errors = [], transcripts = [], timers = new Map(), visibilityListeners = new Set();
  let timerId = 0;
  const visibility = { hidden: false, addEventListener: (_, fn) => visibilityListeners.add(fn), removeEventListener: (_, fn) => visibilityListeners.delete(fn) };
  const options = {
    recognitionFactory: () => {
      const rec = { aborts: 0, start() { this.onstart?.(); }, stop() {}, abort() { this.aborts++; }, onresult: null, onerror: null, onend: null, onstart: null };
      recognizers.push(rec); return rec;
    },
    visibility,
    setTimer: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimer: id => timers.delete(id),
    onState: state => states.push(state), onError: error => errors.push(error), onTranscript: text => transcripts.push(text),
    ...overrides,
  };
  const session = new VoiceSession(options);
  return { session, recognizers, states, errors, transcripts, timers, visibility, visibilityListeners,
    tick(ms) { for (const [id, item] of [...timers]) if (item.ms <= ms) { timers.delete(id); item.fn(); } },
    final(text) { const result = [{ transcript: text }]; result.isFinal = true; recognizers.at(-1).onresult?.({ resultIndex: 0, results: [result] }); },
  };
}

test('voice requires opt-in and emits one transcript only after suspending recognition', () => {
  let f;
  f = fixture({ onTranscript: text => { assert.equal(f.recognizers[0].aborts, 1); assert.equal(f.states.at(-1), 'thinking'); f.transcripts.push(text); } });
  assert.equal(f.session.supported, true); assert.equal(f.session.isActive, false); assert.equal(f.recognizers.length, 0);
  f.session.start(); f.session.start(); assert.equal(f.recognizers.length, 1); assert.equal(f.states.at(-1), 'listening');
  const late = f.recognizers[0].onresult;
  f.final('  Build a ramp  '); assert.deepEqual(f.transcripts, ['Build a ramp']);
  late({ resultIndex: 0, results: [Object.assign([{ transcript: 'duplicate' }], { isFinal: true })] });
  f.tick(5000); assert.equal(f.recognizers.length, 1); assert.deepEqual(f.transcripts, ['Build a ramp']);
  f.session.setThinking(false); f.tick(700); assert.equal(f.recognizers.length, 2);
  f.session.dispose();
});

test('explicit stop drops late events and never restarts', async () => {
  const f = fixture(); f.session.start(); const lateResult = f.recognizers[0].onresult;
  f.session.stop();
  lateResult({ results: [Object.assign([{ transcript: 'echo' }], { isFinal: true })] });
  f.tick(999999); f.session.setThinking(false);
  assert.equal(f.session.isActive, false); assert.equal(f.states.at(-1), 'idle');
  assert.equal(f.recognizers.length, 1); assert.equal(f.transcripts.length, 0); assert.equal(f.timers.size, 0);
});

test('permission, microphone and service errors stop truthfully with no automatic retry', () => {
  for (const error of ['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported', 'aborted']) {
    const f = fixture(); f.session.start(); f.recognizers[0].onerror({ error }); f.tick(999999);
    assert.equal(f.session.isActive, false, error); assert.equal(f.states.at(-1), 'error'); assert.equal(f.errors.length, 1);
    assert.equal(f.recognizers.length, 1); assert.equal(f.timers.size, 0);
  }
});

test('normal silence keeps hands-free mode enabled with capped restart backoff', () => {
  const f = fixture(); f.session.start();
  f.recognizers[0].onerror({ error: 'no-speech' }); f.recognizers[0].onend();
  assert.equal(f.recognizers.length, 1); f.tick(700); assert.equal(f.recognizers.length, 2);
  f.recognizers[1].onend(); f.tick(700); assert.equal(f.recognizers.length, 2);
  f.tick(1400); assert.equal(f.recognizers.length, 3); f.recognizers[2].onend(); f.tick(2100);
  assert.equal(f.session.isActive, true); assert.equal(f.errors.length, 0); assert.equal(f.recognizers.length, 4);
  for (let i = 0; i < 10; i++) { f.recognizers.at(-1).onend(); assert.ok([...f.timers.values()].every(timer => timer.ms <= 5000)); f.tick(5000); }
  f.session.dispose();
});

test('hidden page stops; visibility restoration does not silently re-enable the mic; disposal removes listener', () => {
  const f = fixture(); f.session.start(); f.visibility.hidden = true; for (const fn of f.visibilityListeners) fn();
  assert.equal(f.session.isActive, false); assert.equal(f.recognizers[0].aborts, 1);
  f.visibility.hidden = false; for (const fn of f.visibilityListeners) fn(); f.tick(999999); assert.equal(f.recognizers.length, 1);
  f.session.dispose(); assert.equal(f.visibilityListeners.size, 0); f.session.start(); assert.equal(f.recognizers.length, 1);
});

test('missing browser support and recognition start failure retain the typed fallback', () => {
  const unsupported = fixture({ recognitionFactory: null }); unsupported.session.start();
  assert.equal(unsupported.session.supported, false); assert.equal(unsupported.session.isActive, false); assert.match(unsupported.errors[0], /Type your request/);
  const failed = fixture({ recognitionFactory: () => ({ start() { throw new Error('not ready'); }, abort() {} }) });
  failed.session.start(); failed.tick(999999); assert.equal(failed.session.isActive, false); assert.equal(failed.errors.length, 1);
});

test('an asynchronous action failure after stop cannot interrupt a later opt-in session', async () => {
  let reject;
  const f = fixture({ onTranscript: () => new Promise((_, fail) => { reject = fail; }) });
  f.session.start(); f.final('Old action'); f.session.stop(); f.session.start(); reject(new Error('late'));
  await Promise.resolve(); assert.equal(f.session.isActive, true); assert.equal(f.states.at(-1), 'listening'); assert.equal(f.errors.length, 0);
  f.session.dispose();
});

test('permission-pending recognition is not reported as listening and has a bounded start wait', () => {
  let rec;
  const f = fixture({ recognitionFactory: () => (rec = { start() {}, abort() {} }) });
  f.session.start(); assert.equal(f.states.includes('listening'), false);
  const lateStart = rec.onstart; f.tick(30000); lateStart();
  assert.equal(f.session.isActive, false); assert.equal(f.states.at(-1), 'error');
  assert.match(f.errors[0], /did not start/); assert.equal(f.timers.size, 0);
});


test('voice input works without synthesis and never speaks a greeting or a reply', () => {
  const f = fixture({ synthesis: null, createUtterance: null });
  f.session.start();
  assert.equal(f.session.supported, true);
  assert.equal(f.session.speak, undefined);
  f.final('Pause');
  f.session.setThinking(false);
  f.tick(700);
  assert.deepEqual(f.transcripts, ['Pause']);
  assert.deepEqual(f.states, ['listening', 'thinking', 'listening']);
  f.session.dispose();
});
