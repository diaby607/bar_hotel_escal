import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Delete, Loader2, Lock, LogIn } from 'lucide-react';
import PWAInstallButton from '../components/PWAInstallButton';
import { creerEtatClicsSecret, enregistrerClicSecret } from '../services/tapSecret';
import { ParametresBoutique } from '../types';

interface ConnexionPageProps {
  parametres: ParametresBoutique;
  onConnexion: (pin: string) => boolean | Promise<boolean>;
  onConnexionGoogle?: () => void | Promise<void>;
  onAccesSecretSuperAdmin?: () => void;
  googleEnCours?: boolean;
  besoinConnexionGoogle?: boolean;
  googleErreur?: string;
  infoPremiereConnexion?: boolean;
  clavierDesactive?: boolean;
}

const LONGUEUR_PIN = 4;
const TOUCHES_CLAVIER = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

function estNavigateurIntegre(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /WhatsApp|FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|TikTok|BytedanceWebview|; wv\)/i.test(
    ua
  );
}

/**
 * Illustration vectorielle 3D lumineuse du chariot bleu néon avec sac orange sur socle.
 */
function ChariotNeon3D({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 260 250"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="pedestalGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.85" />
          <stop offset="55%" stopColor="#2563EB" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#041538" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="bagOrange" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFB020" />
          <stop offset="55%" stopColor="#FF7A00" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
        <linearGradient id="cartBlue" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#93E5FF" />
          <stop offset="45%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <filter id="neonGlow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <ellipse cx="130" cy="206" rx="108" ry="30" fill="url(#pedestalGlow)" />
      <ellipse cx="130" cy="198" rx="84" ry="20" fill="#07225A" stroke="#38BDF8" strokeWidth="2.5" />
      <ellipse cx="130" cy="192" rx="84" ry="18" fill="#0B3280" stroke="#7DD3FC" strokeWidth="2" />
      <ellipse cx="130" cy="190" rx="68" ry="12" fill="#072154" stroke="#38BDF8" strokeOpacity="0.7" strokeWidth="1.5" />

      <g filter="url(#neonGlow)">
        <path
          d="M116 74 C116 55, 146 55, 146 74"
          stroke="#FDE047"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <polygon points="103,75 162,75 156,144 98,144" rx="6" fill="url(#bagOrange)" />
        <polygon points="162,75 174,84 166,144 156,144" fill="#C2410C" opacity="0.9" />
        <path
          d="M123 76 C123 60, 150 60, 150 76"
          stroke="#FDBA74"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </g>

      <g filter="url(#neonGlow)">
        <path
          d="M42 82 L68 82 L88 152 L176 152"
          stroke="url(#cartBlue)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M36 82 L54 82" stroke="#E0F2FE" strokeWidth="7" strokeLinecap="round" />
        <path
          d="M74 96 L192 96 L176 152 L88 152 Z"
          fill="#1E40AF"
          fillOpacity="0.35"
          stroke="url(#cartBlue)"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        <line x1="80" y1="115" x2="186" y2="115" stroke="#7DD3FC" strokeWidth="3" strokeOpacity="0.85" />
        <line x1="84" y1="133" x2="181" y2="133" stroke="#7DD3FC" strokeWidth="3" strokeOpacity="0.85" />
        <line x1="102" y1="96" x2="108" y2="152" stroke="#7DD3FC" strokeWidth="3" strokeOpacity="0.85" />
        <line x1="130" y1="96" x2="132" y2="152" stroke="#7DD3FC" strokeWidth="3" strokeOpacity="0.85" />
        <line x1="158" y1="96" x2="155" y2="152" stroke="#7DD3FC" strokeWidth="3" strokeOpacity="0.85" />
        <path
          d="M88 152 L78 171 L172 171"
          stroke="url(#cartBlue)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="96" cy="183" r="10" fill="#07225A" stroke="#7DD3FC" strokeWidth="4" />
        <circle cx="96" cy="183" r="3.5" fill="#E0F2FE" />
        <circle cx="160" cy="183" r="10" fill="#07225A" stroke="#7DD3FC" strokeWidth="4" />
        <circle cx="160" cy="183" r="3.5" fill="#E0F2FE" />
      </g>
    </svg>
  );
}

