import { useEffect, useState } from 'react';

/**
 * Delays updating a rapidly changing value (e.g. search input) until the user pauses typing,
 * cutting redundant filter work and API requests on every keystroke.
 */
export function useDebouncedValue<T>(value: T, delayMs = 180): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(value);
    }, Math.max(0, delayMs));
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
