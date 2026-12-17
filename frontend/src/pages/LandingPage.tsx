import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { useQubro } from '../store/qubro';
import { Icon, QubroMark } from '../components/common/Icon';

/**
 * Landing (binding-02): header panel, hero panel + network illustration
 * panel, instrument footer — inside the binding frames (AppShell).
 * Dummy captions from the design (WebRTC/WebGPU mesh claims) are replaced
 * with real backend / node state.
 */
export function LandingPage() {
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, retry: 1, refetchInterval: 30000 });
  const session = useQubro((s) => s.session);
  const nodes = useQubro((s) => s.nodes);
  const online = nodes.filter((n) => n.status !== 'offline').length;
  const nodesPath = session ? `/dashboard/session/${session.id}?tab=nodes` : '/dashboard?tab=nodes';
  const pairingPath = session ? `/dashboard/session/${session.id}?tab=pairing` : '/dashboard?tab=pairing';

  const backendCaption = health.isSuccess
    ? `BACKEND ${health.data.status.toUpperCase()} · ${online} NODE${online === 1 ? '' : 'S'} ONLINE`
    : health.isError
      ? 'BACKEND UNREACHABLE — IT CAN TAKE ~1–2 MIN TO WAKE'
      : 'CHECKING BACKEND…';

  return (
    <>
      {/* Top Header */}
      <header className="flex items-center justify-between gap-gutter-lg rounded-lg border-4 border-primary-border bg-primary-panel px-gutter-lg py-gutter-md sm:px-gutter-xl">
        <div className="flex items-center gap-gutter-md">
          <div className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-primary-border bg-secondary-panel p-1.5">
            <QubroMark className="h-full w-full" />
          </div>
          <div className="flex flex-col">
            <span className="font-title text-title-md tracking-widest text-primary-text">QUBRO</span>
            <span className="font-label text-label-sm text-secondary-text">Your Network Is Your Supercomputer.</span>
          </div>
        </div>

        <nav className="hidden items-center gap-gutter-lg md:flex" aria-label="Landing">
          <Link to="/dashboard" className="font-label text-label-lg text-secondary-text transition-colors duration-state-change hover:text-primary-text">
            Dashboard
          </Link>
          <Link to="/dashboard/model" className="font-label text-label-lg text-secondary-text transition-colors duration-state-change hover:text-primary-text">
            GLB Workspace
          </Link>
          <Link to={nodesPath} className="font-label text-label-lg text-secondary-text transition-colors duration-state-change hover:text-primary-text">
            Nodes
          </Link>
        </nav>

        <Link
          to="/dashboard"
          className="rounded-full border-2 border-primary-border bg-active-element px-gutter-lg py-gutter-sm font-label text-label-lg text-on-active-element transition-colors duration-state-change hover:bg-secondary-border"
        >
          START COMPUTING
        </Link>
      </header>

      {/* Hero + network illustration */}
      <div className="grid flex-1 grid-cols-1 items-center gap-gutter-xl lg:grid-cols-12">
        <div className="flex flex-col gap-gutter-lg rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-xl lg:col-span-6">
          <span className="w-fit rounded-full border-2 border-secondary-border bg-secondary-panel px-gutter-md py-gutter-xs font-mono text-mono-sm uppercase text-primary-text">
            Browser Distributed Compute
          </span>
          <h1 className="text-balance font-display text-display-lg-mobile text-primary-text lg:text-display-lg">
            Your Devices. One Computing Network.
          </h1>
          <p className="max-w-prose text-pretty font-body text-body-md text-secondary-text">
            Transform everyday devices into a shared computing network. Connect through your browser, distribute workloads and compute together.
          </p>
          <div className="flex flex-wrap items-center gap-gutter-md pt-gutter-sm">
            <Link
              to="/dashboard"
              className="rounded-full border-2 border-primary-border bg-active-element px-gutter-xl py-gutter-md font-label text-label-lg text-on-active-element transition-colors duration-state-change hover:bg-secondary-border"
            >
              START COMPUTING
            </Link>
            <Link
              to={nodesPath}
              className="rounded-full border-2 border-primary-border bg-secondary-panel px-gutter-xl py-gutter-md font-label text-label-lg text-on-secondary-panel transition-colors duration-state-change hover:bg-panel-highlight"
            >
              EXPLORE NETWORK
            </Link>
          </div>
          {session && (
            <p className="font-mono text-mono-sm uppercase text-secondary-text">
              Session {session.code} · {online} node{online === 1 ? '' : 's'} online
            </p>
          )}
        </div>

        <div className="flex min-h-[420px] flex-col items-center justify-center rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-xl lg:col-span-6">
          <svg viewBox="0 0 460 340" className="h-auto w-full max-w-[440px]" role="img" aria-label="One main computer connected to multiple smartphones in a shared monochromatic computing network">
            <line x1="230" y1="145" x2="88" y2="76" stroke="#F0F0F0" strokeWidth="3" />
            <line x1="230" y1="145" x2="372" y2="76" stroke="#F0F0F0" strokeWidth="3" />
            <line x1="230" y1="145" x2="88" y2="264" stroke="#D5D5D5" strokeWidth="3" />
            <line x1="230" y1="145" x2="372" y2="264" stroke="#D5D5D5" strokeWidth="3" />
            <circle cx="230" cy="145" r="118" fill="none" stroke="#686868" strokeWidth="2" strokeDasharray="6 6" />
            <rect x="160" y="95" width="140" height="92" rx="16" fill="#303030" stroke="#F0F0F0" strokeWidth="4" />
            <rect x="174" y="109" width="112" height="60" rx="8" fill="#252525" stroke="#D5D5D5" strokeWidth="2" />
            <rect x="200" y="192" width="60" height="10" rx="5" fill="#EEEEEE" />
            <circle cx="230" cy="139" r="12" fill="#EEEEEE" />
            <circle cx="230" cy="139" r="5" fill="#252525" />
            {(
              [
                [52, 34],
                [354, 34],
                [52, 222],
                [354, 222],
              ] as Array<[number, number]>
            ).map(([x, y]) => (
              <g key={`${x}-${y}`}>
                <rect x={x} y={y} width="54" height="84" rx="12" fill="#383838" stroke="#F0F0F0" strokeWidth="3" />
                <rect x={x + 9} y={y + 12} width="36" height="54" rx="6" fill="#252525" />
                <circle cx={x + 27} cy={y + 74} r="3" fill="#EEEEEE" />
              </g>
            ))}
          </svg>
          <span className="mt-gutter-md text-center font-mono text-mono-sm uppercase text-secondary-text">{backendCaption}</span>
        </div>
      </div>

      {/* Instrument footer */}
      <footer className="flex flex-wrap items-center justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel px-gutter-lg py-gutter-md sm:px-gutter-xl">
        <span className="font-mono text-mono-sm uppercase text-secondary-text">Socket.IO · Web Workers · Three.js</span>
        <div className="flex items-center gap-gutter-lg">
          <span className="font-mono text-mono-sm uppercase tabular-nums text-primary-text">GLB · Vertex Transform</span>
          <Link to={pairingPath} className="inline-flex items-center gap-gutter-xs font-label text-label-sm uppercase text-primary-text hover:underline">
            Join via QR <Icon name="arrow_forward" className="text-[14px]" />
          </Link>
        </div>
      </footer>
    </>
  );
}
