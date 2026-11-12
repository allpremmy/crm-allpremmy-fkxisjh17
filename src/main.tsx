/* Main entry point for the application - renders the root React component */
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './main.css'

// @skip-protected: Do not remove. Required for React rendering.
try {
  createRoot(document.getElementById('root')!).render(<App />)
} catch (e) {
  const pre = document.createElement('pre')
  pre.style.cssText = 'padding:16px;color:#b91c1c;font:12px monospace;white-space:pre-wrap'
  pre.textContent = 'Falha ao iniciar: ' + (e instanceof Error ? e.message : String(e))
  document.body.appendChild(pre)
}
