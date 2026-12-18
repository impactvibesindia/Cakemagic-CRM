import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOrderRecorder, recordingProblem, soundLevel } from '../src/lib/orderRecorder.js';

function setup({ decodedPeak = 0.2, blocked = false } = {}) {
  let clock = 1000, ended = 0, constraints;
  const track = { enabled: false, readyState: 'live', label: 'USB microphone', stop() { ended++; this.readyState = 'ended'; } };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  class Recorder {
    static isTypeSupported() { return true; }
    constructor() { this.state = 'inactive'; this.mimeType = 'audio/mp4'; Recorder.instance = this; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        this.ondataavailable({ data: new Blob(['final-audio-data'], { type: this.mimeType }) });
        void this.onstop();
      });
    }
  }
  const node = { connect() {}, disconnect() {}, gain: {} };
  class Context {
    constructor() { this.state = 'running'; }
    async resume() {}
    async close() { this.state = 'closed'; }
    createMediaStreamSource() { return node; }
    createGain() { return node; }
    createAnalyser() { return { ...node, fftSize: 2048, getFloatTimeDomainData(samples) { samples.fill(0.2); } }; }
    async decodeAudioData() { return { numberOfChannels: 1, getChannelData: () => new Float32Array([0, decodedPeak, -decodedPeak]) }; }
  }
  const deps = { Recorder, Context, now: () => clock, mediaDevices: {
    async getUserMedia(value) { constraints = value; if (blocked) throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); return stream; },
    async enumerateDevices() { return [{ kind: 'audioinput', deviceId: 'usb', label: 'USB microphone' }]; },
  } };
  return { deps, track, stream, Recorder, advance() { clock += 2000; }, ended: () => ended, constraints: () => constraints };
}

test('selected microphone is enabled; final recording data arrives before tracks stop; actual MIME is retained', async () => {
  const fake = setup(); let devices;
  const controller = createOrderRecorder({ deviceId: 'usb', onDevices: value => { devices = value; } }, fake.deps);
  await controller.start(); fake.advance();
  assert.equal(fake.constraints().audio.deviceId.exact, 'usb');
  assert.equal(fake.track.enabled, true);
  const result = controller.stop();
  assert.equal(fake.ended(), 0, 'microphone remains live until the final data event');
  const file = await result;
  assert.equal(await file.text(), 'final-audio-data');
  assert.equal(file.type, 'audio/mp4'); assert.match(file.name, /\.m4a$/);
  assert.equal(fake.ended(), 1);
  assert.equal(devices[0].deviceId, 'usb');
});

test('silent encoded audio is rejected even when the microphone meter appeared active', async () => {
  const fake = setup({ decodedPeak: 0 });
  const controller = createOrderRecorder({}, fake.deps);
  await controller.start(); fake.advance();
  await assert.rejects(controller.stop(), /No microphone sound/);
  assert.equal(fake.ended(), 1);
});

test('permission denial releases resources and preserves the actionable error', async () => {
  const fake = setup({ blocked: true });
  const controller = createOrderRecorder({}, fake.deps);
  await assert.rejects(controller.start(), error => error.name === 'NotAllowedError');
  controller.cancel();
});

test('closing while microphone permission is pending immediately releases a late stream', async () => {
  const fake = setup(); let allow;
  fake.deps.mediaDevices.getUserMedia = () => new Promise(resolve => { allow = resolve; });
  const controller = createOrderRecorder({}, fake.deps);
  const starting = controller.start();
  await new Promise(resolve => setImmediate(resolve));
  controller.cancel(); allow(fake.stream);
  assert.equal(await starting, false); assert.equal(fake.ended(), 1);
});

test('a disconnected device finalizes once and does not leave the form recording', async () => {
  const fake = setup(); let stopped = 0;
  const controller = createOrderRecorder({ onStopped() { stopped++; } }, fake.deps);
  await controller.start(); fake.advance(); fake.Recorder.instance.stop();
  const file = await controller.stop();
  assert.ok(file.size > 0); assert.equal(stopped, 1); assert.equal(fake.ended(), 1);
});

test('sound validation distinguishes speech, exact silence, very quiet signal and too-short clips', () => {
  assert.deepEqual(soundLevel(new Float32Array([0, 0, 0])), { rms: 0, peak: 0 });
  assert.equal(soundLevel([0.5, -0.5]).rms, 0.5);
  assert.match(recordingProblem({ size: 100, duration: 2000, peak: 0 }), /No microphone sound/);
  assert.match(recordingProblem({ size: 100, duration: 100, peak: 0.1 }), /too short/);
  assert.equal(recordingProblem({ size: 100, duration: 2000, peak: 0.0002 }), '');
  assert.equal(recordingProblem({ size: 100, duration: 2000, peak: null }), '');
});
