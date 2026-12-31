import { useRef } from 'react';
import {
  BarChart3,
  Boxes,
  CreditCard,
  History,
  Home,
  LayoutGrid,
  Moon,
  Package,
  PanelLeftClose,
  PartyPopper,
  Settings,
  ShoppingCart,
  Sun,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { peutAccederPage } from '../services/auth';
import { creerEtatClicsSecret, enregistrerClicSecret } from '../services/tapSecret';
import { PageId, ParametresBoutique, RoleUtilisateur, ThemeApparence } from '../types';

interface SidebarProps {
  pageActive: PageId;
  role: RoleUtilisateur;
  onChangerPage: (page: PageId) => void;
  parametres: ParametresBoutique;
  theme: ThemeApparence;
  onChangerTheme: (theme: ThemeApparence) => void;
  ouvertMobile: boolean;
  onFermerMobile: () => void;
  masqueDesktop?: boolean;
  onBasculerMasqueDesktop?: () => void;
  onAccesSecretSuperAdmin?: () => void;
}

const ELEMENTS_MENU: { id: PageId; label: string; icone: typeof Home }[] = [
  { id: 'dashboard', label: 'Tableau de bord', icone: Home },
  { id: 'produits', label: 'Produits', icone: Package },
  { id: 'categories', label: 'Catégories', icone: LayoutGrid },
  { id: 'caisse', label: 'Ventes (Caisse)', icone: ShoppingCart },
  { id: 'evenements', label: 'Ventes privées', icone: PartyPopper },
  { id: 'credits', label: 'Crédits', icone: CreditCard },
  { id: 'historique', label: 'Historique des ventes', icone: History },
  { id: 'magasin', label: 'Magasin', icone: Warehouse },
  { id: 'stocks', label: 'Stocks', icone: Boxes },
  { id: 'depenses', label: 'Dépenses', icone: Wallet },
  { id: 'rapports', label: 'Rapports', icone: BarChart3 },
  { id: 'parametres', label: 'Paramètres', icone: Settings },
];

export default function Sidebar({
  pageActive,
  role,
  onChangerPage,
  parametres,
  theme,
  onChangerTheme,
  ouvertMobile,
  onFermerMobile,
  masqueDesktop = false,
  onBasculerMasqueDesktop,
  onAccesSecretSuperAdmin,
}: SidebarProps) {
  const clicsLogoRef = useRef(creerEtatClicsSecret());

  const gererClicLogo = () => {
    if (!onAccesSecretSuperAdmin) return;
    const { etatSuivant, declenche } = enregistrerClicSecret(clicsLogoRef.current, Date.now());
    clicsLogoRef.current = etatSuivant;
    if (declenche) {
      onAccesSecretSuperAdmin();
      onFermerMobile();
    }
  };

  const selectionner = (page: PageId) => {
    onChangerPage(page);
    onFermerMobile();
  };

  const menuAutorise = ELEMENTS_MENU.filter((item) => peutAccederPage(role, item.id));
  const estThemeSombre = theme === 'sombre';

  return (
    <>
      {ouvertMobile && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 dark:bg-slate-950/75 lg:hidden"
          onClick={onFermerMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`no-print pt-safe pb-safe fixed inset-y-0 left-0 z-40 flex w-64 flex-col justify-between border-r border-slate-200 bg-white text-slate-900 shadow-xl transition-transform duration-200 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 lg:shadow-none ${
          ouvertMobile ? 'translate-x-0' : '-translate-x-full'
        } ${
          masqueDesktop
            ? 'lg:hidden'
            : 'lg:sticky lg:top-0 lg:h-dvh lg:shrink-0 lg:translate-x-0'
        }`}
      >
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {/* En-tête de la marque */}
          <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-3 dark:border-slate-800">
            <button
              type="button"
              onClick={gererClicLogo}
              onContextMenu={(e) => e.preventDefault()}
              aria-label={`Logo ${parametres.nomBoutique}`}
              className="flex min-h-[44px] min-w-0 flex-1 touch-manipulation select-none items-center gap-2.5 rounded-lg py-0.5 text-left transition-transform active:scale-[0.98] focus:outline-none"
            >
              <img
                src={parametres.logoDataUrl || '/pwa-192x192.png'}
                alt=""
                draggable={false}
                referrerPolicy="no-referrer"
                className="pointer-events-none h-9 w-9 shrink-0 select-none rounded-lg border border-slate-200 bg-slate-50 object-contain dark:border-slate-700 dark:bg-slate-800"
              />
              <span className="min-w-0 truncate text-base font-bold tracking-tight text-slate-950 dark:text-white">
                {parametres.nomBoutique}
              </span>
            </button>
            <button
              type="button"
              onClick={onFermerMobile}
              className="rounded-lg p-1 text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white lg:hidden"
              aria-label="Fermer le menu"
            >
              <X className="h-4 w-4" />
            </button>
            {onBasculerMasqueDesktop && (
              <button
                type="button"
                onClick={onBasculerMasqueDesktop}
                className="hidden rounded-lg p-1 text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white lg:inline-flex"
                title="Masquer le menu"
                aria-label="Masquer le menu"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Sélecteur de thème juste sous le logo / en-tête */}
          <div className="border-b border-slate-200 px-2.5 py-2 dark:border-slate-800">
            <div
              role="group"
              aria-label="Thème d'affichage"
              className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800"
            >
              <button
                type="button"
                onClick={() => onChangerTheme('clair')}
                aria-pressed={!estThemeSombre}
                className={`inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors ${
                  !estThemeSombre
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-700 hover:bg-slate-200 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white'
                }`}
              >
                <Sun className="h-3.5 w-3.5 shrink-0" />
                Clair
              </button>
              <button
                type="button"
                onClick={() => onChangerTheme('sombre')}
                aria-pressed={estThemeSombre}
                className={`inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors ${
                  estThemeSombre
                    ? 'bg-[#0A3072] text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-200 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white'
                }`}
              >
                <Moon className="h-3.5 w-3.5 shrink-0" />
                Sombre
              </button>
            </div>
          </div>

          {/* Menu principal filtré selon le rôle */}
          <nav className="space-y-0.5 px-2.5 py-2" aria-label="Navigation principale">
            {menuAutorise.map((item) => {
              const Icone = item.icone;
              const estActif =
                pageActive === item.id ||
                (item.id === 'parametres' && pageActive === 'utilisateurs');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectionner(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors whitespace-nowrap ${
                    estActif
                      ? 'bg-[#0A3072] font-semibold text-white shadow-sm dark:bg-orange-500 dark:text-white'
                      : 'font-semibold text-slate-950 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icone
                    className={`h-4 w-4 shrink-0 ${
                      estActif ? 'text-white' : 'text-slate-700 dark:text-slate-300'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </aside>
    </>
  );
}
