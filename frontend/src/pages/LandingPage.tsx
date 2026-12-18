import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { useQubro } from '../store/qubro';
import { Button } from '../components/ui/button';
import { Icon, LogoTile } from '../components/common/Icon';

/**
 * Landing in the export design language (light zinc, white cards,
 * outline-variant borders). No dummy claims: the caption reports real
 * backend / node state, and every link lands on a real route.
 */
export function LandingPage() {
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, retry: 1, refetchInterval: 30000 });
  const session = useQubro((s) => s.session);
  const nodes = useQubro((s) => s.nodes);
  const online = nodes.filter((n) => n.status !== 'offline').length;
  const nodesPath = session ? `/dashboard/session/${session.id}?tab=nodes` : '/dashboard?tab=nodes';
  const pairingPath = session ? `/dashboard/session/${session.id}?tab=pairing` : '/dashboard?tab=pairing';

  const backendCaption = health.isSuccess
    ? `Backend ${health.data.status} · ${online} node${online === 1 ? '' : 's'} online`
    : health.isError
      ? 'Backend unreachable — it can take ~1–2 min to wake'
      : 'Checking backend…';

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Hero + network illustration */}
      <div className="grid grid-cols-1 items-stretch gap-gutter-lg lg:grid-cols-12">
        <section className="flex flex-col justify-center gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-6 lg:p-gutter-xl">
          <span className="flex items-center gap-gutter-sm">
            <LogoTile />
            <span className="flex flex-col">
              <span className="font-title text-title-sm tracking-wide text-on-surface">QUBRO</span>
              <span className="font-body text-body-sm text-on-surface-variant">Your Network Is Your Supercomputer.</span>
            </span>
          </span>
          <span className="w-fit rounded-full bg-surface-container-low px-2.5 py-1 font-label text-label-sm text-on-surface-variant">
            Browser Distributed Compute
          </span>
          <h1 className="text-balance font-display text-display-lg-mobile text-on-surface lg:text-display-lg">
            Your Devices. One Computing Network.
          </h1>
          <p className="max-w-prose text-pretty font-body text-body-md text-on-surface-variant">
            Transform everyday devices into a shared computing network. Connect through your browser,
            distribute workloads and compute together.
          </p>
          <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
            <Button size="lg" asChild>
              <Link to="/dashboard">Start Computing <Icon name="arrow_forward" className="text-[18px]" /></Link>
            </Button>
            <Button variant="secondary" size="lg" asChild>
              <Link to={nodesPath}>Explore Network</Link>
            </Button>
          </div>
          {session && (
            <p className="font-mono text-mono-sm text-on-surface-variant">
              Session {session.code} · {online} node{online === 1 ? '' : 's'} online
            </p>
          )}
        </section>

        <section
          aria-label="Network illustration"
          className="flex min-h-[360px] flex-col items-center justify-center gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-6"
        >
          <svg viewBox="0 0 460 340" className="h-auto w-full max-w-[440px]" role="img" aria-label="One main computer connected to multiple smartphones in a shared monochromatic computing network">
            <line x1="230" y1="145" x2="88" y2="76" stroke="#D4D4D8" strokeWidth="2" />
            <line x1="230" y1="145" x2="372" y2="76" stroke="#D4D4D8" strokeWidth="2" />
            <line x1="230" y1="145" x2="88" y2="264" stroke="#E4E4E7" strokeWidth="2" />
            <line x1="230" y1="145" x2="372" y2="264" stroke="#E4E4E7" strokeWidth="2" />
            <circle cx="230" cy="145" r="118" fill="none" stroke="#D4D4D8" strokeWidth="1.5" strokeDasharray="6 6" />
            <rect x="160" y="95" width="140" height="92" rx="12" fill="#FFFFFF" stroke="#18181B" strokeWidth="2" />
            <rect x="174" y="109" width="112" height="60" rx="8" fill="#F4F4F5" stroke="#E4E4E7" strokeWidth="1.5" />
            <rect x="200" y="192" width="60" height="10" rx="5" fill="#18181B" />
            <circle cx="230" cy="139" r="12" fill="#18181B" />
            <circle cx="230" cy="139" r="5" fill="#FFFFFF" />
            {(
              [
                [52, 34],
                [354, 34],
                [52, 222],
                [354, 222],
              ] as Array<[number, number]>
            ).map(([x, y]) => (
              <g key={`${x}-${y}`}>
                <rect x={x} y={y} width="54" height="84" rx="12" fill="#FFFFFF" stroke="#18181B" strokeWidth="2" />
                <rect x={x + 9} y={y + 12} width="36" height="54" rx="6" fill="#F4F4F5" />
                <circle cx={x + 27} cy={y + 74} r="3" fill="#18181B" />
              </g>
            ))}
          </svg>
          <span className="inline-flex items-center gap-1.5 text-center font-mono text-mono-sm text-on-surface-variant" role="status">
            <span
              aria-hidden
              className={`h-2 w-2 rounded-full ${health.isSuccess ? 'bg-status-connected' : 'bg-status-idle'}`}
            />
            {backendCaption}
          </span>
        </section>
      </div>

      {/* How it works — real flow, no invented capabilities */}
      <section aria-label="How QUBRO works" className="grid grid-cols-1 gap-gutter-md md:grid-cols-3">
        {(
          [
            ['upload_file', 'Upload a GLB model', 'Big files are best — the larger and more detailed your model, the more QUBRO shines. Binary glTF, validated and parsed locally in your browser (up to 50 MB).'],
            ['qr_code_2', 'Connect devices by QR', 'Phones join the session from their browser — no install, consent first, disconnect anytime.'],
            ['memory', 'Distribute the workload', 'Vertex-transformation batches run in Web Workers; every result is checksum-verified before reassembly.'],
          ] as Array<[string, string, string]>
        ).map(([icon, title, body]) => (
          <article key={title} className="flex flex-col gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container p-gutter-md">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-container-low text-on-surface">
              <Icon name={icon} className="text-[20px]" />
            </span>
            <h2 className="font-title text-title-sm text-on-surface">{title}</h2>
            <p className="font-body text-body-sm text-on-surface-variant">{body}</p>
          </article>
        ))}
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container px-gutter-lg py-gutter-md">
        <span className="font-mono text-mono-sm text-on-surface-variant">Socket.IO · Web Workers · Three.js</span>
        <div className="flex items-center gap-gutter-md">
          <span className="font-mono text-mono-sm tabular-nums text-on-surface">GLB · Vertex Transform</span>
          <Link to={pairingPath} className="inline-flex items-center gap-1 font-label text-label-md text-on-surface hover:underline">
            Join via QR <Icon name="arrow_forward" className="text-[16px]" />
          </Link>
        </div>
      </footer>
    </div>
  );
}
