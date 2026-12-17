import { useCallback, useEffect, useRef, useState } from 'react';
import { friendly } from '../lib/errors';

export function useQuery<T>(fn: () => Promise<T>, deps: unknown[], opts: { poll?: number; enabled?: boolean } = {}) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn); fnRef.current = fn;
  const enabled = opts.enabled ?? true;
  const reload = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try { setData(await fnRef.current()); setError(null); } catch (e) { setError(friendly(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (enabled) void reload(); else setLoading(false); }, [...deps, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!opts.poll || !enabled) return; const t = setInterval(() => void reload(true), opts.poll); return () => clearInterval(t); }, [opts.poll, enabled, reload]);
  return { data, error, loading, reload, setData };
}
export function useNow(intervalMs = 1000) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setN(Date.now()), intervalMs); return () => clearInterval(t); }, [intervalMs]);
  return n;
}
export function useOnline() {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => { const a = () => setOn(true), b = () => setOn(false); addEventListener('online', a); addEventListener('offline', b); return () => { removeEventListener('online', a); removeEventListener('offline', b); }; }, []);
  return on;
}
