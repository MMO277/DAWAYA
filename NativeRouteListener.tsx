import { useEffect } from 'react';
import { consumeNativeRoute } from './savedMedicines';

/**
 * Opens the medicine page when a reminder notification is tapped in the installed app.
 * The native side keeps the route until the page asks for it, which covers both a cold start
 * and an app that was already open. Renders nothing; does nothing outside the app.
 */
export default function NativeRouteListener() {
  useEffect(() => {
    const go = () => {
      const route = consumeNativeRoute();
      if (route) window.location.hash = `#${route}`;
    };
    go();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__onAndroidRoute = go;
    const onVisible = () => {
      if (document.visibilityState === 'visible') go();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (window as any).__onAndroidRoute;
    };
  }, []);
  return null;
}
