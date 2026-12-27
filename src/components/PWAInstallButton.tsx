import { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  nomApp?: string;
  variante?: 'header' | 'connexion';
}

export default function PWAInstallButton({
  nomApp = 'Ma Boutique',
  variante = 'header',
}: PWAInstallButtonProps) {
  const { peutInstaller, estInstalle, plateforme, installer } = usePWAInstall();
  const [aideOuverte, setAideOuverte] = useState(false);

  if (estInstalle) {
    return null;
  }

  const nomPropre = nomApp.trim() || 'Ma Boutique';

  const gererClic = async () => {
    if (peutInstaller) {
      await installer();
      return;
    }
    setAideOuverte(true);
  };

  const libelleGuide =
    plateforme === 'ios'
      ? `Installer ${nomPropre} sur iPhone / iPad`
      : plateforme === 'android'
        ? `Installer ${nomPropre} sur Android`
        : `Installer ${nomPropre} sur cet ordinateur`;

  const bouton =
    variante === 'connexion' ? (
      <button
        type="button"
        onClick={() => void gererClic()}
        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-cyan-300/40 bg-white/10 px-3 text-xs font-semibold text-blue-50 transition-colors hover:bg-white/20"
      >
        <Download className="h-4 w-4 text-cyan-200" />
        <span>
          {peutInstaller
            ? "Installer l'application maintenant"
            : plateforme === 'ios'
              ? "Installer l'application (iPhone / iPad)"
              : "Installer l'application sur cet appareil"}
        </span>
      </button>
    ) : (
      <button
        type="button"
        onClick={() => void gererClic()}
        className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap sm:px-3 ${
          peutInstaller
            ? 'bg-blue-700 text-white hover:bg-blue-800'
            : 'border border-blue-200 bg-blue-50 text-[#0A3072] hover:bg-blue-100 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/50'
        }`}
        title={`Installer ${nomPropre} depuis le navigateur`}
      >
        <Download className="h-3.5 w-3.5" />
        <span className="sm:hidden">Installer</span>
        <span className="hidden sm:inline">Installer l&apos;app</span>
      </button>
    );

  return (
    <>
      {bouton}

      {aideOuverte && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-slate-900/60 p-4 backdrop-blur-sm dark:bg-slate-950/80"
          onClick={() => setAideOuverte(false)}
        >
          <div
            className="pb-safe max-h-[90dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0A3072]/10 text-[#0A3072] dark:bg-blue-950 dark:text-blue-400">
                  <Smartphone className="h-4 w-4" />
                </span>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {libelleGuide}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAideOuverte(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {plateforme === 'ios' ? (
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <li>
                  Ouvrez ce lien dans <strong>Safari</strong> puis appuyez sur{' '}
                  <strong>Partager</strong> (carré avec flèche vers le haut).
                </li>
                <li>
                  Faites défiler et appuyez sur <strong>Sur l&apos;écran d&apos;accueil</strong>.
                </li>
                <li>
                  Appuyez sur <strong>Ajouter</strong> : l&apos;icône apparaîtra sur votre écran et
                  ouvrira directement votre boutique.
                </li>
              </ol>
            ) : plateforme === 'android' ? (
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <li>
                  Ouvrez ce lien dans <strong>Chrome</strong> ou <strong>Edge</strong>.
                </li>
                <li>
                  Appuyez sur le menu <strong>⋮</strong> en haut à droite du navigateur.
                </li>
                <li>
                  Choisissez <strong>Installer l&apos;application</strong> ou{' '}
                  <strong>Ajouter à l&apos;écran d&apos;accueil</strong>.
                </li>
              </ol>
            ) : (
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <li>
                  Utilisez <strong>Google Chrome</strong> ou <strong>Microsoft Edge</strong>.
                </li>
                <li>
                  Cliquez sur l&apos;icône d&apos;installation dans la barre d&apos;adresse (à
                  droite) ou sur le menu <strong>⋮</strong>.
                </li>
                <li>
                  Cliquez sur <strong>Installer</strong> pour ouvrir la boutique dans sa propre
                  fenêtre comme un logiciel.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setAideOuverte(false)}
              className="mt-4 h-9 w-full rounded-lg bg-[#0A3072] px-3.5 text-xs font-semibold text-white hover:bg-blue-900 sm:text-sm"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
}
