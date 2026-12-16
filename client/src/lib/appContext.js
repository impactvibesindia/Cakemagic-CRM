import { createContext, useContext } from 'react';

export const AppContext = createContext(null);

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside the app shell.');
  return value;
}
