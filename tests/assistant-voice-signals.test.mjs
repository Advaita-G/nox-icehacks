import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceSession } from '../src/assistant/voice.ts';

function fixture(overrides = {}) {
  const recognizers = [], heard = [], timers = new Map();
  let timerId = 0;
  const session = new VoiceSession({
    recognitionFactory: () => { const rec = { aborts: 0, start() { this.onstart?.(); }, stop() {}, abort() { this.aborts++; } }; recognizers.push(rec); return rec; },
    visibility: { hidden: false, addEventListener() {}, removeEventListener() {} },
    setTimer: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; }, clearTimer: id => timers.delete(id),
    onState() {}, onError() {}, onTranscript() {},
    onHearing: active => heard.push(active),
    ...overrides,
  });
  return { session, recognizers, heard };
}

test('speech start/end on the recognizer report hearing; stopping ends it', () => {
  const f = fixture(); f.session.start();
  f.recognizers[0].onspeechstart(); f.recognizers[0].onspeechend();
  f.recognizers[0].onspeechstart(); f.session.stop();
  assert.deepEqual(f.heard, [true, false, true, false]);
});

test('a superseded recognizer cannot report hearing', () => {
  const f = fixture(); f.session.start();
  const old = f.recognizers[0]; f.session.stop(); f.session.start();
  old.onspeechstart?.();
  assert.deepEqual(f.heard.filter(Boolean), []);
});

test('a recognizer that ends naturally stops hearing', () => {
  const f = fixture(); f.session.start();
  f.recognizers[0].onspeechstart(); f.recognizers[0].onend();
  assert.deepEqual(f.heard, [true, false]);
});

test('interim speech is only a preview and cannot submit a command twice', () => {
  const previews = [], commands = [];
  const f = fixture({onInterim: text => previews.push(text), onTranscript: text => commands.push(text)});
  f.session.start();
  const rec = f.recognizers[0], deliver = rec.onresult;
  const event = (transcript, isFinal) => ({results:[Object.assign([{transcript}], {isFinal})]});
  assert.equal(rec.interimResults,true);
  deliver(event('set the ball',false));
  assert.deepEqual(previews,['set the ball']);
  assert.deepEqual(commands,[]);
  deliver(event('set the ball to two kilograms',true));
  deliver(event('late result',false));
  assert.deepEqual(commands,['set the ball to two kilograms']);
  assert.equal(previews.at(-1),'');
  f.session.dispose();
});
