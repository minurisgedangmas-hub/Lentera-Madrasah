import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (!import.meta.env.PROD) {
    // In dev/preview, remove stale Vite/Workbox SWs and register lightweight notification SW directly
    navigator.serviceWorker
      .getRegistrations()
      .then(async (registrations) => {
        let hasNotifSw = false;
        for (const reg of registrations) {
          const scriptUrl =
            reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
          if (scriptUrl.includes('sw-notifications.js')) {
            hasNotifSw = true;
            void reg.update().catch(() => {});
          } else if (scriptUrl.includes('dev-sw.js') || scriptUrl.endsWith('/sw.js')) {
            await reg.unregister().catch(() => {});
          }
        }
        if (!hasNotifSw) {
          await navigator.serviceWorker
            .register('/sw-notifications.js', {scope: '/'})
            .catch(() => {});
        }
      })
      .catch(() => {
        // Ignore cleanup errors
      });
  } else {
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
