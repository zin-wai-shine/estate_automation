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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
