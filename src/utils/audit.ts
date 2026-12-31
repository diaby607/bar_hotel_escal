import { ActionAudit } from '../types';

export const LIBELLES_ACTION_AUDIT: Record<ActionAudit, string> = {
  vente_annulee: 'Vente annulée',
  vente_echangee: 'Vente échangée',
  ca_reinitialise: "Chiffre d'affaires réinitialisé",
  produit_modifie: 'Produit modifié',
  produit_supprime: 'Produit supprimé',
  stock_manuel: 'Mouvement de stock manuel',
  utilisateur_cree: 'Utilisateur créé',
  utilisateur_modifie: 'Utilisateur modifié',
  utilisateur_supprime: 'Utilisateur supprimé',
  parametres_modifies: 'Paramètres modifiés',
  boutique_suspendue: 'Boutique suspendue',
  boutique_reactivee: 'Boutique réactivée',
  mot_de_passe_reinitialise: 'Mot de passe réinitialisé',
  deconnexion_forcee: 'Déconnexion forcée à distance',
  abonnement_modifie: 'Abonnement modifié',
};

export function formaterDateAudit(dateIso: string): string {
  if (!dateIso) return '—';
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return dateIso;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
