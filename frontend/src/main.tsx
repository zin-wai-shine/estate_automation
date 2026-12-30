import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installCloudInsiteBridge } from './services/cloudInsiteBridge'
import { installRemoteFetchInterceptor } from './services/apiClient'
import { syncAIModelsConfigFromServer } from './features/ai-models/aiModelStorage'

installRemoteFetchInterceptor();
installCloudInsiteBridge();
void syncAIModelsConfigFromServer();

// Clean up one-time cache-bust query param after stale-chunk recovery reload
try {
  const currentUrl = new URL(window.location.href);
  if (currentUrl.searchParams.has('_cb')) {
    currentUrl.searchParams.delete('_cb');
    window.history.replaceState({}, '', currentUrl.pathname + currentUrl.search + currentUrl.hash);
  }
} catch {}

// Recover automatically when Vite preload fails after a VPS container rebuild
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const now = Date.now();
    const last = Number(sessionStorage.getItem('ea_chunk_reload_ts') || '0');
    if (!last || now - last > 15000) {
      sessionStorage.setItem('ea_chunk_reload_ts', String(now));
      const url = new URL(window.location.href);
      url.searchParams.set('_cb', String(now));
      window.location.replace(url.toString());
    }
  } catch {
    window.location.reload();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
