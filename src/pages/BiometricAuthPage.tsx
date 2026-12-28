import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Lock,
  Mic,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  Unlock,
  UserCheck,
} from 'lucide-react';
import { authHeaders } from '../lib/api';
import { hub } from '../lib/phone';
import {
  cropFacePatchDataUrl,
  createLocalFaceTracker,
  enrollFaceSamples,
  extractFaceDescriptor,
  fetchBiometricStatus,
  forgetFaceProfile,
  updateBiometricPolicy,
  verifyFaceSample,
  type BiometricAuthMode,
  type BiometricAuthStatus,
  type LocalFaceTracker,
} from '../lib/faceAuth';
import { checkOwnerPcm } from '../lib/voiceCheck';

type VoiceClip = { blob: Blob; secs: number };

const MODE_LABELS: Array<{ id: BiometricAuthMode; title: string; desc: string }> = [
  { id: 'voice_or_face', title: 'Voice OR Face (Recommended)', desc: 'Executes commands when either your live Face or Voice matches.' },
  { id: 'voice_and_face', title: 'Strict MFA: Voice + Face', desc: 'Requires BOTH verified Face and verified Voiceprint.' },
  { id: 'face_only', title: 'Face ID Only', desc: 'Requires your enrolled 3D Face on camera.' },
  { id: 'voice_only', title: 'Voiceprint Only', desc: 'Requires spoken utterances to match your enrolled Voiceprint.' },
  { id: 'off', title: 'Disabled (Open)', desc: 'No biometric check; anyone can execute commands.' },
];

