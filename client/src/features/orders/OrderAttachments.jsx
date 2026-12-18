import { useEffect, useRef, useState } from 'react';
import { uploadFile } from '../leads/LeadWork.jsx';
import './orderAttachments.css';

const LIMIT = 3 * 1024 * 1024;
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
export function attachmentError(file, kind, count) {
  if (count >= (kind === 'image' ? 5 : 3)) return `You can add up to ${kind === 'image' ? '5 photos' : '3 recordings'}.`;
  if (!file.size || file.size > LIMIT) return 'Choose a non-empty file under 3 MB.';
  if (!(kind === 'image' ? /^image\/(jpeg|png)$/ : /^audio\/(mp4|mpeg|aac|amr|ogg|webm|wav|x-m4a|m4a)(;.*)?$/).test(file.type)) return kind === 'image' ? 'Choose a JPG or PNG photo.' : 'Choose an MP3, M4A, WAV, OGG or WebM recording.';
  return '';
}
const Mic = () => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0014 0v-2M12 19v3M8 22h8" /></svg>;

export function CustomerAttachments({ attachments = [], remarks = '' }) {
  if (!attachments.length && !remarks) return null;
  return <section className="order-customer-files"><h4>Customer remarks & references</h4>
    {remarks && <p className="order-remark-text">{remarks}</p>}
    <div className="order-media-grid">{attachments.map((file, index) => <div className="order-media-card" key={file.file}>
      {file.kind === 'image' ? <a href={`/api/media/${file.file}`} target="_blank" rel="noreferrer"><img src={`/api/media/${file.file}`} alt={`Customer reference ${index + 1}`} loading="lazy" /></a> : <audio controls preload="metadata" src={`/api/media/${file.file}`} aria-label={`Customer recording ${index + 1}`} />}
      <small>{file.fileName || (file.kind === 'image' ? 'Reference photo' : 'Voice remark')}</small>
    </div>)}</div>
  </section>;
}

