import {
  Camera,
  CameraOff,
  FileSearch,
  ScanEye,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AppStatePayload, DigitalisedArtifact } from '../../shared/types';
import { api } from '../api';
import { AnimatedMarkdown } from './AnimatedMarkdown';
import { formatShortTimestamp } from './StatusText';

interface VisionDigitaliseViewProps {
  digitalisedDocs: DigitalisedArtifact[];
  geminiConfigured: boolean;
  onStateUpdate: (next: AppStatePayload) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

type SupportedImageMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

function normalizeImageMime(mime: string): SupportedImageMime {
  if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp' || mime === 'image/gif') {
    return mime;
  }
  return 'image/png';
}

export function VisionDigitaliseView({
  digitalisedDocs,
  geminiConfigured,
  onStateUpdate,
  onToast,
}: VisionDigitaliseViewProps) {
  const [tab, setTab] = useState<'vision' | 'scanner'>('vision');

  // Vision Mode state
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<SupportedImageMime>('image/png');
  const [visionPrompt, setVisionPrompt] = useState(
    'Describe what you see clearly, list any text or key objects, and flag notable issues.'
  );
  const [visionBusy, setVisionBusy] = useState(false);
  const [visionError, setVisionError] = useState<string | null>(null);
  const [visionResult, setVisionResult] = useState<{ analysis: string; model: string; durationMs: number } | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const visionInputRef = useRef<HTMLInputElement>(null);

  // File Scanner state
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [extractWithAi, setExtractWithAi] = useState(true);
  const [saveToKb, setSaveToKb] = useState(false);
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(
    digitalisedDocs[0]?.id ?? null
  );
  const scanInputRef = useRef<HTMLInputElement>(null);

  const selectedArtifact =
    digitalisedDocs.find((d) => d.id === selectedArtifactId) ?? digitalisedDocs[0] ?? null;

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  useEffect(() => {
    if (tab !== 'vision' && cameraActive) stopCamera();
  }, [cameraActive, tab]);

  const startCamera = async () => {
    setVisionError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setVisionError('Camera access is not available in this browser context. Upload an image instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch (err) {
      setVisionError(
        err instanceof Error ? err.message : 'Camera permission was denied. Upload an image instead.'
      );
    }
  };

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(video.videoWidth, 1280);
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * canvas.width);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    setPreviewUrl(dataUrl);
    setImageBase64(dataUrl.slice(dataUrl.indexOf(',') + 1));
    setImageMime('image/jpeg');
    stopCamera();
  };

  const handleVisionFile = async (file: File | undefined) => {
    if (!file) return;
    setVisionError(null);
    if (file.size > 6 * 1024 * 1024) {
      setVisionError('Please select an image smaller than 6 MB.');
      return;
    }
    try {
      const b64 = await fileToBase64(file);
      const mime = normalizeImageMime(file.type);
      setImageBase64(b64);
      setImageMime(mime);
      setPreviewUrl(`data:${mime};base64,${b64}`);
      setVisionResult(null);
    } catch {
      setVisionError('Failed to read the selected image.');
    }
  };

  const handleAnalyzeVision = async () => {
    if (!imageBase64) {
      setVisionError('Capture a camera snapshot or upload an image first.');
      return;
    }
    setVisionBusy(true);
    setVisionError(null);
    try {
      const res = await api.analyzeVision({
        data: imageBase64,
        mimeType: imageMime,
        prompt: visionPrompt.trim() || undefined,
      });
      setVisionResult({
        analysis: res.analysis,
        model: res.model,
        durationMs: res.durationMs,
      });
      onStateUpdate(res.state);
    } catch (err) {
      setVisionError(err instanceof Error ? err.message : 'Vision analysis failed.');
    } finally {
      setVisionBusy(false);
    }
  };

  const handleScanFile = async (file: File | undefined) => {
    if (!file) return;
    setScanError(null);
    if (file.size > 6 * 1024 * 1024) {
      setScanError('Please select a file smaller than 6 MB.');
      return;
    }
    setScanBusy(true);
    try {
      const b64 = await fileToBase64(file);
      const res = await api.digitaliseFile({
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        data: b64,
        extractWithAi: extractWithAi && geminiConfigured,
        saveToKb,
      });
      onStateUpdate(res.state);
      setSelectedArtifactId(res.artifact.id);
      onToast(
        saveToKb
          ? `Scanned ${res.artifact.filename} and saved to Knowledge Base.`
          : `Scanned ${res.artifact.filename}.`
      );
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'File scan failed.');
    } finally {
      setScanBusy(false);
    }
  };

  const handleDeleteArtifact = async (id: string) => {
    try {
      const res = await api.deleteDigitalisedDoc(id);
      onStateUpdate(res.state);
      if (selectedArtifactId === id) {
        setSelectedArtifactId(null);
      }
      onToast('Scan record removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete scan record.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Vision &amp; file scanner
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Inspect live camera snapshots or images with multimodal vision, and run magic-byte forensics, entropy analysis, and OCR digitalisation.
          </p>
        </div>

        <div className="flex w-fit items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70">
          <button
            type="button"
            onClick={() => setTab('vision')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'vision'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#10161d] dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <ScanEye className="h-3.5 w-3.5" aria-hidden="true" />
            Vision Mode
          </button>
          <button
            type="button"
            onClick={() => setTab('scanner')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'scanner'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#10161d] dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
            File Scanner
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">{digitalisedDocs.length}</span>
          </button>
        </div>
      </div>

      {tab === 'vision' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Image input
              </h3>
              <div className="flex items-center gap-2">
                <input
                  ref={visionInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    void handleVisionFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => visionInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Upload image
                </button>
                {cameraActive ? (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
                    Stop camera
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    Use camera
                  </button>
                )}
              </div>
            </div>

            <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950">
              {cameraActive ? (
                <>
                  <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={captureFrame}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg bg-cyan-700 px-4 py-1.5 text-xs font-medium text-white shadow hover:bg-cyan-800"
                  >
                    Capture snapshot
                  </button>
                </>
              ) : previewUrl ? (
                <img src={previewUrl} alt="Selected preview for analysis" className="h-full w-full object-contain" />
              ) : (
                <div className="px-6 text-center">
                  <ScanEye className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
                  <p className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                    Upload a PNG, JPEG, WebP, or GIF image — or start your webcam.
                  </p>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="vision-prompt" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                What should Dhiyami inspect?
              </label>
              <textarea
                id="vision-prompt"
                rows={3}
                value={visionPrompt}
                onChange={(e) => setVisionPrompt(e.target.value)}
                className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {visionError && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {visionError}
              </p>
            )}

            <button
              type="button"
              disabled={visionBusy || !imageBase64 || !geminiConfigured}
              onClick={() => void handleAnalyzeVision()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {visionBusy ? 'Analyzing image…' : 'Analyze image'}
            </button>
            {!geminiConfigured && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                AI analysis requires a configured server API key.
              </p>
            )}
          </div>

          <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Analysis output
              </h3>
              {visionResult && (
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {visionResult.durationMs}ms
                </span>
              )}
            </div>
            <div className="mt-4 flex-1 overflow-y-auto">
              {visionResult ? (
                <div className="prose prose-sm max-w-none dark:prose-invert">
                  <AnimatedMarkdown content={visionResult.analysis} animate={false} />
                </div>
              ) : (
                <div className="flex h-full min-h-48 items-center justify-center text-center">
                  <p className="max-w-xs text-xs text-slate-500 dark:text-slate-400">
                    Results will appear here after you capture or upload an image and run analysis.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'scanner' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Digitalise any file
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Inspects magic-byte signature, SHA-256 fingerprint, image dimensions, Shannon entropy, and 16-bin byte distribution — plus optional OCR &amp; entity extraction.
              </p>

              <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={extractWithAi}
                    disabled={!geminiConfigured}
                    onChange={(e) => setExtractWithAi(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
                  />
                  AI OCR, summary &amp; entity extraction
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={saveToKb}
                    onChange={(e) => setSaveToKb(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
                  />
                  Save extracted text into Knowledge Base
                </label>
              </div>

              <input
                ref={scanInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  void handleScanFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={scanBusy}
                onClick={() => scanInputRef.current?.click()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                {scanBusy ? 'Scanning file…' : 'Choose file to scan'}
              </button>

              {scanError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {scanError}
                </p>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
              <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recent scans
                </h3>
              </div>
              {digitalisedDocs.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No files scanned yet.
                </div>
              ) : (
                <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                  {digitalisedDocs.map((doc) => {
                    const active = selectedArtifact?.id === doc.id;
                    return (
                      <li
                        key={doc.id}
                        className={`flex items-center justify-between gap-2 px-4 py-3 transition-colors ${
                          active ? 'bg-cyan-50/70 dark:bg-cyan-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedArtifactId(doc.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                            {doc.filename}
                          </p>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {doc.magicSignature} · {formatBytes(doc.sizeBytes)}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteArtifact(doc.id)}
                          aria-label={`Delete scan ${doc.filename}`}
                          className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-[#10161d]">
            {!selectedArtifact ? (
              <div className="flex h-full min-h-64 flex-col items-center justify-center text-center">
                <FileSearch className="h-7 w-7 text-slate-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                  Select or scan a file
                </p>
                <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
                  Forensic signature, byte-entropy histogram, hash digest, and extracted entities will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                    {selectedArtifact.filename}
                  </h3>
                  <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Scanned {formatShortTimestamp(selectedArtifact.createdAt)} · {selectedArtifact.mimeType}
                  </p>
                </div>

                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">File size</dt>
                    <dd className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatBytes(selectedArtifact.sizeBytes)}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Entropy</dt>
                    <dd className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {selectedArtifact.entropy.toFixed(2)} / 8
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:col-span-2 dark:border-slate-800 dark:bg-slate-950/60">
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Magic signature</dt>
                    <dd className="mt-1 truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {selectedArtifact.magicSignature}
                    </dd>
                  </div>
                </dl>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">SHA-256 fingerprint</p>
                    <p className="mt-1 break-all font-mono text-xs text-slate-800 dark:text-slate-200">
                      {selectedArtifact.sha256}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Dimensions</p>
                    <p className="mt-1 font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                      {selectedArtifact.dimensions
                        ? `${selectedArtifact.dimensions.width} × ${selectedArtifact.dimensions.height} px`
                        : 'Not an image with header dimensions'}
                    </p>
                  </div>
                </div>

                {/* 16-bin byte distribution histogram */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      16-bin byte distribution
                    </h4>
                    <span className="font-mono text-[11px] text-slate-400">0x00 – 0xFF</span>
                  </div>
                  <div className="flex h-24 items-end gap-1 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                    {(selectedArtifact.histogram ?? []).map((val, idx) => (
                      <div key={idx} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                        <div
                          className="w-full rounded-t bg-cyan-600/85 dark:bg-cyan-400/80"
                          style={{ height: `${Math.max(4, Math.round(val * 100))}%` }}
                          title={`0x${idx.toString(16).toUpperCase()}x: ${(val * 100).toFixed(0)}%`}
                        />
                        <span className="font-mono text-[9px] text-slate-400">
                          {idx.toString(16).toUpperCase()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {selectedArtifact.summary && (
                  <div>
                    <h4 className="mb-1 text-xs font-semibold text-slate-700 dark:text-slate-300">Summary</h4>
                    <p className="text-sm text-slate-700 dark:text-slate-300">{selectedArtifact.summary}</p>
                  </div>
                )}

                {selectedArtifact.entities && selectedArtifact.entities.length > 0 && (
                  <div>
                    <h4 className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Extracted entities
                    </h4>
                    <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                      {selectedArtifact.entities.map((ent, i) => (
                        <div key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                          <dt className="font-medium text-slate-500 dark:text-slate-400">{ent.label}</dt>
                          <dd className="truncate font-mono text-slate-900 dark:text-slate-100">{ent.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                {selectedArtifact.extractedText && (
                  <div>
                    <h4 className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Extracted text
                    </h4>
                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                      {selectedArtifact.extractedText}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
