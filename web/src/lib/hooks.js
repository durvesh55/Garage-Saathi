import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useState } from 'preact/hooks';
import { offline } from './api.js';

/** { user, garage, gstRates, canManage, isOwner, whatsappLogin, reloadGarage, setUser, signOut } */
export const Session = createContext(null);
export const useSession = () => useContext(Session);

/**
 * Loads data when `deps` change, ignoring replies that arrive out of order. What came from the
 * phone's saved copy, or did not load at all, is loaded again once the internet is back.
 */
export function useLoad(load, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    setState((old) => ({ ...old, loading: true }));
    load().then(
      (data) => current && setState({ data, error: null, loading: false }),
      (error) => current && setState({ data: null, error, loading: false })
    );
    return () => { current = false; };
  }, [...deps, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const stale = offline.isSavedCopy(state.data) || state.error?.status === 0;
  useEffect(() => (stale ? offline.onReconnect(reload) : undefined), [stale]);
  return { ...state, reload };
}

/** { online, waiting, failed, elsewhere }: whether the server can be reached, and what has not uploaded. */
export function useOffline() {
  const [status, setStatus] = useState(offline.getStatus);
  useEffect(() => {
    setStatus(offline.getStatus());
    return offline.onStatus(setStatus);
  }, []);
  return status;
}

/** Wraps an action with a busy flag (no double submits) and its last error. */
export function useAction(action) {
  const [state, setState] = useState({ busy: false, error: null });
  const run = async (...args) => {
    if (state.busy) return;
    setState({ busy: true, error: null });
    try {
      await action(...args);
      setState({ busy: false, error: null });
    } catch (error) {
      setState({ busy: false, error });
    }
  };
  const clearError = () => state.error && setState({ busy: false, error: null });
  return { ...state, run, clearError };
}

export function useDebounced(value, delay = 200) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/** Parses a typed number, or throws an error shaped like the API's. */
export function needNumber(parse, text, field, message) {
  const value = parse(text);
  if (value === null) throw Object.assign(new Error(message), { fields: { [field]: message } });
  return value;
}
