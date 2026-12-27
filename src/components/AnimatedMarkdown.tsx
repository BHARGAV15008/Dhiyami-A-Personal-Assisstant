import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface AnimatedMarkdownProps {
  content: string;
  animate: boolean;
  streaming?: boolean;
  onComplete?: () => void;
}

/**
 * Renders live streaming replies immediately without artificial delay,
 * or smoothly reveals completed replies when animate is enabled.
 */
export function AnimatedMarkdown({ content, animate, streaming = false, onComplete }: AnimatedMarkdownProps) {
  const [displayed, setDisplayed] = useState<string>(() => (animate && !streaming ? '' : content));
  const [finished, setFinished] = useState<boolean>(!animate && !streaming);

  useEffect(() => {
    if (streaming) {
      setDisplayed(content);
      setFinished(false);
      return;
    }

    if (!animate) {
      setDisplayed(content);
      setFinished(true);
      return;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reducedMotion || content.length < 4) {
      setDisplayed(content);
      setFinished(true);
      onComplete?.();
      return;
    }

    setDisplayed('');
    setFinished(false);

    // Reveal fast so answers feel immediate
    const stepSize = Math.max(8, Math.ceil(content.length / 45));
    let cursor = 0;

    const timer = window.setInterval(() => {
      cursor = Math.min(content.length, cursor + stepSize);
      setDisplayed(content.slice(0, cursor));
      if (cursor >= content.length) {
        window.clearInterval(timer);
        setFinished(true);
        onComplete?.();
      }
    }, 16);

    return () => window.clearInterval(timer);
  }, [content, animate, streaming]);

  return (
    <div className="prose prose-sm max-w-none text-slate-800 dark:prose-invert dark:text-slate-200">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>
        {streaming || finished ? content : displayed}
      </ReactMarkdown>
      {(streaming || !finished) && (
        <span
          aria-hidden="true"
          className="ml-0.5 inline-block h-3.5 w-1.5 align-middle bg-cyan-600 dark:bg-cyan-400"
        />
      )}
    </div>
  );
}