export default function BiometricAuthPage() {
  const [status, setStatus] = useState<BiometricAuthStatus | null>(null);
  const [ownerName, setOwnerName] = useState('Owner');
  const [cameraOn, setCameraOn] = useState(false);
  const [camMsg, setCamMsg] = useState('');
  const [faceLiveDetected, setFaceLiveDetected] = useState(false);
  const [faceEnrollProgress, setFaceEnrollProgress] = useState(0);
  const [faceBusy, setFaceBusy] = useState(false);

  const [clips, setClips] = useState<(VoiceClip | null)[]>([null, null, null]);
  const [recIdx, setRecIdx] = useState<number | null>(null);
  const [testRec, setTestRec] = useState(false);
  const [voiceMsg, setVoiceMsg] = useState('');
  const [voiceBusy, setVoiceBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<LocalFaceTracker | null>(null);
  const latestFaceRef = useRef<{ descriptor: number[]; imageDataUrl?: string } | null>(null);
  const recRef = useRef<{ rec: MediaRecorder; stream: MediaStream; t0: number } | null>(null);

  const refresh = useCallback(async () => {
    const st = await fetchBiometricStatus();
    if (st) {
      setStatus(st);
      setOwnerName(st.ownerName || 'Owner');
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const stopCamera = useCallback(() => {
    trackerRef.current?.close();
    trackerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOn(false);
    setFaceLiveDetected(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      recRef.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, [stopCamera]);

  const startCamera = useCallback(async () => {
    setCamMsg('Starting local MediaPipe FaceLandmarker…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      const tracker = await createLocalFaceTracker();
      trackerRef.current = tracker;
      setCameraOn(true);
      setCamMsg('Camera & 478-point 3D Face Mesh active.');
    } catch (e) {
      setCamMsg(`Camera error: ${(e as Error).message}`);
      stopCamera();
    }
  }, [stopCamera]);

  // Real-time 478-pt Face Landmark overlay loop when camera is active
  useEffect(() => {
    if (!cameraOn) return;
    let cancelled = false;
    let rafId = 0;

    const tick = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = overlayRef.current;
      const tracker = trackerRef.current;
      if (video && canvas && tracker && video.readyState >= 2 && video.videoWidth) {
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
        }
        const pts = tracker.detect(video, performance.now());
        if (pts !== null) {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            if (pts.length >= 468) {
              const desc = extractFaceDescriptor(pts);
              if (desc) {
                latestFaceRef.current = { descriptor: desc, imageDataUrl: cropFacePatchDataUrl(video, pts) };
                setFaceLiveDetected(true);
              }
              ctx.fillStyle = status?.authorized ? '#34d399' : '#38bdf8';
              for (let i = 0; i < 468; i += 3) {
                const p = pts[i];
                ctx.beginPath();
                ctx.arc((1 - p.x) * canvas.width, p.y * canvas.height, 1.4, 0, Math.PI * 2);
                ctx.fill();
              }
            } else {
              latestFaceRef.current = null;
              setFaceLiveDetected(false);
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [cameraOn, status?.authorized]);

  const handleEnrollFace = async () => {
    if (!cameraOn) {
      await startCamera();
    }
    setFaceBusy(true);
    setFaceEnrollProgress(0);
    setCamMsg('Hold steady looking at the camera — capturing 3 biometric samples…');
    try {
      const collected: Array<{ descriptor: number[]; imageDataUrl?: string }> = [];
      for (let i = 0; i < 3; i += 1) {
        await new Promise((r) => setTimeout(r, 550));
        if (latestFaceRef.current) {
          collected.push(latestFaceRef.current);
          setFaceEnrollProgress(i + 1);
        }
      }
      if (collected.length === 0) {
        throw new Error('No clear face detected in camera frame.');
      }
      const next = await enrollFaceSamples(collected, ownerName);
      setStatus(next);
      setCamMsg(`Face ID enrolled (${collected.length} 3D samples). Authorized: ${next.ownerName}.`);
    } catch (e) {
      setCamMsg(`Enroll failed: ${(e as Error).message}`);
    } finally {
      setFaceBusy(false);
    }
  };

  const handleVerifyFaceNow = async () => {
    if (!latestFaceRef.current) {
      setCamMsg('No face detected right now. Start camera and look straight ahead.');
      return;
    }
    setFaceBusy(true);
    try {
      const res = await verifyFaceSample(latestFaceRef.current.descriptor, latestFaceRef.current.imageDataUrl, true);
      const pct = res.score != null ? `${Math.round(res.score * 100)}%` : '-';
      setCamMsg(res.owner ? `Verified as Owner (${pct})` : `Rejected: Unrecognized face (${pct})`);
      await refresh();
    } finally {
      setFaceBusy(false);
    }
  };

  const recordPhrase = async (idx: number) => {
    if (recIdx !== null) {
      if (recRef.current?.rec.state === 'recording') recRef.current.rec.stop();
      return;
    }
    setVoiceMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const t0 = performance.now();
      rec.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const secs = (performance.now() - t0) / 1000;
        recRef.current = null;
        setRecIdx(null);
        if (secs < 1.5) {
          setVoiceMsg('Recording too short — speak the full phrase (at least 1.5s).');
          return;
        }
        setClips((prev) => prev.map((c, j) => (j === idx ? { blob: new Blob(chunks, { type: rec.mimeType }), secs } : c)));
      };
      rec.start();
      recRef.current = { rec, stream, t0 };
      setRecIdx(idx);
    } catch (e) {
      setVoiceMsg(`Mic unavailable: ${(e as Error).message}`);
    }
  };

  const submitVoiceEnrollment = async () => {
    if (clips.some((c) => !c)) return;
    setVoiceBusy(true);
    setVoiceMsg('Computing 34-D speaker voiceprint via ffmpeg + spectral F0 analysis…');
    try {
      const form = new FormData();
      clips.forEach((c, idx) => c && form.append(`clip${idx}`, c.blob, `clip${idx}.webm`));
      const r = await fetch(`${hub()}/v1/dhiyami/voice`, {
        method: 'POST',
        headers: authHeaders(),
        body: form,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || `Error ${r.status}`);
      setClips([null, null, null]);
      setVoiceMsg('Voiceprint enrolled! Only your voice passes speaker verification.');
      await refresh();
    } catch (e) {
      setVoiceMsg(`Voice enrollment error: ${(e as Error).message}`);
    } finally {
      setVoiceBusy(false);
    }
  };

  const testVoiceNow = async () => {
    if (testRec && recRef.current?.rec.state === 'recording') {
      recRef.current.rec.stop();
      return;
    }
    setVoiceMsg('Recording 2.5s voice check… speak clearly!');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        recRef.current = null;
        setTestRec(false);
        const blob = new Blob(chunks, { type: rec.mimeType });
        try {
          const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer());
          const ch = audio.getChannelData(0);
          const pcm = new Int16Array(ch.length);
          for (let i = 0; i < ch.length; i += 1) pcm[i] = Math.max(-1, Math.min(1, ch[i])) * 32767;
          const v = await checkOwnerPcm(pcm, 16000);
          await refresh();
          setVoiceMsg(
            v.short
              ? 'Clip too short to judge — speak for at least 1 second.'
              : v.owner
                ? 'Voice verified as Authorized Owner!'
                : 'Access Denied: Speaker did NOT match Owner voiceprint.',
          );
        } catch (err) {
          setVoiceMsg(`Audio check failed: ${(err as Error).message}`);
        }
      };
      rec.start();
      recRef.current = { rec, stream, t0: performance.now() };
      setTestRec(true);
      window.setTimeout(() => {
        if (rec.state === 'recording') rec.stop();
      }, 2600);
    } catch (e) {
      setVoiceMsg(`Mic unavailable: ${(e as Error).message}`);
    }
  };

  const lines = status?.lines ?? [
    'Dhiyami, verify my voice and unlock system control.',
    'Dhiyami, scan current windows and authorize my workspace.',
    'Dhiyami, remember my biometrics and protect all commands.',
  ];

  const authorized = status?.authorized ?? true;
  const authMode = status?.authMode ?? 'off';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto w-full">
      <div className="p-4 md:p-6 max-w-6xl mx-auto text-slate-100 space-y-5">
        {/* Header & Live Authorization Status Banner */}
        <div
          className={`rounded-2xl border p-4 md:p-5 flex flex-wrap items-center justify-between gap-4 backdrop-blur-xl ${authorized
              ? authMode === 'off'
                ? 'border-slate-700/70 bg-slate-900/75'
                : 'border-emerald-500/50 bg-emerald-950/30'
              : 'border-rose-500/70 bg-rose-950/35 shadow-[0_0_30px_rgba(244,63,94,0.2)]'
            }`}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`h-12 w-12 rounded-2xl flex items-center justify-center shrink-0 border ${authorized
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-rose-400/60 bg-rose-500/20 text-rose-300 animate-pulse'
                }`}
            >
              {authorized ? <ShieldCheck className="h-6 w-6" /> : <ShieldAlert className="h-6 w-6" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg md:text-xl font-bold tracking-tight text-white">
                  Voice &amp; Face Biometric Authorization
                </h1>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider border ${authorized
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                      : 'border-rose-400/60 bg-rose-500/25 text-rose-200'
                    }`}
                >
                  {authorized ? (authMode === 'off' ? 'Open (Not Gated)' : 'Verified Owner') : 'LOCKED · Unauthorized'}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1">
                {status?.reason || 'Loading biometric engine status…'} · Only authorized users can execute voice, chat, or hand-gesture OS commands.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refresh()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-slate-200 hover:bg-white/10"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
            <button
              type="button"
              onClick={async () => {
                const next = await updateBiometricPolicy({ lockNow: true });
                if (next) setStatus(next);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/20 px-3.5 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-500/35"
            >
              <Lock className="h-3.5 w-3.5" /> Lock Now
            </button>
          </div>
        </div>

        {/* Main 2-Column Enrollment Grid: Face ID + Voice ID */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* LEFT: Face Biometric Auth */}
          <section className="rounded-2xl border border-white/10 bg-slate-950/80 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-white">Face Authentication (478-pt 3D Mesh)</h2>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-mono border ${status?.faceEnrolled
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                  }`}
              >
                {status?.faceEnrolled
                  ? `Enrolled · Last ${status.lastFaceScore != null ? Math.round(status.lastFaceScore * 100) + '%' : 'Ready'}`
                  : 'Not Enrolled'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-400 shrink-0">Owner Label:</label>
              <input
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="flex-1 rounded-lg border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                placeholder="Owner Name"
              />
            </div>

            <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black flex items-center justify-center">
              <video ref={videoRef} muted playsInline className="h-full w-full object-cover -scale-x-100" />
              <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
              {!cameraOn && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 text-slate-400 text-xs">
                  <Camera className="h-7 w-7 text-slate-500" />
                  <span>Start camera to enroll or verify your face locally</span>
                </div>
              )}
              {cameraOn && (
                <div className="absolute top-2 left-2 rounded-full bg-black/75 border border-white/15 px-2.5 py-1 text-[10px] font-mono">
                  {faceLiveDetected ? (
                    <span className="text-emerald-300">● 478-pt Face Locked</span>
                  ) : (
                    <span className="text-amber-300">○ Searching for face…</span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!cameraOn ? (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  <Camera className="h-3.5 w-3.5" /> Start Face Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-slate-200 hover:bg-white/10"
                >
                  Stop Camera
                </button>
              )}

              <button
                type="button"
                disabled={faceBusy}
                onClick={() => void handleEnrollFace()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                {faceBusy ? `Scanning (${faceEnrollProgress}/3)…` : status?.faceEnrolled ? 'Re-Enroll Face (3 Angles)' : 'Enroll My Face'}
              </button>

              <button
                type="button"
                disabled={faceBusy || !status?.faceEnrolled || !cameraOn}
                onClick={() => void handleVerifyFaceNow()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/50 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
              >
                <Unlock className="h-3.5 w-3.5" /> Verify Face Now
              </button>

              {status?.faceEnrolled && (
                <button
                  type="button"
                  onClick={async () => {
                    const st = await forgetFaceProfile();
                    if (st) setStatus(st);
                    setCamMsg('Face biometric erased.');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 px-2.5 py-2 text-xs text-rose-300 hover:bg-rose-500/20 ml-auto"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Forget
                </button>
              )}
            </div>
            {camMsg && <p className="text-xs text-cyan-200">{camMsg}</p>}
          </section>

          {/* RIGHT: Voiceprint Authentication */}
          <section className="rounded-2xl border border-white/10 bg-slate-950/80 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mic className="h-4 w-4 text-violet-400" />
                <h2 className="text-sm font-semibold text-white">Voice Authentication (34-D Spectral + Pitch)</h2>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-mono border ${status?.voiceEnrolled
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                  }`}
              >
                {status?.voiceEnrolled
                  ? `Enrolled · Last ${status.lastVoiceScore != null ? Math.round(status.lastVoiceScore * 100) + '%' : 'Ready'}`
                  : 'Not Enrolled'}
              </span>
            </div>

            <p className="text-xs text-slate-400">
              Record all 3 spoken phrases in your natural voice. Dhiyami verifies every microphone utterance against this voiceprint.
            </p>

            <ol className="space-y-2">
              {lines.map((line, i) => {
                const recorded = clips[i];
                const isRec = recIdx === i;
                return (
                  <li
                    key={i}
                    className={`flex items-center justify-between gap-2.5 rounded-xl border p-2.5 text-xs ${isRec
                        ? 'border-rose-400/70 bg-rose-950/30'
                        : recorded
                          ? 'border-emerald-400/50 bg-emerald-950/20'
                          : 'border-white/10 bg-black/40'
                      }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-slate-200">“{line}”</div>
                      {recorded && <div className="text-[10px] text-emerald-300 mt-0.5">Recorded {recorded.secs.toFixed(1)}s</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void recordPhrase(i)}
                      disabled={recIdx !== null && !isRec}
                      className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold border ${isRec
                          ? 'border-rose-400 bg-rose-600 text-white'
                          : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/15'
                        }`}
                    >
                      {isRec ? <Square className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                      {isRec ? 'Stop' : recorded ? 'Redo' : 'Record'}
                    </button>
                  </li>
                );
              })}
            </ol>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={voiceBusy || clips.some((c) => !c)}
                onClick={() => void submitVoiceEnrollment()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" />
                {voiceBusy ? 'Learning Voice…' : status?.voiceEnrolled ? 'Update Voiceprint' : 'Save Owner Voiceprint'}
              </button>

              <button
                type="button"
                disabled={!status?.voiceEnrolled || voiceBusy}
                onClick={() => void testVoiceNow()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/50 bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
              >
                <Mic className="h-3.5 w-3.5" /> {testRec ? 'Listening…' : 'Test Voice Check'}
              </button>

              {status?.voiceEnrolled && (
                <button
                  type="button"
                  onClick={async () => {
                    await fetch(`${hub()}/v1/dhiyami/voice`, { method: 'DELETE', headers: authHeaders() });
                    await refresh();
                    setVoiceMsg('Voiceprint erased.');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 px-2.5 py-2 text-xs text-rose-300 hover:bg-rose-500/20 ml-auto"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Forget
                </button>
              )}
            </div>
            {voiceMsg && <p className="text-xs text-violet-200">{voiceMsg}</p>}
          </section>
        </div>

        {/* Enforcement Policy & Protected Channels */}
        <section className="rounded-2xl border border-white/10 bg-slate-950/80 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Authorization Policy &amp; Protected Surfaces</h2>
            <span className="text-[11px] text-slate-400">
              Session Lease: {Math.round(status?.leaseSeconds ?? 30)}s · Enforced server-side before execution
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
            {MODE_LABELS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={async () => {
                  const next = await updateBiometricPolicy({ authMode: m.id });
                  if (next) setStatus(next);
                }}
                className={`rounded-xl border p-3 text-left transition ${authMode === m.id
                    ? 'border-cyan-400 bg-cyan-500/15 text-white'
                    : 'border-white/10 bg-black/40 text-slate-300 hover:border-white/25'
                  }`}
              >
                <div className="text-xs font-semibold">{m.title}</div>
                <div className="text-[10px] text-slate-400 mt-1 leading-snug">{m.desc}</div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
            {(
              [
                ['gateGestures', 'Block Unauthorized Hand Gestures & Air Mouse'],
                ['gateVoice', 'Block Unauthorized Voice Commands'],
                ['gateChat', 'Block Unauthorized Chat & System Tools'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="inline-flex items-center gap-2 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={Boolean(status?.[key] ?? true)}
                  onChange={async (e) => {
                    const next = await updateBiometricPolicy({ [key]: e.target.checked });
                    if (next) setStatus(next);
                  }}
                  className="h-4 w-4 accent-cyan-500 rounded"
                />
                {label}
              </label>
            ))}
          </div>
        </section>

        {/* Live Security Audit Log */}
        <section className="rounded-2xl border border-white/10 bg-slate-950/80 p-4">
          <h2 className="text-sm font-semibold text-white mb-2.5">Recent Biometric Access Decisions</h2>
          {!status?.auditLog?.length ? (
            <p className="text-xs text-slate-400">No biometric checks recorded yet.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-white/5 text-xs">
              {status.auditLog.map((ev, i) => (
                <div key={`${ev.ts}-${i}`} className="py-2 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-mono uppercase ${ev.allowed ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                        }`}
                    >
                      {ev.allowed ? 'VERIFIED' : 'BLOCKED'}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 uppercase">{ev.channel}</span>
                    <span className="text-slate-200 truncate">{ev.detail}</span>
                  </div>
                  <div className="shrink-0 font-mono text-[10px] text-slate-400">
                    {ev.score != null ? `${Math.round(ev.score * 100)}% · ` : ''}
                    {ev.time}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
