// src/main.jsx
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { ToastProvider } from './ui/overlays'
import ErrorBoundary from './components/ErrorBoundary'

// Self-hosted design fonts. Same families and weights the store app loads and
// tokens.css declares; the admin had no font loading at all before this, so it
// rendered in the browser default.
import '@fontsource/bricolage-grotesque/600.css'
import '@fontsource/bricolage-grotesque/700.css'
import '@fontsource/manrope/400.css'
import '@fontsource/manrope/500.css'
import '@fontsource/manrope/600.css'
import '@fontsource/manrope/700.css'
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/500.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'

// Layer order matters: tokens -> base -> components. components.css must come
// last so a .pa-* rule wins against an equal-specificity base rule.
import './tokens.css'
import './styles/components.css'
import './index.css'

// ToastProvider must be ABOVE <App>. useToast() falls back to a no-op stub when
// there is no provider, so without this every confirmation in the panel -
// "Product saved", "Order cancelled", the count of fields blocking a save, a
// failed stock edit - was silently dropped on the floor.
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>  {/* MUST be here */}
      {/* Outside the providers on purpose: a throwing provider is caught too. */}
      <ErrorBoundary>
        <ToastProvider>
          <App />
        </ToastProvider>
      </ErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>
)
