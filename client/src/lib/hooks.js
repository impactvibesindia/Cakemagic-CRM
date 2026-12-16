import { useCallback, useEffect, useRef, useState } from 'react';

const ROUTES = ['dashboard', 'leads', 'orders', 'customers', 'care', 'menu', 'website', 'sources', 'team', 'settings'];

function readRoute() {
  const name = window.location.hash.replace(/^#\/?/, '').split(/[?/]/)[0];
  return ROUTES.includes(name) ? name : 'dashboard';
}

export function useHashRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const navigate = useCallback((next) => {
    if (`#/${next}` !== window.location.hash) window.location.hash = `/${next}`;
    setRoute(ROUTES.includes(next) ? next : 'dashboard');
  }, []);
  return [route, navigate];
}

// Loads data and re-loads when any dependency changes. Keeps the last data while re-loading.
export function useData(loader, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    loaderRef
      .current(controller.signal)
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((error) => {
        if (alive && error.name !== 'AbortError') setState((s) => ({ data: s.data, error, loading: false }));
      });
    return () => {
      alive = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return state;
}

export function useDebounced(value, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

// Remembers a small view choice (board or list, etc.) in this browser only.
export function useLocalChoice(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      return window.localStorage.getItem(key) ?? initial;
    } catch {
      return initial;
    }
  });
  const update = (next) => {
    setValue(next);
    try {
      window.localStorage.setItem(key, next);
    } catch {
      /* storage blocked: the choice simply is not remembered */
    }
  };
  return [value, update];
}

export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return undefined;
    const onChange = () => setReduced(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return reduced;
}
