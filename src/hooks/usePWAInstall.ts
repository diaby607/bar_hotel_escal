import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type PlateformeApp = 'ios' | 'android' | 'desktop';

// Capture l'événement dès le chargement du module pour ne jamais le manquer avant le montage React.
let evenementInstallGlobal: BeforeInstallPromptEvent | null = null;
const abonnesInstall = new Set<(ev: BeforeInstallPromptEvent | null) => void>();

function notifierAbonnes() {
  for (const fn of abonnesInstall) {
    fn(evenementInstallGlobal);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    evenementInstallGlobal = e as BeforeInstallPromptEvent;
    notifierAbonnes();
  });
  window.addEventListener('appinstalled', () => {
    evenementInstallGlobal = null;
    notifierAbonnes();
  });
}

function detecterModeAutonome(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function detecterPlateforme(): PlateformeApp {
  if (typeof window === 'undefined') return 'desktop';
  const ua = window.navigator.userAgent.toLowerCase();
  const isIPadOS =
    window.navigator.platform === 'MacIntel' &&
    typeof window.navigator.maxTouchPoints === 'number' &&
    window.navigator.maxTouchPoints > 1;
  if (/iphone|ipad|ipod/.test(ua) || isIPadOS) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'desktop';
}

/**
 * Hook robuste pour installer l'application directement depuis le navigateur (PWA).
 */
export function usePWAInstall() {
  const [evenementInstall, setEvenementInstall] = useState<BeforeInstallPromptEvent | null>(
    evenementInstallGlobal
  );
  const [estInstalle, setEstInstalle] = useState<boolean>(detecterModeAutonome);
  const [plateforme] = useState<PlateformeApp>(detecterPlateforme);

  useEffect(() => {
    setEstInstalle(detecterModeAutonome());
    setEvenementInstall(evenementInstallGlobal);

    const majEvenement = (ev: BeforeInstallPromptEvent | null) => {
      setEvenementInstall(ev);
    };
    abonnesInstall.add(majEvenement);

    const mq = window.matchMedia('(display-mode: standalone)');
    const gererChangementMode = (e: MediaQueryListEvent) => {
      setEstInstalle(
        e.matches || (window.navigator as unknown as { standalone?: boolean }).standalone === true
      );
    };
    const gererApresInstall = () => {
      setEstInstalle(true);
      evenementInstallGlobal = null;
      setEvenementInstall(null);
    };

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', gererChangementMode);
    }
    window.addEventListener('appinstalled', gererApresInstall);

    return () => {
      abonnesInstall.delete(majEvenement);
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', gererChangementMode);
      }
      window.removeEventListener('appinstalled', gererApresInstall);
    };
  }, []);

  const installer = async (): Promise<boolean> => {
    const promptEvent = evenementInstall ?? evenementInstallGlobal;
    if (!promptEvent) return false;
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        setEstInstalle(true);
        evenementInstallGlobal = null;
        setEvenementInstall(null);
        return true;
      }
    } catch {
      evenementInstallGlobal = null;
      setEvenementInstall(null);
    }
    return false;
  };

  return {
    peutInstaller: !!evenementInstall,
    estInstalle,
    estIOS: plateforme === 'ios',
    plateforme,
    installer,
  };
}
