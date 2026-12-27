import {
  Check,
  Globe,
  Loader2,
  Mic,
  Play,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { AppStatePayload, VoiceProfile, VoiceProvider } from '../../shared/types';
import {
  DEFAULT_VOICE_ID,
  DHIYAMI_SIGNATURE_VOICE_ID,
  inferVoiceMimeType,
  SUPPORTED_SPEECH_LANGUAGES,
  VOICE_PROVIDER_LABELS,
} from '../../shared/voices';
import { api } from '../api';

interface VoiceStudioModalProps {
  open: boolean;
  voices: VoiceProfile[];
  selectedVoiceId: string;
  speechLanguage: string;
  onSelectSpeechLanguage: (lang: string) => void;
  elevenlabsConfigured?: boolean;
  geminiConfigured: boolean;
  onClose: () => void;
  onSelectVoice: (voiceId: string) => void;
  onStateUpdate: (next: AppStatePayload) => void;
  onPreviewVoice: (voice: VoiceProfile) => Promise<void>;
  previewingVoiceId: string | null;
}

type StudioTab = 'library' | 'clone' | 'import';
type ImportProvider = Exclude<VoiceProvider, 'builtin' | 'cloned_audio'>;

const IMPORT_OPTIONS: Array<{ value: ImportProvider; label: string; placeholder: string; hint: string }> = [
  {
    value: 'fish_audio',
    label: 'Fish Audio',
    placeholder: 'e.g. https://fish.audio/m/7f92f8afb8ec43bf81429cc1c9199cb1/',
    hint: 'Paste any public Fish Audio model ID or URL to fetch its name, tags, and vocal style.',
  },
  {
    value: 'elevenlabs',
    label: 'ElevenLabs',
    placeholder: 'e.g. 21m00Tcm4TlvDq8ikWAM or voice share URL',
    hint: 'Paste an ElevenLabs Voice ID or share URL. Uses direct ElevenLabs playback when configured server-side, or matches the voice persona via Gemini TTS.',
  },
  {
    value: 'huggingface',
    label: 'Hugging Face',
    placeholder: 'e.g. coqui/XTTS-v2 or https://huggingface.co/owner/model',
    hint: 'Paste a Hugging Face audio/voice model repo ID or URL to pull its vocal metadata.',
  },
  {
    value: 'audio_url',
    label: 'Public Audio URL',
    placeholder: 'https://example.com/voice-sample.wav',
    hint: 'Fetches a public .wav, .mp3, .ogg, or .m4a sample (max 4 MB) and clones its speaking style.',
  },
];

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read audio file.'));
    reader.readAsDataURL(file);
  });
}

