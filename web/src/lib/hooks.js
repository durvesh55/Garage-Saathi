import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useState } from 'preact/hooks';

/** { user, garage, gstRates, canManage, isOwner, whatsappLogin, reloadGarage, setUser, signOut } */
export const Session = createContext(null);
export const useSession = () => useContext(Session);

/** Loads data when `deps` change, ignoring replies that arrive out of order. */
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
  return { ...state, reload };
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
