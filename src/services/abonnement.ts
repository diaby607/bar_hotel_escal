import { InfosBoutique, StatutAbonnement } from '../types';

export interface EtatAbonnement {
  statut: StatutAbonnement;
  libelle: string;
  joursRestants: number | null;
  aRelancer: boolean;
  estExpire: boolean;
}

const REGEX_DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Retourne la date locale au format YYYY-MM-DD.
 */
export function dateLocaleISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Ajoute un nombre de jours à une date YYYY-MM-DD (ou à aujourd'hui si absente/expirée).
 */
export function prolongerDateAbonnement(
  dateActuelle: string | undefined,
  jours: number,
  aujourdHui: Date = new Date()
): string {
  const baseStr = dateLocaleISO(aujourdHui);
  let base = new Date(`${baseStr}T12:00:00`);
  if (dateActuelle && REGEX_DATE_ISO.test(dateActuelle.trim())) {
    const candidate = new Date(`${dateActuelle.trim()}T12:00:00`);
    if (!Number.isNaN(candidate.getTime()) && candidate.getTime() > base.getTime()) {
      base = candidate;
    }
  }
  base.setDate(base.getDate() + Math.max(1, Math.floor(jours)));
  return dateLocaleISO(base);
}

/**
 * Évalue le statut courant d'un abonnement boutique à partir de son échéance.
 */
export function evaluerStatutAbonnement(
  boutique: Pick<InfosBoutique, 'dateFinAbonnement' | 'statutAbonnement'>,
  aujourdHui: Date = new Date()
): EtatAbonnement {
  const brut = boutique.dateFinAbonnement?.trim();
  const statutForce = boutique.statutAbonnement;

  if (!brut || !REGEX_DATE_ISO.test(brut)) {
    const st: StatutAbonnement = statutForce ?? 'actif';
    return {
      statut: st,
      libelle:
        st === 'essai'
          ? 'Essai'
          : st === 'en_retard'
            ? 'En retard'
            : st === 'expire'
              ? 'Expiré'
              : 'Actif',
      joursRestants: null,
      aRelancer: st === 'en_retard' || st === 'expire',
      estExpire: st === 'expire',
    };
  }

  const ref = new Date(`${dateLocaleISO(aujourdHui)}T12:00:00`);
  const fin = new Date(`${brut}T12:00:00`);
  const diffJours = Math.round((fin.getTime() - ref.getTime()) / 86_400_000);

  if (diffJours < 0 || statutForce === 'expire') {
    const nb = Math.abs(diffJours);
    return {
      statut: 'expire',
      libelle: diffJours < 0 ? `Expiré (${nb} j)` : 'Expiré',
      joursRestants: diffJours,
      aRelancer: true,
      estExpire: true,
    };
  }

  if (statutForce === 'en_retard') {
    return {
      statut: 'en_retard',
      libelle: 'En retard',
      joursRestants: diffJours,
      aRelancer: true,
      estExpire: false,
    };
  }

  if (diffJours === 0) {
    return {
      statut: statutForce === 'essai' ? 'essai' : 'en_retard',
      libelle: "Expire aujourd'hui",
      joursRestants: 0,
      aRelancer: true,
      estExpire: false,
    };
  }

  if (diffJours <= 7) {
    return {
      statut: statutForce === 'essai' ? 'essai' : 'actif',
      libelle: `Expire dans ${diffJours} j`,
      joursRestants: diffJours,
      aRelancer: true,
      estExpire: false,
    };
  }

  return {
    statut: statutForce === 'essai' ? 'essai' : 'actif',
    libelle: statutForce === 'essai' ? `Essai (${diffJours} j)` : `Actif (${diffJours} j)`,
    joursRestants: diffJours,
    aRelancer: false,
    estExpire: false,
  };
}

/**
 * Construit un message de rappel d'abonnement prêt à envoyer sur WhatsApp.
 */
export function construireMessageRappelAbonnement(
  boutique: Pick<InfosBoutique, 'name' | 'forfaitMensuel' | 'dateFinAbonnement'>,
  etat: EtatAbonnement
): string {
  const montantTxt =
    typeof boutique.forfaitMensuel === 'number' && boutique.forfaitMensuel > 0
      ? ` (${boutique.forfaitMensuel.toLocaleString('fr-FR')} FCFA/mois)`
      : '';
  const echeanceTxt = boutique.dateFinAbonnement
    ? ` Échéance : ${boutique.dateFinAbonnement}.`
    : '';
  if (etat.estExpire) {
    return `Bonjour, l'abonnement de votre boutique ${boutique.name}${montantTxt} est arrivé à expiration.${echeanceTxt} Merci de procéder au renouvellement pour maintenir l'accès actif.`;
  }
  return `Bonjour, rappel amical pour votre boutique ${boutique.name}${montantTxt} : ${etat.libelle}.${echeanceTxt} Merci de prévoir le renouvellement afin d'éviter toute interruption.`;
}
