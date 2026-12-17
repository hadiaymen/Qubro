import { lazy, Suspense } from 'react';
import { createBrowserRouter, Link, RouterProvider } from 'react-router-dom';
import { AppShell, EmptyState } from '../components/common/AppShell';
import { Button } from '../components/ui/button';
import { LandingPage } from '../pages/LandingPage';

const DashboardPage = lazy(() => import('../pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ModelPage = lazy(() => import('../pages/ModelPage').then((m) => ({ default: m.ModelPage })));
const SessionPage = lazy(() => import('../pages/SessionPage').then((m) => ({ default: m.SessionPage })));
const JoinPage = lazy(() => import('../pages/JoinPage').then((m) => ({ default: m.JoinPage })));
const SettingsPage = lazy(() => import('../pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

/**
 * Unknown routes (including /join without a token) land here inside the
 * binding shell instead of rendering an empty frame. Exported for tests.
 */
export function NotFoundPage() {
  return (
    <EmptyState
      icon="cancel"
      title="Page not found"
      body="This QUBRO route does not exist. Join links must include the full QR token; session links must include the session id."
      action={
        <>
          <Button asChild><Link to="/dashboard">Open dashboard</Link></Button>
          <Button variant="outline" asChild><Link to="/">Back to landing</Link></Button>
        </>
      }
    />
  );
}

function Fallback() {
  return <p className="py-gutter-lg text-center font-body text-body-sm text-on-surface-variant">Loading…</p>;
}

export const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <LandingPage /> },
      { path: '/dashboard', element: <Suspense fallback={<Fallback />}><DashboardPage /></Suspense> },
      { path: '/dashboard/model', element: <Suspense fallback={<Fallback />}><ModelPage /></Suspense> },
      { path: '/dashboard/session/:id', element: <Suspense fallback={<Fallback />}><SessionPage /></Suspense> },
      { path: '/settings', element: <Suspense fallback={<Fallback />}><SettingsPage /></Suspense> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  // Mobile node route intentionally outside the desktop shell.
  { path: '/join/:token', element: <Suspense fallback={<Fallback />}><JoinPage /></Suspense> },
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
