import { useCallback, useEffect, useRef, useState } from 'react';
import { Globe, Mic, Play, Sparkles, Square, Trash2, Upload, Volume2, X } from 'lucide-react';
import { authHeaders } from '../lib/api';
import { hub } from '../lib/phone';
import type { ClonedVoiceMeta, InternetVoiceItem, VoiceProfileId } from '../lib/opsApi';

interface Props {
  open: boolean;
  activeVoiceProfile: string;
  customVoiceLabel?: string;
  onClose: () => void;
  onActivated: (nextProfile: VoiceProfileId, nextCustomLabel?: string, updatedClones?: ClonedVoiceMeta[]) => void;
}

export function VoiceStudioModal({ open, activeVoiceProfile, customVoiceLabel, onClose, onActivated }: Props) {
  const [tab, setTab] = useState<'internet' | 'clone'>('internet');
  const [query, setQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState<string>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [voices, setVoices] = useState<InternetVoiceItem[]>([]);
  const [clones, setClones] = useState<ClonedVoiceMeta[]>([]);
  const [keysConfigured, setKeysConfigured] = useState<{ elevenlabs?: boolean; cartesia?: boolean; openai?: boolean; edge?: boolean }>({});
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  // Direct Voice ID entry
  const [voiceIdInput, setVoiceIdInput] = useState('');
  const [providerInput, setProviderInput] = useState<'auto' | 'edge' | 'elevenlabs' | 'cartesia' | 'openai'>('auto');
  const [labelInput, setLabelInput] = useState('');
  const [elevenKey, setElevenKey] = useState('');
  const [cartesiaKey, setCartesiaKey] = useState('');
  const [openaiKey, setOpenaiKey] = useState('');

  // Voice cloning state
  const [cloneName, setCloneName] = useState('My Voice');
  const [cloneGender, setCloneGender] = useState<'auto' | 'female' | 'male'>('auto');
  const [cloneAccent, setCloneAccent] = useState<'us' | 'in' | 'uk'>('us');
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [demoBlob, setDemoBlob] = useState<Blob | null>(null);
  const [demoFilename, setDemoFilename] = useState('demo.webm');
  const [demoPreviewUrl, setDemoPreviewUrl] = useState('');
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const fetchCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const qs = new URLSearchParams({
        q: query.trim(),
        gender: genderFilter,
        provider: providerFilter,
      });
      const r = await fetch(`${hub()}/v1/dhiyami/voices/catalog?${qs.toString()}`, { headers: authHeaders() });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      setVoices(Array.isArray(d.voices) ? d.voices : []);
      setClones(Array.isArray(d.clones) ? d.clones : []);
      if (d.keysConfigured) setKeysConfigured(d.keysConfigured);
    } catch (e) {
      setErrorMsg(`Could not load voice catalog: ${(e as Error).message}`);
    } finally {
      setLoadingCatalog(false);
    }
  }, [genderFilter, providerFilter, query]);

  useEffect(() => {
    if (open) void fetchCatalog();
  }, [open, fetchCatalog]);

  useEffect(() => {
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      if (demoPreviewUrl) URL.revokeObjectURL(demoPreviewUrl);
    };
  }, [demoPreviewUrl]);

  const playSample = async (profileOrId: string, sampleText?: string) => {
    setErrorMsg('');
    setStatusMsg(`Playing sample for ${profileOrId}…`);
    try {
      const r = await fetch(`${hub()}/v1/dhiyami/speak`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          text: sampleText || 'Hi there! This is how my human voice sounds when speaking to you naturally.',
          profile: profileOrId,
        }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${r.status}`);
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      audioRef.current?.pause();
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
      setStatusMsg('');
    } catch (e) {
      setErrorMsg((e as Error).message);
      setStatusMsg('');
    }
  };

  const applyInternetVoiceId = async (vid = voiceIdInput, prov = providerInput, lbl = labelInput) => {
    const cleanId = vid.trim();
    if (!cleanId) {
      setErrorMsg('Please enter or select a Voice ID.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg(`Activating internet voice ${cleanId}…`);
    try {
      const r = await fetch(`${hub()}/v1/dhiyami/voices/use-id`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          voiceId: cleanId,
          provider: prov,
          label: lbl.trim(),
          elevenlabsApiKey: elevenKey.trim(),
          cartesiaApiKey: cartesiaKey.trim(),
          openaiApiKey: openaiKey.trim(),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
      setStatusMsg(`Activated: ${d.prefs?.custom_voice_label || cleanId}`);
      onActivated('custom', d.prefs?.custom_voice_label || cleanId, clones);
      void playSample('custom');
    } catch (e) {
      setErrorMsg((e as Error).message);
      setStatusMsg('');
    } finally {
      setBusy(false);
    }
  };

  const startRecordingDemo = async () => {
    setErrorMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        if (demoPreviewUrl) URL.revokeObjectURL(demoPreviewUrl);
        setDemoBlob(blob);
        setDemoFilename('mic-demo.webm');
        setDemoPreviewUrl(URL.createObjectURL(blob));
      };
      mediaRecRef.current = mr;
      mr.start(250);
      setRecording(true);
      setRecSeconds(0);
      recTimerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch (e) {
      setErrorMsg(`Mic error: ${(e as Error).message}`);
    }
  };

  const stopRecordingDemo = () => {
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    mediaRecRef.current?.stop();
    setRecording(false);
  };

  const submitClone = async () => {
    if (!demoBlob) {
      setErrorMsg('Record a voice sample (5–15s) or upload an audio demo file first.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Analyzing vocal pitch & copying voice profile…');
    try {
      const fd = new FormData();
      fd.append('audio', demoBlob, demoFilename);
      fd.append('name', cloneName.trim() || 'My Voice');
      fd.append('gender', cloneGender);
      fd.append('accent', cloneAccent);
      if (elevenKey.trim()) fd.append('elevenlabsApiKey', elevenKey.trim());
      if (cartesiaKey.trim()) fd.append('cartesiaApiKey', cartesiaKey.trim());

      const r = await fetch(`${hub()}/v1/dhiyami/voices/clone`, {
        method: 'POST',
        headers: authHeaders(),
        body: fd,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
      const created: ClonedVoiceMeta = d.clone;
      const nextClones = [created, ...clones.filter((c) => c.id !== created.id)];
      setClones(nextClones);
      const nextProf = `clone:${created.id}` as VoiceProfileId;
      setStatusMsg(`Cloned "${created.name}" (${created.gender}, ${created.f0Hz} Hz · ${created.backend})!`);
      onActivated(nextProf, created.name, nextClones);
      void playSample(nextProf, `Hi! This is ${created.name} speaking now after copying your voice demo.`);
    } catch (e) {
      setErrorMsg((e as Error).message);
      setStatusMsg('');
    } finally {
      setBusy(false);
    }
  };

  const activateClone = async (c: ClonedVoiceMeta) => {
    setBusy(true);
    setErrorMsg('');
    try {
      const profId = `clone:${c.id}` as VoiceProfileId;
      const r = await fetch(`${hub()}/v1/dhiyami/voices/use-id`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ voiceId: profId }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      onActivated(profId, c.name, clones);
      void playSample(profId, `Hello! ${c.name} is active now.`);
    } catch (e) {
      setErrorMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const removeClone = async (cid: string) => {
    try {
      await fetch(`${hub()}/v1/dhiyami/voices/clones/${encodeURIComponent(cid)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const remaining = clones.filter((c) => c.id !== cid);
      setClones(remaining);
      if (activeVoiceProfile === `clone:${cid}`) {
        onActivated('aria', undefined, remaining);
      }
    } catch {
      /* ignore */
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-white/15 bg-[#090e18] text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Sparkles size={18} className="text-cyan-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">Voice Studio · Internet Voice IDs &amp; Voice Cloning</h2>
              <p className="text-[11px] text-slate-400">
                Active: <span className="text-cyan-300 font-medium">{customVoiceLabel || activeVoiceProfile}</span>
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="flex gap-2 px-5 pt-3 border-b border-white/10">
          <button
            onClick={() => setTab('internet')}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              tab === 'internet' ? 'border-cyan-400 text-cyan-300' : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Globe size={14} /> Use Internet Voice ID
          </button>
          <button
            onClick={() => setTab('clone')}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              tab === 'clone' ? 'border-rose-400 text-rose-300' : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Mic size={14} /> Copy / Clone Your Voice Demo
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3.5 py-2 text-xs text-cyan-200">
              {statusMsg}
            </div>
          )}

          {tab === 'internet' ? (
            <>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                <div className="text-xs font-medium text-white">Paste Any Voice ID From Internet</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    value={voiceIdInput}
                    onChange={(e) => setVoiceIdInput(e.target.value)}
                    placeholder="e.g. en-US-EmmaMultilingualNeural or 21m00Tcm4TlvDq8ikWAM"
                    className="sm:col-span-2 rounded-lg border border-white/15 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-cyan-400"
                  />
                  <select
                    value={providerInput}
                    onChange={(e) => setProviderInput(e.target.value as typeof providerInput)}
                    className="rounded-lg border border-white/15 bg-black/50 px-2.5 py-2 text-xs text-white outline-none"
                  >
                    <option value="auto">Auto-detect provider</option>
                    <option value="edge">Edge Neural (Free Internet)</option>
                    <option value="elevenlabs">ElevenLabs Voice ID</option>
                    <option value="cartesia">Cartesia Voice ID</option>
                    <option value="openai">OpenAI TTS HD</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={labelInput}
                    onChange={(e) => setLabelInput(e.target.value)}
                    placeholder="Display name (optional)"
                    className="rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none"
                  />
                  <input
                    type="password"
                    value={elevenKey}
                    onChange={(e) => setElevenKey(e.target.value)}
                    placeholder={keysConfigured.elevenlabs ? 'ElevenLabs API key (saved ✓ — optional override)' : 'ElevenLabs API key (needed only for ElevenLabs IDs)'}
                    className="rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    disabled={busy}
                    onClick={() => void applyInternetVoiceId()}
                    className="rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 px-3.5 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    Activate Voice ID
                  </button>
                  <button
                    disabled={busy || !voiceIdInput.trim()}
                    onClick={() => void playSample(voiceIdInput.trim())}
                    className="flex items-center gap-1 rounded-lg border border-white/15 hover:bg-white/10 disabled:opacity-40 px-3 py-1.5 text-xs text-slate-200 cursor-pointer"
                  >
                    <Play size={12} /> Test ID
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search live internet voices (Emma, Ava, Andrew, India, Hindi, Rachel…)"
                    className="flex-1 min-w-[200px] rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none"
                  />
                  <select
                    value={genderFilter}
                    onChange={(e) => setGenderFilter(e.target.value)}
                    className="rounded-lg border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="all">Lady / Girl &amp; Man</option>
                    <option value="Female">Lady &amp; Girl Only</option>
                    <option value="Male">Man Only</option>
                  </select>
                  <select
                    value={providerFilter}
                    onChange={(e) => setProviderFilter(e.target.value)}
                    className="rounded-lg border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="all">All Internet Providers</option>
                    <option value="edge">Edge Neural (Free HD)</option>
                    <option value="elevenlabs">ElevenLabs</option>
                    <option value="openai">OpenAI HD</option>
                  </select>
                </div>

                <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                  {loadingCatalog ? (
                    <div className="text-xs text-slate-400 py-4 text-center">Fetching live internet voices…</div>
                  ) : (
                    voices.map((v) => (
                      <div
                        key={`${v.provider}-${v.voiceId}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 hover:border-cyan-400/40"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">{v.label}</div>
                          <div className="text-[10px] text-slate-400 font-mono truncate">
                            ID: {v.voiceId} · {v.provider} · {v.style}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => void playSample(v.voiceId)}
                            className="p-1.5 rounded-lg border border-white/15 text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                            title="Preview voice"
                          >
                            <Volume2 size={13} />
                          </button>
                          <button
                            onClick={() => {
                              setVoiceIdInput(v.voiceId);
                              setProviderInput((v.provider as typeof providerInput) || 'auto');
                              setLabelInput(v.label);
                              void applyInternetVoiceId(v.voiceId, (v.provider as typeof providerInput) || 'auto', v.label);
                            }}
                            className="rounded-lg bg-white/10 hover:bg-cyan-500 hover:text-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-100 cursor-pointer"
                          >
                            Use
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                <div className="text-xs font-medium text-white">Provide a Voice Demo &amp; Copy / Clone It</div>
                <p className="text-[11px] text-slate-400">
                  Record 5–20 seconds from your microphone or upload a clean voice recording (.wav, .mp3, .webm, .ogg, .m4a).
                  With an ElevenLabs/Cartesia key it creates an exact cloud clone; without a key it analyzes vocal pitch (F0),
                  register, and timbre locally using formant-preserved neural matching.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    value={cloneName}
                    onChange={(e) => setCloneName(e.target.value)}
                    placeholder="Voice name (e.g. My Voice)"
                    className="rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white outline-none"
                  />
                  <select
                    value={cloneGender}
                    onChange={(e) => setCloneGender(e.target.value as typeof cloneGender)}
                    className="rounded-lg border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="auto">Auto-detect Lady / Man pitch</option>
                    <option value="female">Lady / Girl Voice</option>
                    <option value="male">Man Voice</option>
                  </select>
                  <select
                    value={cloneAccent}
                    onChange={(e) => setCloneAccent(e.target.value as typeof cloneAccent)}
                    className="rounded-lg border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="us">Global / US Conversational</option>
                    <option value="in">Indian English / Hindi</option>
                    <option value="uk">British Conversational</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!recording ? (
                    <button
                      onClick={() => void startRecordingDemo()}
                      className="flex items-center gap-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Mic size={13} /> Record Voice Demo
                    </button>
                  ) : (
                    <button
                      onClick={stopRecordingDemo}
                      className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 animate-pulse cursor-pointer"
                    >
                      <Square size={12} /> Stop Recording ({recSeconds}s)
                    </button>
                  )}

                  <label className="flex items-center gap-1.5 rounded-lg border border-white/15 hover:bg-white/10 px-3.5 py-1.5 text-xs text-slate-200 cursor-pointer">
                    <Upload size={13} /> Upload Audio File
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        if (demoPreviewUrl) URL.revokeObjectURL(demoPreviewUrl);
                        setDemoBlob(f);
                        setDemoFilename(f.name);
                        setDemoPreviewUrl(URL.createObjectURL(f));
                        setStatusMsg(`Loaded demo file: ${f.name} (${Math.round(f.size / 1024)} KB)`);
                      }}
                    />
                  </label>

                  <button
                    disabled={busy || !demoBlob}
                    onClick={() => void submitClone()}
                    className="ml-auto rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 px-4 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    {busy ? 'Cloning…' : 'Clone & Activate Voice'}
                  </button>
                </div>

                {demoPreviewUrl && (
                  <div className="flex items-center gap-3 pt-1">
                    <span className="text-[11px] text-slate-400 truncate max-w-[160px]">{demoFilename}</span>
                    <audio controls src={demoPreviewUrl} className="h-8 flex-1" />
                  </div>
                )}

                <input
                  type="password"
                  value={cartesiaKey}
                  onChange={(e) => setCartesiaKey(e.target.value)}
                  placeholder="Optional: Cartesia API Key (or paste ElevenLabs key in tab 1 for instant cloud cloning)"
                  className="w-full rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none"
                />
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-300">Your Cloned Voices ({clones.length})</div>
                {clones.length === 0 ? (
                  <div className="text-xs text-slate-500 py-3">No cloned voices yet. Record or upload a demo above.</div>
                ) : (
                  clones.map((c) => {
                    const profId = `clone:${c.id}`;
                    const active = activeVoiceProfile === profId;
                    return (
                      <div
                        key={c.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
                          active ? 'border-cyan-400/60 bg-cyan-500/10' : 'border-white/10 bg-white/[0.02]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{c.name}</div>
                          <div className="text-[10px] text-slate-400">
                            {c.gender} · F0 {c.f0Hz} Hz · {c.durationSec}s · {c.backend}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => void playSample(profId, `Hey, I'm ${c.name}. Listening and ready.`)}
                            className="p-1.5 rounded-lg border border-white/15 text-slate-200 hover:bg-white/10 cursor-pointer"
                            title="Play cloned voice"
                          >
                            <Volume2 size={13} />
                          </button>
                          <button
                            onClick={() => void activateClone(c)}
                            className="rounded-lg bg-white/10 hover:bg-cyan-500 hover:text-slate-950 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                          >
                            {active ? 'Active' : 'Use'}
                          </button>
                          <button
                            onClick={() => void removeClone(c.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-white/10 cursor-pointer"
                            title="Delete clone"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
