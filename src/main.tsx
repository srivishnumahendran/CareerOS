import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {withBasePath} from './lib/apiPath.ts';

// Temporary-session recovery: when the server reports that this browser's session has ended
// (inactivity expiry, server restart, or an ID from another browser), tell the workflow so it
// can show a clear "start again" message instead of a generic error.
const originalFetch = window.fetch.bind(window);
// API calls are written as "/api/..."; when the app is served below a path (BASE_PATH, e.g. /careeros/)
// they are prefixed here so every call site stays unchanged.
window.fetch = async (...args: Parameters<typeof fetch>) => {
  if (typeof args[0] === 'string') args[0] = withBasePath(args[0], import.meta.env.BASE_URL);
  const response = await originalFetch(...args);
  if (response.status === 410) {
    response.clone().json().then((body) => {
      if (body?.code === 'SESSION_EXPIRED') window.dispatchEvent(new CustomEvent('careeros:session-expired'));
    }).catch(() => undefined);
  }
  return response;
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