export default function OrderAttachments({ remarks, onRemarks, attachments, onChange, onBusy, disabled }) {
  const [draft, setDraft] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [asking, setAsking] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [listening, setListening] = useState(false);
  const [language, setLanguage] = useState('en-IN');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const recorder = useRef(null), stream = useRef(null), timer = useRef(null), recognition = useRef(null), alive = useRef(true), working = useRef(false);
  const current = useRef({ attachments, remarks, onChange, onRemarks });
  current.current = { attachments, remarks, onChange, onRemarks };
  const Speech = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const locked = disabled || uploading || asking || recording || listening;
  useEffect(() => { onBusy(Boolean(uploading || asking || recording || listening || draft)); }, [uploading, asking, recording, listening, draft, onBusy]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearInterval(timer.current);
      recognition.current?.abort();
      if (recorder.current?.state === 'recording') recorder.current.stop();
      stream.current?.getTracks().forEach(track => track.stop());
    };
  }, []);
  useEffect(() => () => { if (draft?.url) URL.revokeObjectURL(draft.url); }, [draft]);

  async function upload(next) {
    if (working.current) return;
    working.current = true;
    setUploading(true); setError('');
    try {
      const id = await uploadFile(next.blob);
      if (!alive.current) return;
      current.current.onChange([...current.current.attachments, { file: id, kind: next.kind, fileName: next.blob.name }]);
      setDraft(null);
    } catch (err) { if (alive.current) setError(`${err.message} Your preview is kept. Retry or remove it before placing the order.`); }
    finally { working.current = false; if (alive.current) setUploading(false); }
  }
  function accept(blob, kind) {
    if (working.current) return;
    const issue = attachmentError(blob, kind, current.current.attachments.filter(f => f.kind === kind).length);
    if (issue) { setError(issue); return; }
    setError('');
    const next = { blob, kind, url: URL.createObjectURL(blob) };
    setDraft(next);
    void upload(next);
  }
  function pick(e, kind) {
    const file = e.target.files?.[0]; e.target.value = '';
    if (file) accept(file, kind);
  }
  function stopRecording() {
    clearInterval(timer.current);
    if (recorder.current?.state === 'recording') recorder.current.stop();
    stream.current?.getTracks().forEach(track => track.stop());
  }
  async function record() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setError('Recording needs HTTPS and a supported browser. You can upload an audio file instead.'); return; }
    setAsking(true);
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { input.getTracks().forEach(track => track.stop()); return; }
      stream.current = input;
      const mimeType = AUDIO_TYPES.find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('This browser cannot record a supported audio format. Upload a recording instead.');
      const rec = new MediaRecorder(input, { mimeType, audioBitsPerSecond: 64000 });
      recorder.current = rec;
      const chunks = [];
      let failed = false;
      rec.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      rec.onerror = () => { failed = true; stopRecording(); if (alive.current) { setRecording(false); setError('Recording interrupted. Please try again or upload audio.'); } };
      rec.onstop = () => {
        clearInterval(timer.current);
        input.getTracks().forEach(track => track.stop());
        if (!alive.current) return;
        setRecording(false);
        if (failed) return;
        const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm';
        accept(new File(chunks, `voice-remark-${Date.now()}.${ext}`, { type: mimeType }), 'audio');
      };
      rec.start(1000); setRecording(true); setSeconds(0);
      const started = Date.now();
      timer.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        setSeconds(elapsed);
        if (elapsed >= 120) stopRecording();
      }, 250);
    } catch (err) {
      stream.current?.getTracks().forEach(track => track.stop());
      if (alive.current) setError(err.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow microphone access in the browser, or upload audio.' : err.name === 'NotFoundError' ? 'No microphone found. Connect one or upload audio.' : err.message);
    } finally { if (alive.current) setAsking(false); }
  }
  function dictate() {
    setError(''); setInterim('');
    const rec = new Speech(); recognition.current = rec;
    rec.lang = language; rec.continuous = true; rec.interimResults = true;
    rec.onresult = event => {
      if (!alive.current) return;
      let final = '', pending = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) final += `${event.results[i][0].transcript} `;
        else pending += event.results[i][0].transcript;
      }
      if (final) {
        const next = `${current.current.remarks}${current.current.remarks ? ' ' : ''}${final.trim()}`;
        current.current.remarks = next.slice(0, 2000);
        current.current.onRemarks(current.current.remarks);
        if (next.length >= 2000) { rec.stop(); setError('Remark limit reached (2,000 characters). Please review the text.'); }
      }
      setInterim(pending);
    };
    rec.onerror = event => {
      if (!alive.current) return;
      setListening(false); setInterim('');
      if (event.error !== 'aborted') setError('Dictation unavailable. Check microphone permission/internet, or type the remark.');
    };
    rec.onend = () => { if (alive.current) { setListening(false); setInterim(''); } };
    try { rec.start(); setListening(true); } catch { setError('Could not start dictation. Type the remark or record audio instead.'); }
  }

  return <div className="order-attachments">
    <div className="order-attachment-heading"><div><h5>Customer remark</h5><p>Type it, speak it, or keep the customer's voice.</p></div><span className="order-shared-badge">Shared with customer</span></div>
    <label className="order-remark-label" htmlFor="customer-order-remark">Remark</label>
    <textarea id="customer-order-remark" rows={3} maxLength={2000} value={remarks} onChange={e => onRemarks(e.target.value)} disabled={disabled || listening} placeholder="e.g. Light pink cream, no nuts, and write Happy Birthday Riya…" />
    <div className="order-voice-tools">
      <select aria-label="Dictation language" value={language} onChange={e => setLanguage(e.target.value)} disabled={locked}><option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option><option value="te-IN">Telugu</option></select>
      {listening ? <button type="button" onClick={() => recognition.current?.stop()}>Stop dictation</button> : <button type="button" disabled={locked || !Speech || !!draft} onClick={dictate}><Mic /> Speak to text</button>}
      <small>{remarks.length}/2000</small>
    </div>
    <p className="order-media-hint">{Speech ? 'Dictation uses your browser’s speech service. Review the text before saving; it does not attach audio.' : 'Speech-to-text is not supported in this browser. Type here or record audio below.'}</p>
    {listening && <p role="status" className="order-recording">Listening… {interim}</p>}
    <div className="order-upload-columns">
      <div className="order-upload-box"><h5><Mic /> Voice recording</h5><p>Record up to 2 minutes, or upload audio.</p>
        <div className="order-upload-actions">{recording ? <button className="order-record-stop" type="button" onClick={stopRecording}>■ Stop & attach · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</button> : <button type="button" disabled={locked || !!draft || attachments.filter(f => f.kind === 'audio').length >= 3} onClick={record}><Mic /> {asking ? 'Allow microphone…' : 'Record audio'}</button>}
        <label className={`order-file-button ${locked || draft ? 'is-disabled' : ''}`}>Upload audio<input type="file" accept="audio/*" onChange={e => pick(e, 'audio')} disabled={locked || !!draft} /></label></div><small>Up to 3 recordings · 3 MB each</small>
      </div>
      <div className="order-upload-box"><h5>Reference photos</h5><p>Attach the design the customer wants.</p><label className={`order-file-button ${locked || draft ? 'is-disabled' : ''}`}>＋ Upload photo<input type="file" accept="image/jpeg,image/png" onChange={e => pick(e, 'image')} disabled={locked || !!draft} /></label><small>Up to 5 photos · JPG / PNG · 3 MB each</small></div>
    </div>
    <div className="order-media-grid">{attachments.map((file, index) => <div className="order-media-card" key={file.file}>
      {file.kind === 'image' ? <a href={`/api/media/${file.file}`} target="_blank" rel="noreferrer"><img src={`/api/media/${file.file}`} alt={`Reference ${index + 1}`} /></a> : <audio controls preload="metadata" src={`/api/media/${file.file}`} aria-label={`Voice remark ${index + 1}`} />}
      <small>{file.fileName || 'Customer attachment'}</small><button type="button" disabled={locked} onClick={() => onChange(attachments.filter(f => f.file !== file.file))} aria-label={`Remove ${file.fileName || 'attachment'}`}>Remove</button>
    </div>)}</div>
    {draft && <div className="order-media-draft">{draft.kind === 'image' ? <img src={draft.url} alt="Photo awaiting upload" /> : <audio controls src={draft.url} aria-label="Recording awaiting upload" />}<span role="status">{uploading ? 'Uploading… Please wait before placing the order.' : 'Not uploaded yet'}</span>{!uploading && <><button type="button" onClick={() => upload(draft)}>Retry upload</button><button type="button" onClick={() => { setDraft(null); setError(''); }}>Remove</button></>}</div>}
    {error && <p role="alert" className="order-media-error">{error}</p>}
    <p className="order-media-hint">Ask permission before recording. These remarks and uploads are shared after placing the order. WhatsApp sends media in an active chat; otherwise the customer can open them from the order link.</p>
  </div>;
}
