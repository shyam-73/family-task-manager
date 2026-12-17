import { Moon, Sun } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

type Theme = 'dark' | 'light'; type Identity = 'parent' | 'member';
const C = createContext<{ theme: Theme; toggle: () => void; setIdentity: (i: Identity) => void }>({ theme: 'dark', toggle: () => undefined, setIdentity: () => undefined });
export const useTheme = () => useContext(C);
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => { try { const s = localStorage.getItem('fr.theme'); if (s === 'light' || s === 'dark') return s; } catch { /* blocked */ } return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; });
  const [identity, setIdentity] = useState<Identity>('parent');
  useEffect(() => { document.documentElement.dataset.theme = theme; document.documentElement.dataset.identity = identity; try { localStorage.setItem('fr.theme', theme); } catch { /* blocked */ } }, [theme, identity]);
  return <C.Provider value={{ theme, toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), setIdentity }}>{children}</C.Provider>;
}
export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return <button onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} className="btn-ghost !p-2.5">{theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>;
}
