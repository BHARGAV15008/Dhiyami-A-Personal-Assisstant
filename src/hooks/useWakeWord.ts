import { useCallback, useEffect, useRef, useState } from 'react';
import { matchWakeWord } from '../../shared/wakeWord';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

interface UseWakeWordOptions {
  enabled: boolean;
  paused?: boolean;
  onWake: (trailingCommand: string) => void;
}

export function useWakeWord({ enabled, paused = false, onWake }: UseWakeWordOptions) {
  const supported = getSpeechRecognitionCtor() !== null;
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onWakeRef = useRef(onWake);
  const enabledRef = useRef(enabled);
  const pausedRef = useRef(paused);
  const lastWakeAtRef = useRef(0);

  onWakeRef.current = onWake;
  enabledRef.current = enabled;
  pausedRef.current = paused;

  const stop = useCallback(() => {
    setListening(false);
  }, []);

  useEffect(() => {
    if (!enabled || paused) {
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Hands-free wake word requires a browser with Speech Recognition.');
      setListening(false);
      return;
    }

    let cancelled = false;
    let restartTimer: number | undefined;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    try {
      const savedLang = localStorage.getItem('dhiyami_speech_language') || 'auto';
      rec.lang = savedLang === 'auto' ? (navigator.language || 'en-US') : savedLang;
    } catch {
      rec.lang = 'en-US';
    }

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const text = res?.[0]?.transcript ?? '';
        const matched = matchWakeWord(text);
        if (!matched.woken) continue;
        const now = Date.now();
        if (now - lastWakeAtRef.current < 1800) continue;
        lastWakeAtRef.current = now;
        setError(null);
        onWakeRef.current(matched.trailingCommand);
        return;
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setError('Microphone permission is blocked. Allow mic access to wake Dhiyami by voice.');
        setListening(false);
        cancelled = true;
      } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setError(`Voice listener paused (${ev.error}).`);
      }
    };

    rec.onend = () => {
      if (cancelled || !enabledRef.current || pausedRef.current) {
        setListening(false);
        return;
      }
      restartTimer = window.setTimeout(() => {
        if (cancelled || !enabledRef.current || pausedRef.current) return;
        try {
          rec.start();
          setListening(true);
        } catch {
          setListening(false);
        }
      }, 350);
    };

    try {
      rec.start();
      setListening(true);
      setError(null);
    } catch {
      setListening(false);
      setError('Could not start wake-word listener.');
    }

    return () => {
      cancelled = true;
      if (restartTimer !== undefined) window.clearTimeout(restartTimer);
      try {
        rec.onend = null;
        rec.stop();
      } catch {
        // Ignore already-stopped recognition
      }
      setListening(false);
    };
  }, [enabled, paused]);

  return { supported, listening, error, stop };
}

export { getSpeechRecognitionCtor };
