import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { AppRouter } from './app/router';
import { useSocketFeed } from './hooks/useSocket';
import { api, ApiError } from './services/api';
import { useQubro } from './store/qubro';
import './styles/index.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5000, retry: 1 } },
});

function Root() {
  const session = useQubro((s) => s.session);
  const sessionId = useQubro((s) => s.sessionId);
  const hostToken = useQubro((s) => s.hostToken);
  const joinToken = useQubro((s) => s.joinToken);
  const setSession = useQubro((s) => s.setSession);
  const setNodes = useQubro((s) => s.setNodes);
  const setTasks = useQubro((s) => s.setTasks);
  const activeSessionId = session?.id ?? sessionId;
  const tokens = { hostToken: hostToken ?? undefined, joinToken: joinToken ?? undefined };

  // Restore the host session after reload from tab-scoped stored tokens.
  // The QR joinUrl is restored with the tokens; session/nodes/tasks are
  // re-read from the backend rather than presented from stale memory.
  const restored = useQuery({
    queryKey: ['session', activeSessionId],
    queryFn: () => api.getSession(activeSessionId!, tokens),
    enabled: Boolean(activeSessionId && hostToken && !session),
    retry: false,
  });
  useEffect(() => {
    if (restored.data) setSession(restored.data);
    if (restored.error instanceof ApiError && [401, 403, 404, 410].includes(restored.error.status)) {
      setSession(null, null, null, null);
    }
  }, [restored.data, restored.error, setSession]);

  // Keep Dashboard/Landing device and task counts fresh even when the
  // Session page is not mounted. Socket events update immediately; this
  // polling is the reconciliation path after reload/reconnect.
  const nodesQuery = useQuery({
    queryKey: ['nodes', activeSessionId],
    queryFn: () => api.getNodes(activeSessionId!, tokens),
    enabled: Boolean(activeSessionId && hostToken && session),
    refetchInterval: 5000,
    retry: 1,
  });
  const tasksQuery = useQuery({
    queryKey: ['tasks', activeSessionId],
    queryFn: () => api.getTasks(activeSessionId!, tokens),
    enabled: Boolean(activeSessionId && hostToken && session),
    refetchInterval: 3000,
    retry: 1,
  });
  useEffect(() => {
    if (nodesQuery.data) setNodes(nodesQuery.data);
  }, [nodesQuery.data, setNodes]);
  useEffect(() => {
    if (tasksQuery.data) setTasks(tasksQuery.data);
  }, [tasksQuery.data, setTasks]);

  useSocketFeed(session && hostToken ? { hostToken, sessionId: session.id } : undefined);
  return <AppRouter />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <Root />
    </QueryClientProvider>
  </React.StrictMode>,
);