export default function ConnexionPage({
  parametres,
  onConnexion,
  onConnexionGoogle,
  onAccesSecretSuperAdmin,
  googleEnCours = false,
  besoinConnexionGoogle = false,
  googleErreur = '',
  infoPremiereConnexion = false,
  clavierDesactive = false,
}: ConnexionPageProps) {
  const [pin, setPin] = useState('');
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [secousse, setSecousse] = useState(false);
  const [lienCopie, setLienCopie] = useState(false);
  const soumissionEnCoursRef = useRef(false);
  const clicsLogoRef = useRef(creerEtatClicsSecret());
  const timerResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timerCopieRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dansNavigateurIntegre = useMemo(() => estNavigateurIntegre(), []);

  const gererClicLogo = useCallback(() => {
    if (!onAccesSecretSuperAdmin) return;
    const { etatSuivant, declenche } = enregistrerClicSecret(clicsLogoRef.current, Date.now());
    clicsLogoRef.current = etatSuivant;
    if (declenche) {
      onAccesSecretSuperAdmin();
    }
  }, [onAccesSecretSuperAdmin]);

  useEffect(() => {
    return () => {
      if (timerResetRef.current) clearTimeout(timerResetRef.current);
      if (timerCopieRef.current) clearTimeout(timerCopieRef.current);
    };
  }, []);

  const copierLienBoutique = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    let reussi = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        reussi = true;
      }
    } catch {
      reussi = false;
    }
    if (!reussi) {
      try {
        const input = document.createElement('textarea');
        input.value = url;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        reussi = document.execCommand('copy');
        document.body.removeChild(input);
      } catch {
        reussi = false;
      }
    }
    if (reussi) {
      setLienCopie(true);
      if (timerCopieRef.current) clearTimeout(timerCopieRef.current);
      timerCopieRef.current = setTimeout(() => setLienCopie(false), 2500);
    }
  }, []);

  const verifierPin = useCallback(
    async (valeur: string) => {
      if (valeur.length !== LONGUEUR_PIN || soumissionEnCoursRef.current) return;
      soumissionEnCoursRef.current = true;
      setEnCours(true);
      setErreur('');
      try {
        const ok = await onConnexion(valeur);
        if (!ok) {
          setErreur('Code PIN incorrect.');
          setSecousse(true);
          if (timerResetRef.current) clearTimeout(timerResetRef.current);
          timerResetRef.current = setTimeout(() => {
            setPin('');
            setSecousse(false);
          }, 420);
        }
      } finally {
        soumissionEnCoursRef.current = false;
        setEnCours(false);
      }
    },
    [onConnexion]
  );

  const ajouterChiffre = useCallback(
    (chiffre: string) => {
      if (enCours || soumissionEnCoursRef.current) return;
      setErreur('');
      setPin((prev) => {
        if (prev.length >= LONGUEUR_PIN) return prev;
        const suivant = prev + chiffre;
        if (suivant.length === LONGUEUR_PIN) {
          void verifierPin(suivant);
        }
        return suivant;
      });
    },
    [enCours, verifierPin]
  );

  const effacerDernier = useCallback(() => {
    if (enCours || soumissionEnCoursRef.current) return;
    setErreur('');
    setPin((prev) => prev.slice(0, -1));
  }, [enCours]);

  const toutEffacer = useCallback(() => {
    if (enCours || soumissionEnCoursRef.current) return;
    setErreur('');
    setPin('');
  }, [enCours]);

  useEffect(() => {
    if (clavierDesactive) return;
    const gererTouche = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const cible = e.target as HTMLElement | null;
      if (cible && (cible.tagName === 'INPUT' || cible.tagName === 'TEXTAREA')) return;

      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        ajouterChiffre(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        effacerDernier();
      } else if (e.key === 'Escape' || e.key === 'Delete') {
        e.preventDefault();
        toutEffacer();
      } else if (e.key === 'Enter' && pin.length === LONGUEUR_PIN) {
        e.preventDefault();
        void verifierPin(pin);
      }
    };

    window.addEventListener('keydown', gererTouche);
    return () => window.removeEventListener('keydown', gererTouche);
  }, [ajouterChiffre, clavierDesactive, effacerDernier, pin, toutEffacer, verifierPin]);

  const nomBoutique = parametres.nomBoutique?.trim() || 'Ma Boutique';
  const indexTiret = nomBoutique.indexOf('-');
  const indexEspace = nomBoutique.indexOf(' ');
  const indexCoupe = indexTiret > 0 ? indexTiret : indexEspace;
  const titreDebut = indexCoupe > 0 ? nomBoutique.slice(0, indexCoupe) : nomBoutique;
  const titreFin = indexCoupe > 0 ? nomBoutique.slice(indexCoupe) : '';

  return (
    <div className="pt-safe pb-safe relative flex min-h-[100dvh] items-center justify-center overflow-x-clip overflow-y-auto bg-[#020E2E] p-4 sm:p-6">
      {/* Arrière-plan futuriste bleu & courbes orange */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, #0B3A9E 0%, #051D5C 48%, #020B26 100%)',
        }}
      >
        <svg
          viewBox="0 0 600 420"
          className="absolute -left-20 -top-16 h-[300px] w-[420px] sm:h-[420px] sm:w-[580px]"
          fill="none"
        >
          <defs>
            <linearGradient id="topBlueWave" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1D4ED8" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#021038" stopOpacity="0.1" />
            </linearGradient>
            <linearGradient id="topOrangeWave" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFB020" />
              <stop offset="100%" stopColor="#EA580C" />
            </linearGradient>
          </defs>
          <path d="M0 0 H460 C380 120 230 220 0 265 Z" fill="url(#topBlueWave)" />
          <path d="M0 0 H220 C175 78 96 142 0 170 Z" fill="url(#topOrangeWave)" />
          <path
            d="M0 245 C195 205 335 110 425 0"
            stroke="#38BDF8"
            strokeOpacity="0.45"
            strokeWidth="2.5"
          />
        </svg>

        <svg
          viewBox="0 0 600 420"
          className="absolute -bottom-16 -right-20 h-[280px] w-[400px] sm:h-[420px] sm:w-[580px]"
          fill="none"
        >
          <defs>
            <linearGradient id="botBlueWave" x1="1" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#1E40AF" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#031342" stopOpacity="0.05" />
            </linearGradient>
            <linearGradient id="botOrangeWave" x1="1" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#FF9E1B" />
              <stop offset="100%" stopColor="#EA580C" />
            </linearGradient>
          </defs>
          <path d="M600 420 H140 C225 275 375 180 600 135 Z" fill="url(#botBlueWave)" />
          <path d="M600 420 H340 C405 315 485 245 600 220 Z" fill="url(#botOrangeWave)" />
          <path
            d="M175 420 C265 290 405 190 600 148"
            stroke="#38BDF8"
            strokeOpacity="0.4"
            strokeWidth="2.5"
          />
        </svg>

        <div className="absolute -right-24 top-1/4 hidden h-[520px] w-[260px] rounded-full bg-blue-500/10 blur-3xl lg:block" />
        <div className="absolute bottom-14 left-[4%] hidden opacity-45 blur-[5px] lg:block">
          <ChariotNeon3D className="h-56 w-56" />
        </div>
      </div>

      {/* Carte centrale glassmorphisme avec bordure cyan lumineuse */}
      <div className="relative z-10 w-full max-w-[740px] rounded-[28px] border border-cyan-300/60 bg-[#051B52] bg-gradient-to-br from-[#07266B]/75 via-[#051B52]/80 to-[#03123A]/85 px-6 py-7 shadow-[0_0_45px_rgba(34,211,238,0.28),inset_0_0_28px_rgba(59,130,246,0.25)] backdrop-blur-xl sm:px-10 sm:py-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-cyan-200/90 to-transparent"
        />

        {/* En-tête de marque */}
        <div className="mb-6 text-center">
          <button
            type="button"
            onClick={gererClicLogo}
            onContextMenu={(e) => e.preventDefault()}
            aria-label={`Logo ${nomBoutique}`}
            className="mx-auto mb-2 block touch-manipulation select-none rounded-2xl p-1.5 transition-transform active:scale-95 focus:outline-none md:hidden"
          >
            <img
              src={parametres.logoDataUrl || '/pwa-192x192.png'}
              alt=""
              draggable={false}
              referrerPolicy="no-referrer"
              className="pointer-events-none h-16 w-16 select-none rounded-2xl border border-cyan-300/40 object-cover shadow-[0_8px_24px_rgba(37,99,235,0.45)]"
            />
          </button>
          <h1
            onClick={gererClicLogo}
            onContextMenu={(e) => e.preventDefault()}
            className="inline-block touch-manipulation select-none text-3xl font-extrabold tracking-tight text-white sm:text-4xl"
          >
            <span>{titreDebut}</span>
            {titreFin && <span className="text-[#FF951C]">{titreFin}</span>}
          </h1>

          <div className="mx-auto mt-1.5 flex max-w-md items-center gap-3">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent to-blue-200/60" />
            <p className="text-xs font-medium tracking-wide text-blue-100/95 sm:text-sm">
              {parametres.sousTitre}
            </p>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent to-blue-200/60" />
          </div>
        </div>

        {/* Corps 2 colonnes (Logo officiel à gauche sur tablette/desktop + Clavier PIN à droite) */}
        <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-[215px_1fr] md:gap-8">
          <div className="hidden items-center justify-center md:flex">
            <button
              type="button"
              onClick={gererClicLogo}
              onContextMenu={(e) => e.preventDefault()}
              aria-label={`Logo ${nomBoutique}`}
              className="touch-manipulation select-none rounded-3xl transition-transform active:scale-95 focus:outline-none"
            >
              <img
                src={parametres.logoDataUrl || '/pwa-512x512.png'}
                alt=""
                draggable={false}
                referrerPolicy="no-referrer"
                className="pointer-events-none h-44 w-44 select-none rounded-3xl border border-cyan-300/45 object-cover shadow-[0_14px_34px_rgba(37,99,235,0.5)]"
              />
            </button>
          </div>

          <div className="mx-auto w-full max-w-[300px] space-y-4">
            <div className="text-center">
              <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
                <Lock className="h-4 w-4 text-[#FF951C]" />
                <span>Code PIN à 4 chiffres</span>
              </div>

              {/* Indicateurs des 4 chiffres */}
              <div
                className={`mt-4 flex items-center justify-center gap-4 transition-transform ${
                  secousse ? 'translate-x-1.5' : ''
                }`}
                aria-label={`${pin.length} chiffres saisis sur ${LONGUEUR_PIN}`}
              >
                {Array.from({ length: LONGUEUR_PIN }).map((_, idx) => {
                  const rempli = idx < pin.length;
                  const enErreur = Boolean(erreur) && rempli;
                  return (
                    <span
                      key={idx}
                      className={`h-4 w-4 rounded-full border-2 transition-all duration-150 ${
                        enErreur
                          ? 'scale-110 border-red-300 bg-red-400 shadow-[0_0_12px_rgba(248,113,113,0.85)]'
                          : rempli
                            ? 'scale-110 border-cyan-200 bg-[#FF951C] shadow-[0_0_14px_rgba(255,149,28,0.85)]'
                            : 'border-cyan-300/60 bg-[#1B3E8C]/50'
                      }`}
                    />
                  );
                })}
              </div>

              <div className="mt-2.5 flex min-h-[20px] items-center justify-center">
                {enCours ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-200">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Vérification...
                  </span>
                ) : googleErreur || erreur ? (
                  <span role="alert" className="text-center text-xs font-semibold text-red-200">
                    {googleErreur || erreur}
                  </span>
                ) : (
                  <span className="text-xs text-blue-200/80">
                    Composez votre code d&apos;accès
                  </span>
                )}
              </div>
            </div>

            {/* Pavé numérique tactile */}
            <div className="grid grid-cols-3 gap-2.5" role="group" aria-label="Pavé numérique PIN">
              {TOUCHES_CLAVIER.map((chiffre) => (
                <button
                  key={chiffre}
                  type="button"
                  disabled={enCours}
                  onClick={() => ajouterChiffre(chiffre)}
                  className="flex h-14 items-center justify-center rounded-2xl border border-blue-300/35 bg-[#1B3E8C]/65 text-xl font-bold text-white shadow-sm transition-all hover:border-cyan-300/70 hover:bg-[#234DA8]/85 active:scale-95 disabled:opacity-60"
                >
                  {chiffre}
                </button>
              ))}

              <button
                type="button"
                disabled={enCours || pin.length === 0}
                onClick={toutEffacer}
                className="flex h-14 items-center justify-center rounded-2xl border border-blue-300/25 bg-[#0F2C6B]/60 text-xs font-bold tracking-wide text-blue-100 transition-all hover:border-cyan-300/60 hover:bg-[#1B3E8C]/80 active:scale-95 disabled:opacity-40"
                aria-label="Tout effacer"
              >
                EFFACER
              </button>

              <button
                type="button"
                disabled={enCours}
                onClick={() => ajouterChiffre('0')}
                className="flex h-14 items-center justify-center rounded-2xl border border-blue-300/35 bg-[#1B3E8C]/65 text-xl font-bold text-white shadow-sm transition-all hover:border-cyan-300/70 hover:bg-[#234DA8]/85 active:scale-95 disabled:opacity-60"
              >
                0
              </button>

              <button
                type="button"
                disabled={enCours || pin.length === 0}
                onClick={effacerDernier}
                className="flex h-14 items-center justify-center rounded-2xl border border-blue-300/25 bg-[#0F2C6B]/60 text-blue-100 transition-all hover:border-cyan-300/60 hover:bg-[#1B3E8C]/80 active:scale-95 disabled:opacity-40"
                aria-label="Supprimer le dernier chiffre"
              >
                <Delete className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2 pt-1">
              {onConnexionGoogle && (besoinConnexionGoogle || Boolean(googleErreur)) && (
                <button
                  type="button"
                  disabled={googleEnCours}
                  onClick={() => void onConnexionGoogle()}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-cyan-200/70 bg-white px-4 text-sm font-bold text-[#0A3072] shadow-md transition-all hover:bg-blue-50 active:scale-[0.99] disabled:opacity-70"
                >
                  {googleEnCours ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <LogIn className="h-4 w-4" />
                  )}
                  <span>{googleEnCours ? 'Connexion...' : 'Connecter Google'}</span>
                </button>
              )}
              {(dansNavigateurIntegre ||
                googleErreur.toLowerCase().includes('chrome ou safari')) && (
                <button
                  type="button"
                  onClick={() => void copierLienBoutique()}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-cyan-300/50 bg-[#0F2C6B]/85 px-4 text-xs font-semibold text-cyan-100 transition-all hover:border-cyan-200 hover:bg-[#1B3E8C] active:scale-[0.99]"
                >
                  {lienCopie ? (
                    <Check className="h-4 w-4 text-emerald-300" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>
                    {lienCopie
                      ? 'Lien copié — collez-le dans Chrome ou Safari'
                      : 'Copier le lien pour Chrome / Safari'}
                  </span>
                </button>
              )}
              <PWAInstallButton variante="connexion" nomApp={nomBoutique} />
              {infoPremiereConnexion && (
                <p className="text-center text-[11px] leading-snug text-blue-100/80">
                  {dansNavigateurIntegre
                    ? 'Navigateur intégré détecté (ex. WhatsApp) : ouvrez ce lien dans Chrome ou Safari puis appuyez sur « Connecter Google ».'
                    : 'Première ouverture sur ce téléphone : connectez une seule fois le compte Google autorisé de la boutique.'}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
