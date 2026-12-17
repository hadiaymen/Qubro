/** Public env (Vite). Defaults point at the local backend on :4000. */
export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:4000';
export const WS_URL: string = (import.meta.env.VITE_WS_URL as string | undefined) ?? API_URL;
export const FRONTEND_ORIGIN: string =
  typeof window !== 'undefined' ? window.location.origin : 'https://qubro.vercel.app';
