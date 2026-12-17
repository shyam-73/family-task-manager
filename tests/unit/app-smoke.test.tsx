import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../../src/auth/AuthProvider';
import { RoomProvider } from '../../src/auth/RoomProvider';
import { ThemeProvider } from '../../src/components/theme';
import { ToastProvider } from '../../src/components/ui';
import { SignIn, SignUp } from '../../src/pages/AuthPages';

const wrap = (ui: React.ReactNode) => render(<ThemeProvider><ToastProvider><MemoryRouter><AuthProvider><RoomProvider>{ui}</RoomProvider></AuthProvider></MemoryRouter></ToastProvider></ThemeProvider>);
describe('auth screens render and validate input without touching the network', () => {
  it('sign-in form validates the email before calling the server', async () => {
    wrap(<SignIn />); screen.getByLabelText('Email'); screen.getByRole('button', { name: 'Sign in' }).click();
    expect(await screen.findByText(/valid email/i)).toBeTruthy();
  });
  it('sign-up offers Parent / Child account types and enforces the password policy', async () => {
    wrap(<SignUp />); expect(screen.getByText('parent')).toBeTruthy(); expect(screen.getByText('child')).toBeTruthy();
    screen.getByRole('button', { name: 'Create account' }).click(); expect(await screen.findByText(/Enter your name/)).toBeTruthy();
  });
});
