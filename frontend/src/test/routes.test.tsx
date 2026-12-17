import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LandingPage } from '../pages/LandingPage';
import { DashboardPage } from '../pages/DashboardPage';
import { ModelPage } from '../pages/ModelPage';
import { SettingsPage } from '../pages/SettingsPage';
import { SessionPage } from '../pages/SessionPage';
import { JoinPage } from '../pages/JoinPage';
import { NotFoundPage } from '../app/router';

function qc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderWithRouter(ui: React.ReactElement, initial = '/') {
  return render(
    <QueryClientProvider client={qc()}>
      <MemoryRouter initialEntries={[initial]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('route smoke: every route renders without crashing', () => {
  it('landing (/) renders the product intro + dashboard CTA', () => {
    renderWithRouter(<LandingPage />);
    expect(screen.getByText('Your Network Is Your Supercomputer.')).toBeTruthy();
    expect(screen.getAllByText(/Start Computing/).length).toBeGreaterThan(0);
    expect(screen.getByText('Your Devices. One Computing Network.')).toBeTruthy();
  });

  it('dashboard renders stats from real (empty) state', () => {
    renderWithRouter(<DashboardPage />);
    expect(screen.getByText('Your Computing Network')).toBeTruthy();
    expect(screen.getAllByText('Connected Devices').length).toBeGreaterThan(0);
    expect(screen.getByText(/Your network is waiting for devices/)).toBeTruthy();
    expect(screen.getByText(/New Compute Session/)).toBeTruthy();
    expect(screen.getByText('Computation Type')).toBeTruthy();
  });

  it('model page renders the upload UI', () => {
    renderWithRouter(<ModelPage />);
    expect(screen.getByText('Stage 1 · Upload')).toBeTruthy();
    expect(screen.getByTestId('model-hidden-waiting')).toBeTruthy();
    expect(screen.queryByText('3D Viewport')).toBeNull();
    expect(screen.getByText('Browse Files')).toBeTruthy();
    expect(screen.getByText('Asset Telemetry')).toBeTruthy();
    expect(screen.getByRole('button', { name: /CREATE/ })).toBeTruthy();
    expect(screen.getByLabelText('Minimum connected nodes')).toBeTruthy();
    expect(screen.getByLabelText('Preparation target in seconds')).toBeTruthy();
  });

  it('settings renders the resource-mode control', () => {
    renderWithRouter(<SettingsPage />);
    expect(screen.getByText('System Settings')).toBeTruthy();
    expect(screen.getByText('Resource mode')).toBeTruthy();
    expect(screen.getByText('Workflow Defaults')).toBeTruthy();
  });

  it('session page honestly reports a missing host/join token', () => {
    renderWithRouter(
      <Routes><Route path="/dashboard/session/:id" element={<SessionPage />} /></Routes>,
      '/dashboard/session/sess-1',
    );
    expect(screen.getByText(/without its host\/join token/)).toBeTruthy();
  });

  it('unknown routes render a real not-found state with working exits', () => {
    renderWithRouter(<NotFoundPage />, '/no-such-page');
    expect(screen.getByText('Page not found')).toBeTruthy();
    expect(screen.getByText('Open dashboard').closest('a')?.getAttribute('href')).toBe('/dashboard');
    expect(screen.getByText('Back to landing').closest('a')?.getAttribute('href')).toBe('/');
  });

  it('join page renders the resolving state for a token', () => {
    renderWithRouter(
      <Routes><Route path="/join/:token" element={<JoinPage />} /></Routes>,
      '/join/sess-1.abc123token-xyz',
    );
    expect(screen.getByText(/Connecting… resolving this join link/)).toBeTruthy();
  });
});
