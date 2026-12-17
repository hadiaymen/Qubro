import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { SessionQr } from '../components/qr/SessionQr';

describe('QR pairing', () => {
  it('generates a data-URL QR image for the join URL', async () => {
    render(<SessionQr joinUrl="https://qubro.vercel.app/join/test-token-123" size={200} />);
    const img = await waitFor(() => screen.getByRole('img'));
    const src = img.getAttribute('src') ?? '';
    expect(src.startsWith('data:image/png;base64,')).toBe(true);
    expect(img.getAttribute('alt')).toContain('https://qubro.vercel.app/join/test-token-123');
  });
});
