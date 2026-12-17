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
    expect(screen.getByText(/Democratizing Compute/)).toBeTruthy();
    expect(screen.getAllByText('START COMPUTING').length).toBeGreaterThan(0);
    expect(screen.getByText('Your Devices. One Computing Network.')).toBeTruthy();
  });

  it('dashboard renders stats from real (empty) state', () => {
    renderWithRouter(<DashboardPage />);
    expect(screen.getByText('Dashboard')).toBeTruthy();
    expect(screen.getByText('Connected Nodes')).toBeTruthy();
    expect(screen.getByText(/No nodes connected yet/)).toBeTruthy();
  });

  it('model page renders the upload UI', () => {
    renderWithRouter(<ModelPage />);
    expect(screen.getByText('3D Viewport')).toBeTruthy();
    expect(screen.getByText('Browse File')).toBeTruthy();
    expect(screen.getByText('Asset Telemetry')).toBeTruthy();
  });

  it('settings renders the resource-mode control', () => {
    renderWithRouter(<SettingsPage />);
    expect(screen.getByText('System Settings')).toBeTruthy();
    expect(screen.getByText('Resource mode')).toBeTruthy();
  });

  it('session page honestly reports a missing host/join token', () => {
    renderWithRouter(
      <Routes><Route path="/dashboard/session/:id" element={<SessionPage />} /></Routes>,
      '/dashboard/session/sess-1',
    );
    expect(screen.getByText(/without its host\/join token/)).toBeTruthy();
  });

  it('join page renders the resolving state for a token', () => {
    renderWithRouter(
      <Routes><Route path="/join/:token" element={<JoinPage />} /></Routes>,
      '/join/sess-1.abc123token-xyz',
    );
    expect(screen.getByText(/Resolving join link/)).toBeTruthy();
  });
});
