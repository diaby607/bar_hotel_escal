import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle2, Copy, Delete, Loader2, LogIn, Shield, X } from 'lucide-react';

interface ModalCodeSuperAdminProps {
  ouvert: boolean;
  estSuperAdminCloudConnecte: boolean;
  googleEnCours?: boolean;
  googleErreur?: string;
  onFermer: () => void;
  onVerifierCode: (pin: string) => Promise<boolean>;
  onCodeValide: () => void;
  onConnexionGoogle: () => void | Promise<void>;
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

export default function ModalCodeSuperAdmin({
  ouvert,
  estSuperAdminCloudConnecte,
  googleEnCours = false,
  googleErreur = '',
  onFermer,
  onVerifierCode,
  onCodeValide,
  onConnexionGoogle,
}: ModalCodeSuperAdminProps) {
  const [etape, setEtape] = useState<'pin' | 'google'>('pin');
  const [pin, setPin] = useState('');
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [secousse, setSecousse] = useState(false);
  const [lienCopie, setLienCopie] = useState(false);
  const soumissionRef = useRef(false);
  const timerResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timerCopieRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dansNavigateurIntegre = useMemo(() => estNavigateurIntegre(), []);

  useEffect(() => {
    if (ouvert) {
      setEtape('pin');
      setPin('');
      setErreur('');
      setEnCours(false);
      setSecousse(false);
      setLienCopie(false);
      soumissionRef.current = false;
    }
    return () => {
      if (timerResetRef.current) clearTimeout(timerResetRef.current);
      if (timerCopieRef.current) clearTimeout(timerCopieRef.current);
    };
  }, [ouvert]);

  const copierLienSuperAdmin = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/?mode=super-admin`;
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

  useEffect(() => {
    if (ouvert && etape === 'google' && estSuperAdminCloudConnecte) {
      onCodeValide();
    }
  }, [ouvert, etape, estSuperAdminCloudConnecte, onCodeValide]);

  const verifierPin = useCallback(
    async (valeur: string) => {
      if (valeur.length !== LONGUEUR_PIN || soumissionRef.current) return;
      soumissionRef.current = true;
      setEnCours(true);
      setErreur('');
      try {
        const ok = await onVerifierCode(valeur);
        if (!ok) {
          setErreur('Code Super Admin incorrect.');
          setSecousse(true);
          if (timerResetRef.current) clearTimeout(timerResetRef.current);
          timerResetRef.current = setTimeout(() => {
            setPin('');
            setSecousse(false);
          }, 420);
          return;
        }
        if (estSuperAdminCloudConnecte) {
          onCodeValide();
        } else {
          setEtape('google');
          setPin('');
        }
      } finally {
        soumissionRef.current = false;
        setEnCours(false);
      }
    },
    [estSuperAdminCloudConnecte, onCodeValide, onVerifierCode]
  );

  const ajouterChiffre = useCallback(
    (chiffre: string) => {
      if (etape !== 'pin' || enCours || soumissionRef.current) return;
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
    [enCours, etape, verifierPin]
  );

  const effacerDernier = useCallback(() => {
    if (etape !== 'pin' || enCours || soumissionRef.current) return;
    setErreur('');
    setPin((prev) => prev.slice(0, -1));
  }, [enCours, etape]);

  const toutEffacer = useCallback(() => {
    if (etape !== 'pin' || enCours || soumissionRef.current) return;
    setErreur('');
    setPin('');
  }, [enCours, etape]);

  useEffect(() => {
    if (!ouvert) return;
    const gererTouche = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onFermer();
        return;
      }
      if (etape !== 'pin') return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        ajouterChiffre(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        effacerDernier();
      } else if (e.key === 'Delete') {
        e.preventDefault();
        toutEffacer();
      } else if (e.key === 'Enter' && pin.length === LONGUEUR_PIN) {
        e.preventDefault();
        void verifierPin(pin);
      }
    };
    window.addEventListener('keydown', gererTouche);
    return () => window.removeEventListener('keydown', gererTouche);
  }, [ajouterChiffre, effacerDernier, etape, onFermer, ouvert, pin, toutEffacer, verifierPin]);

  if (!ouvert) return null;

  return (
    <div
      className="pt-safe pb-safe fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#020B26]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titre-modal-super-admin"
      onClick={onFermer}
    >
      <div
        className="relative my-auto max-h-[92dvh] w-full max-w-[360px] overflow-y-auto rounded-[24px] border border-cyan-300/50 bg-[#051B52] bg-gradient-to-br from-[#07266B] via-[#051B52] to-[#03123A] p-6 text-white shadow-[0_0_40px_rgba(34,211,238,0.28)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onFermer}
          aria-label="Fermer"
          className="absolute right-3.5 top-3.5 rounded-lg p-1.5 text-blue-200/80 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-5 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#FF951C]/50 bg-[#FF951C]/15 text-[#FF951C]">
            <Shield className="h-6 w-6" />
          </div>
          <h2 id="titre-modal-super-admin" className="text-lg font-extrabold tracking-tight">
            Accès Super Admin
          </h2>
          <p className="mt-1 text-xs text-blue-100/85">
            {etape === 'pin'
              ? 'Saisissez le code Super Admin à 4 chiffres'
              : 'Code validé — finalisez avec Google'}
          </p>
        </div>

        {etape === 'pin' ? (
          <div className="space-y-4">
            <div
              className={`flex items-center justify-center gap-4 transition-transform ${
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

            <div className="flex min-h-[20px] items-center justify-center">
              {enCours ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-200">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Vérification...
                </span>
              ) : erreur ? (
                <span role="alert" className="text-center text-xs font-semibold text-red-200">
                  {erreur}
                </span>
              ) : (
                <span className="text-[11px] text-blue-200/75">Espace multi-boutiques</span>
              )}
            </div>

            <div
              className="grid grid-cols-3 gap-2.5"
              role="group"
              aria-label="Pavé numérique Super Admin"
            >
              {TOUCHES_CLAVIER.map((chiffre) => (
                <button
                  key={chiffre}
                  type="button"
                  disabled={enCours}
                  onClick={() => ajouterChiffre(chiffre)}
                  className="flex h-13 touch-manipulation select-none items-center justify-center rounded-2xl border border-blue-300/35 bg-[#1B3E8C]/65 text-xl font-bold text-white shadow-sm transition-all hover:border-cyan-300/70 hover:bg-[#234DA8]/85 active:scale-95 disabled:opacity-60"
                >
                  {chiffre}
                </button>
              ))}

              <button
                type="button"
                disabled={enCours || pin.length === 0}
                onClick={toutEffacer}
                className="flex h-13 touch-manipulation select-none items-center justify-center rounded-2xl border border-blue-300/25 bg-[#0F2C6B]/60 text-[11px] font-bold tracking-wide text-blue-100 transition-all hover:border-cyan-300/60 hover:bg-[#1B3E8C]/80 active:scale-95 disabled:opacity-40"
                aria-label="Tout effacer"
              >
                EFFACER
              </button>

              <button
                type="button"
                disabled={enCours}
                onClick={() => ajouterChiffre('0')}
                className="flex h-13 touch-manipulation select-none items-center justify-center rounded-2xl border border-blue-300/35 bg-[#1B3E8C]/65 text-xl font-bold text-white shadow-sm transition-all hover:border-cyan-300/70 hover:bg-[#234DA8]/85 active:scale-95 disabled:opacity-60"
              >
                0
              </button>

              <button
                type="button"
                disabled={enCours || pin.length === 0}
                onClick={effacerDernier}
                className="flex h-13 touch-manipulation select-none items-center justify-center rounded-2xl border border-blue-300/25 bg-[#0F2C6B]/60 text-blue-100 transition-all hover:border-cyan-300/60 hover:bg-[#1B3E8C]/80 active:scale-95 disabled:opacity-40"
                aria-label="Supprimer le dernier chiffre"
              >
                <Delete className="h-5 w-5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 p-3 text-xs text-emerald-100">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
              <span>
                Code Super Admin confirmé. Connectez maintenant votre compte Google autorisé pour
                charger et gérer toutes les boutiques.
              </span>
            </div>

            {googleErreur && (
              <div
                role="alert"
                className="rounded-xl border border-red-400/40 bg-red-500/15 p-2.5 text-center text-xs font-medium text-red-100"
              >
                {googleErreur}
              </div>
            )}

            <button
              type="button"
              disabled={googleEnCours}
              onClick={() => void onConnexionGoogle()}
              className="inline-flex h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-xl border border-cyan-200/70 bg-white px-4 text-sm font-bold text-[#0A3072] shadow-md transition-all hover:bg-blue-50 active:scale-[0.99] disabled:opacity-70"
            >
              {googleEnCours ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LogIn className="h-4 w-4" />
              )}
              <span>{googleEnCours ? 'Connexion...' : 'Connecter Google'}</span>
            </button>

            {(dansNavigateurIntegre ||
              googleErreur.toLowerCase().includes('chrome ou safari') ||
              googleErreur.toLowerCase().includes('popup')) && (
              <button
                type="button"
                onClick={() => void copierLienSuperAdmin()}
                className="inline-flex h-10 w-full touch-manipulation items-center justify-center gap-2 rounded-xl border border-cyan-300/50 bg-[#0F2C6B]/85 px-4 text-xs font-semibold text-cyan-100 transition-all hover:border-cyan-200 hover:bg-[#1B3E8C] active:scale-[0.99]"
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

            <button
              type="button"
              onClick={onFermer}
              className="h-9 w-full touch-manipulation rounded-xl border border-blue-300/30 bg-transparent text-xs font-semibold text-blue-100 transition-colors hover:bg-white/10"
            >
              Annuler
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
