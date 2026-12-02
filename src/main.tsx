import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  // Clean up any stale dev-sw.js registrations (or all SWs in dev mode)
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const reg of registrations) {
        const scriptUrl =
          reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
        if (!import.meta.env.PROD || scriptUrl.includes('dev-sw.js')) {
          void reg.unregister();
        }
      }
    })
    .catch(() => {
      // Ignore cleanup errors
    });

  if (import.meta.env.PROD) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        const safeUpdate = () => {
          void registration.update().catch(() => {
            // Ignore transient SW update errors
          });
        };
        safeUpdate();
        window.addEventListener('focus', safeUpdate);
        window.setInterval(safeUpdate, 60 * 1000);
      },
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
