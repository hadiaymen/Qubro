import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppRouter } from './app/router';
import { useSocketFeed } from './hooks/useSocket';
import { useQubro } from './store/qubro';
import './styles/index.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5000, retry: 1 } },
});

function Root() {
  // The socket connects only when a page supplies auth (host session or node
  // join); the gateway rejects unauthenticated connections.
  const session = useQubro((s) => s.session);
  const hostToken = useQubro((s) => s.hostToken);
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
