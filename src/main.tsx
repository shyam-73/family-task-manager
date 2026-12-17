import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './auth/AuthProvider';
import { RoomProvider } from './auth/RoomProvider';
import { ThemeProvider } from './components/theme';
import { ToastProvider } from './components/ui';
import { unlockAudio } from './lib/alarm';
import './styles/index.css';

// Browsers only allow alarm sound after a user gesture: unlock on the first interaction.
addEventListener('pointerdown', unlockAudio, { once: true });
// HashRouter keeps deep links working on GitHub Pages (no server-side rewrites available there).
createRoot(document.getElementById('root')!).render(
  <StrictMode><ThemeProvider><ToastProvider><HashRouter><AuthProvider><RoomProvider><App /></RoomProvider></AuthProvider></HashRouter></ToastProvider></ThemeProvider></StrictMode>,
);
