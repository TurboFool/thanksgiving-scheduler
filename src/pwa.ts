/**
 * Registers the ThymeLine Service Worker in production builds only.
 * Never forces skipWaiting automatically so live cooking timers are never interrupted mid-cook;
 * instead invokes `onUpdateAvailable` with a callback the user can trigger via the reload toast.
 */
export function registerServiceWorker(
  onUpdateAvailable: (applyUpdate: () => void) => void
): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    return;
  }

  const startRegistration = () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        let refreshing = false;

        const notifyUpdate = (waitingWorker: ServiceWorker) => {
          onUpdateAvailable(() => {
            navigator.serviceWorker.addEventListener(
              'controllerchange',
              () => {
                if (refreshing) return;
                refreshing = true;
                window.location.reload();
              },
              { once: true }
            );
            waitingWorker.postMessage({ type: 'SKIP_WAITING' });
          });
        };

        if (registration.waiting) {
          notifyUpdate(registration.waiting);
        }

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyUpdate(installing);
            }
          });
        });
      })
      .catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
  };

  if (document.readyState === 'complete') {
    startRegistration();
  } else {
    window.addEventListener('load', startRegistration, { once: true });
  }
}
