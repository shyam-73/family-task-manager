import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Task } from '../../src/types';

const calls: string[] = [];
vi.mock('../../src/services/proofs', () => ({
  beginSubmission: vi.fn(async () => { calls.push('begin'); return 'sub-1'; }), clearDraftFiles: vi.fn(async () => undefined), discardSubmission: vi.fn(async () => undefined),
  uploadProofFile: vi.fn(async (_c: unknown, _k: string, _b: Blob, id: string) => { calls.push('upload'); return `p/${id}.jpg`; }),
  validateProof: vi.fn(async () => { calls.push('validate'); return { ok: true }; }), submitPhotos: vi.fn(async (_s: string, f: unknown[]) => { calls.push(`submit:${f.length}`); }), submitVideo: vi.fn(),
}));
vi.mock('../../src/lib/media', async (orig) => ({ ...(await orig<object>()), captureFrame: vi.fn(async () => new Blob([new Uint8Array(2000)], { type: 'image/jpeg' })), pickVideoMime: () => 'video/webm' }));
vi.mock('../../src/hooks/useCamera', () => ({
  CAMERA_MESSAGES: { denied: 'Camera permission was denied.', unavailable: '', insecure: '', unsupported: '' },
  useCamera: () => ({ videoRef: { current: document.createElement('video') }, streamRef: { current: null }, error: null, ready: true, start: vi.fn(), stop: vi.fn() }),
}));
import ProofCapture from '../../src/components/ProofCapture';

const task: Task = { id: 't1', room_id: 'r1', created_by: 'p', assigned_to: 'c', title: 'Clean room', description: '', instructions: 'Show the floor', start_at: '', deadline_at: '', reminder_at: null, priority: 'high', proof_type: 'PHOTO', max_resubmissions: 1, attempts: 0, status: 'PENDING', created_at: '' };
beforeEach(() => { calls.length = 0; URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn(); });

describe('photo proof screen', () => {
  it('has no gallery / file input and requires exactly 4 live captures before Submit unlocks', async () => {
    const { container } = render(<ProofCapture task={task} onClose={() => undefined} onSubmitted={() => undefined} />);
    expect(screen.getByText(/Photo capture/)).toBeTruthy(); expect(screen.getByText(/Video recording/)).toBeTruthy();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    fireEvent.click(screen.getByText('Photo capture').closest('button')!);
    await waitFor(() => expect(screen.getByText(/Capture photo 1 of 4/)).toBeTruthy());
    const submit = () => screen.getByRole('button', { name: /^Submit/ }) as HTMLButtonElement;
    for (let i = 0; i < 3; i++) { fireEvent.click(screen.getByRole('button', { name: /Capture photo/ })); await waitFor(() => expect(screen.getAllByAltText(/Photo \d/).length).toBe(i + 1)); expect(submit().disabled).toBe(true); }
    fireEvent.click(screen.getByRole('button', { name: /Capture photo 4/ })); await waitFor(() => expect(submit().disabled).toBe(false));
    expect(screen.getByRole('button', { name: /All 4 photos captured/ })).toBeTruthy();
  });
  it('retake removes a photo and re-locks Submit; full flow uploads 4, validates, then submits 4', async () => {
    const done = vi.fn(); render(<ProofCapture task={task} onClose={() => undefined} onSubmitted={done} />);
    fireEvent.click(screen.getByText('Photo capture').closest('button')!); await waitFor(() => screen.getByText(/Capture photo 1 of 4/));
    for (let i = 0; i < 4; i++) { fireEvent.click(screen.getByRole('button', { name: /Capture photo|All 4/ })); await waitFor(() => expect(screen.getAllByAltText(/Photo \d/).length).toBe(i + 1)); }
    fireEvent.click(screen.getAllByText('Retake')[0]); await waitFor(() => expect((screen.getByRole('button', { name: /^Submit/ }) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: /Capture photo 4/ })); await waitFor(() => expect((screen.getByRole('button', { name: /^Submit/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /^Submit/ }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(calls).toEqual(['begin', 'upload', 'upload', 'upload', 'upload', 'validate', 'submit:4']);
  });
});
