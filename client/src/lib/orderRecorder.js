const FORMATS = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export function soundLevel(samples) {
  let squares = 0, peak = 0;
  for (const value of samples) { squares += value * value; peak = Math.max(peak, Math.abs(value)); }
  return { rms: Math.sqrt(squares / (samples.length || 1)), peak };
}

export function recordingProblem({ duration, size, peak }) {
  if (!size || duration < 600) return 'Recording was too short. Speak for at least one second, then stop.';
  if (peak !== null && peak < 0.0001) return 'No microphone sound was captured. Select another microphone, check its mute switch, and record again.';
  return '';
}

// Wait for the recorder's final data before releasing its microphone. The meter reads the
// very same stream that is recorded; it never plays the microphone through the speakers.
export function createOrderRecorder({ deviceId = '', onLevel = () => {}, onDevices = () => {}, onWarning = () => {}, onStopped = () => {} } = {}, deps = {}) {
  const mediaDevices = deps.mediaDevices || globalThis.navigator?.mediaDevices;
  const Recorder = deps.Recorder || globalThis.MediaRecorder;
  const Context = deps.Context || globalThis.AudioContext || globalThis.webkitAudioContext;
  const now = deps.now || Date.now;
  let stream, recorder, context, source, analyser, gain, timer, cancelled = false, started = 0, peak = null;
  let resolveDone, rejectDone, done;
  const release = () => {
    clearInterval(timer);
    stream?.getTracks().forEach(track => track.stop());
    source?.disconnect(); analyser?.disconnect(); gain?.disconnect();
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  };
  const cancel = () => {
    cancelled = true;
    if (recorder?.state === 'recording') recorder.stop();
    release();
  };
  return {
    async start() {
      if (!mediaDevices?.getUserMedia || !Recorder) throw new Error('Recording needs HTTPS and a supported browser. You can upload an audio file instead.');
      try {
        // Create/resume during the button gesture, before the microphone permission promise.
        if (Context) {
          try { context = new Context(); await context.resume().catch(() => {}); }
          catch { onWarning('Live sound meter is unavailable. Listen to the preview before attaching the recording.'); }
        }
        if (cancelled) { release(); return false; }
        stream = await mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), channelCount: { ideal: 1 }, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (cancelled) { release(); return false; }
        const track = stream.getAudioTracks()[0];
        if (!track || track.readyState === 'ended') throw new Error('No working microphone was found. Connect a microphone or upload audio.');
        track.enabled = true;
        track.onmute = () => onWarning('The microphone is muted or interrupted. Check your microphone and record again if the meter stays empty.');
        track.onunmute = () => onWarning('');
        if (mediaDevices.enumerateDevices) void mediaDevices.enumerateDevices().then(devices => { if (!cancelled) onDevices(devices.filter(device => device.kind === 'audioinput')); }).catch(() => {});
        if (context?.state === 'running') {
          source = context.createMediaStreamSource(stream); analyser = context.createAnalyser(); analyser.fftSize = 2048;
          gain = context.createGain(); gain.gain.value = 0;
          source.connect(analyser); analyser.connect(gain); gain.connect(context.destination);
          const samples = new Float32Array(analyser.fftSize); peak = 0;
          timer = setInterval(() => {
            analyser.getFloatTimeDomainData(samples);
            const level = soundLevel(samples); peak = Math.max(peak, level.peak);
            onLevel({ level: Math.min(100, Math.round(Math.sqrt(level.rms) * 240)), detected: peak >= 0.0001, muted: track.muted, elapsed: Math.floor((now() - started) / 1000), label: track.label || 'Selected microphone' });
          }, 100);
        } else onWarning('Live sound meter is unavailable. Listen to the preview before attaching the recording.');
        const mimeType = FORMATS.find(type => typeof Recorder.isTypeSupported !== 'function' || Recorder.isTypeSupported(type));
        recorder = new Recorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64000 });
        const chunks = [];
        done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject; });
        // A device can interrupt without a click; always handle that rejection.
        void done.catch(() => {});
        let failure;
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onerror = () => { failure = new Error('Recording was interrupted. Check your microphone and try again.'); if (recorder.state === 'recording') recorder.stop(); };
        recorder.onstop = async () => {
          clearInterval(timer);
          if (!cancelled) onStopped();
          const duration = now() - started;
          const type = recorder.mimeType || chunks.find(chunk => chunk.type)?.type || mimeType || '';
          const extension = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
          const file = new File(chunks, `voice-remark-${now()}.${extension}`, { type });
          try {
            if (cancelled) { resolveDone(null); return; }
            if (failure) throw failure;
            // Check the encoded output too: an apparently live stream can still produce silence.
            if (context?.state !== 'closed') {
              try {
                const decoded = await context.decodeAudioData(await file.arrayBuffer());
                peak = 0;
                for (let channel = 0; channel < decoded.numberOfChannels; channel++) peak = Math.max(peak, soundLevel(decoded.getChannelData(channel)).peak);
              } catch { /* Some browsers cannot decode their own container; the input meter remains. */ }
            }
            const problem = recordingProblem({ duration, size: file.size, peak });
            if (problem) throw new Error(problem);
            resolveDone(file);
          } catch (error) { rejectDone(error); }
          finally { release(); }
        };
        started = now(); recorder.start(250);
        return true;
      } catch (error) { release(); throw error; }
    },
    stop() {
      if (recorder?.state === 'recording') recorder.stop();
      return done || Promise.resolve(null);
    },
    cancel,
  };
}