export function VoiceStudioModal({
  open,
  voices,
  selectedVoiceId,
  speechLanguage,
  onSelectSpeechLanguage,
  elevenlabsConfigured = false,
  geminiConfigured,
  onClose,
  onSelectVoice,
  onStateUpdate,
  onPreviewVoice,
  previewingVoiceId,
}: VoiceStudioModalProps) {
  const [tab, setTab] = useState<StudioTab>('library');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Clone from audio state
  const [cloneName, setCloneName] = useState('');
  const [cloneHint, setCloneHint] = useState('');
  const [audioFile, setAudioFile] = useState<{
    name: string;
    mimeType: 'audio/wav' | 'audio/mpeg' | 'audio/mp4' | 'audio/ogg' | 'audio/webm';
    base64: string;
    sizeKb: number;
  } | null>(null);
  const [cloningBusy, setCloningBusy] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Import by site ID state
  const [importProvider, setImportProvider] = useState<ImportProvider>('fish_audio');
  const [importIdInput, setImportIdInput] = useState('');
  const [importCustomName, setImportCustomName] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  if (!open) return null;

  const activeOption = IMPORT_OPTIONS.find((o) => o.value === importProvider) ?? IMPORT_OPTIONS[0];

  const handleFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    if (file.size > 4_200_000) {
      setErrorMsg('Please select an audio clip smaller than 4 MB (about 5–30 seconds works best).');
      e.target.value = '';
      return;
    }
    try {
      const base64 = await fileToBase64(file);
      const mimeType = inferVoiceMimeType(file.name, file.type);
      setAudioFile({
        name: file.name,
        mimeType,
        base64,
        sizeKb: Math.round(file.size / 1024),
      });
      if (!cloneName.trim()) {
        setCloneName(file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 40));
      }
    } catch {
      setErrorMsg('Could not read the selected audio file.');
    } finally {
      e.target.value = '';
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setIsRecording(false);
  };

  const toggleSampleRecording = async () => {
    if (isRecording) {
      stopRecording();
      return;
    }
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Microphone recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        chunksRef.current = [];
        stream.getTracks().forEach((t) => t.stop());
        if (blob.size < 400) {
          setErrorMsg('Sample recording was too short. Speak for 4–10 seconds.');
          return;
        }
        const base64 = await fileToBase64(blob);
        setAudioFile({
          name: 'mic-sample.webm',
          mimeType: inferVoiceMimeType('mic-sample.webm', blob.type),
          base64,
          sizeKb: Math.round(blob.size / 1024),
        });
        if (!cloneName.trim()) setCloneName('My Voice');
      };

      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorMsg('Microphone permission denied or unavailable.');
    }
  };

  const handleCloneSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!audioFile || !cloneName.trim() || cloningBusy) return;
    setCloningBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await api.cloneVoice({
        name: cloneName.trim(),
        data: audioFile.base64,
        mimeType: audioFile.mimeType,
        sampleFileName: audioFile.name,
        styleHint: cloneHint.trim() || undefined,
      });
      onStateUpdate(res.state);
      onSelectVoice(res.profile.id);
      setSuccessMsg(`Cloned voice "${res.profile.name}" and selected it for replies.`);
      setCloneName('');
      setCloneHint('');
      setAudioFile(null);
      setTab('library');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not clone voice from audio.');
    } finally {
      setCloningBusy(false);
    }
  };

  const handleImportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!importIdInput.trim() || importBusy) return;
    setImportBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await api.importVoiceById({
        provider: importProvider,
        voiceIdOrUrl: importIdInput.trim(),
        customName: importCustomName.trim() || undefined,
      });
      onStateUpdate(res.state);
      onSelectVoice(res.profile.id);
      setSuccessMsg(`Fetched "${res.profile.name}" from ${VOICE_PROVIDER_LABELS[importProvider]} and selected it.`);
      setImportIdInput('');
      setImportCustomName('');
      setTab('library');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not fetch voice from that site.');
    } finally {
      setImportBusy(false);
    }
  };

  const handleDeleteVoice = async (id: string) => {
    setDeletingId(id);
    setErrorMsg(null);
    try {
      const res = await api.deleteVoice(id);
      onStateUpdate(res.state);
      if (selectedVoiceId === id) onSelectVoice(DEFAULT_VOICE_ID);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not remove custom voice.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Voice Studio"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#0f161e]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Voice Studio
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Select a voice, clone a vocal style from an audio file or mic clip, or import voices by ID from popular sites.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Voice Studio"
            onClick={() => {
              if (isRecording) stopRecording();
              onClose();
            }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-slate-200 px-5 py-2 dark:border-slate-800">
          {(
            [
              { id: 'library', label: `Library (${voices.length})` },
              { id: 'clone', label: 'Clone from audio' },
              { id: 'import', label: 'Fetch by site ID' },
            ] as Array<{ id: StudioTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setErrorMsg(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === item.id
                  ? 'bg-cyan-50 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/70'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {errorMsg && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              {successMsg}
            </div>
          )}

          {tab === 'library' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/50">
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Globe className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
                  <label htmlFor="voice-language-select" className="font-medium">
                    Spoken language
                  </label>
                </div>
                <select
                  id="voice-language-select"
                  value={speechLanguage}
                  onChange={(e) => onSelectSpeechLanguage(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {SUPPORTED_SPEECH_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {voices.map((v) => {
                  const isSelected = v.id === selectedVoiceId;
                  const isPreviewing = previewingVoiceId === v.id;
                  return (
                    <div
                      key={v.id}
                      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs ${
                        isSelected ? 'bg-cyan-50/60 dark:bg-cyan-950/20' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Volume2 className="h-3.5 w-3.5 shrink-0 text-cyan-700 dark:text-cyan-400" />
                          <span className="font-medium text-slate-900 dark:text-slate-100">{v.name}</span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {v.id === DHIYAMI_SIGNATURE_VOICE_ID
                              ? 'Signature · Mature woman'
                              : VOICE_PROVIDER_LABELS[v.provider]}
                          </span>
                          {!v.isBuiltin && (
                            <>
                              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {v.directProviderPlayback ? 'Direct API' : `Base: ${v.baseVoice}`}
                              </span>
                            </>
                          )}
                        </div>
                        {v.description && (
                          <p className="line-clamp-1 text-slate-500 dark:text-slate-400">{v.description}</p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={isPreviewing || (!geminiConfigured && !v.directProviderPlayback)}
                          onClick={() => void onPreviewVoice(v)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {isPreviewing ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Play className="h-3 w-3" />
                          )}
                          Preview
                        </button>

                        <button
                          type="button"
                          onClick={() => onSelectVoice(v.id)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                            isSelected
                              ? 'bg-cyan-700 text-white'
                              : 'border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                          {isSelected ? 'Selected' : 'Use'}
                        </button>

                        {!v.isBuiltin && (
                          <button
                            type="button"
                            aria-label={`Delete voice ${v.name}`}
                            disabled={deletingId === v.id}
                            onClick={() => void handleDeleteVoice(v.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {elevenlabsConfigured
                  ? 'ElevenLabs voices play directly through ElevenLabs API. Cloned audio and other imported voices render via Gemini Voice Design.'
                  : 'Custom cloned & imported voices are profiled and synthesized using Gemini Voice Design (matching pitch, cadence, warmth, and energy).'}
              </p>
            </div>
          )}

          {tab === 'clone' && (
            <form onSubmit={(e) => void handleCloneSubmit(e)} className="space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Upload a clean 5–30 second audio sample (or record one directly). Dhiyami analyzes its pitch, warmth, cadence, and speaking energy to build a custom voice persona for replies.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm"
                  onChange={(e) => void handleFilePick(e)}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload audio file
                </button>

                <button
                  type="button"
                  onClick={() => void toggleSampleRecording()}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium ${
                    isRecording
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {isRecording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  {isRecording ? 'Stop recording' : 'Record sample'}
                </button>

                {audioFile && (
                  <span className="text-xs text-emerald-700 dark:text-emerald-400">
                    Loaded: {audioFile.name} ({audioFile.sizeKb} KB)
                  </span>
                )}
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="voice-clone-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Voice name
                  </label>
                  <input
                    id="voice-clone-name"
                    type="text"
                    required
                    value={cloneName}
                    onChange={(e) => setCloneName(e.target.value)}
                    placeholder="e.g. Studio Narrator or My Casual Voice"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="voice-clone-hint" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Extra tone note (optional)
                  </label>
                  <input
                    id="voice-clone-hint"
                    type="text"
                    value={cloneHint}
                    onChange={(e) => setCloneHint(e.target.value)}
                    placeholder="e.g. Soft calm tone, slightly faster pace, light British accent"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={!audioFile || !cloneName.trim() || cloningBusy || !geminiConfigured}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                >
                  {cloningBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {cloningBusy ? 'Analyzing voice…' : 'Analyze & Clone Voice'}
                </button>
              </div>
            </form>
          )}

          {tab === 'import' && (
            <form onSubmit={(e) => void handleImportSubmit(e)} className="space-y-4">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <Globe className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
                <span>Fetch a voice profile directly from a popular site using its public ID or URL.</span>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="voice-import-platform" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Platform
                </label>
                <select
                  id="voice-import-platform"
                  aria-label="Voice source platform"
                  value={importProvider}
                  onChange={(e) => setImportProvider(e.target.value as ImportProvider)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {IMPORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="voice-import-id" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Voice ID or URL
                </label>
                <input
                  id="voice-import-id"
                  type="text"
                  required
                  value={importIdInput}
                  onChange={(e) => setImportIdInput(e.target.value)}
                  placeholder={activeOption.placeholder}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{activeOption.hint}</p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="voice-import-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Display name override (optional)
                </label>
                <input
                  id="voice-import-name"
                  type="text"
                  value={importCustomName}
                  onChange={(e) => setImportCustomName(e.target.value)}
                  placeholder="Leave blank to use the site’s voice name"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={!importIdInput.trim() || importBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                >
                  {importBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {importBusy ? 'Fetching voice…' : 'Fetch & Import'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
