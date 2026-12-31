export const SEUIL_CLICS_SECRET = 5;
export const FENETRE_CLICS_SECRET_MS = 2500;

export interface EtatClicsSecret {
  compteur: number;
  dernierTimestamp: number;
}

export function creerEtatClicsSecret(): EtatClicsSecret {
  return { compteur: 0, dernierTimestamp: 0 };
}

/**
 * Enregistre un clic/tap sur l'icône et indique si le seuil secret (5 clics rapides) est atteint.
 * Réinitialise le compteur si l'intervalle dépasse la fenêtre ou une fois déclenché.
 */
export function enregistrerClicSecret(
  etat: EtatClicsSecret,
  maintenantMs: number,
  seuil = SEUIL_CLICS_SECRET,
  fenetreMs = FENETRE_CLICS_SECRET_MS
): { etatSuivant: EtatClicsSecret; declenche: boolean } {
  const dansLaFenetre =
    etat.dernierTimestamp > 0 && maintenantMs - etat.dernierTimestamp <= fenetreMs;
  const nouveauCompteur = dansLaFenetre ? etat.compteur + 1 : 1;

  if (nouveauCompteur >= seuil) {
    return {
      etatSuivant: { compteur: 0, dernierTimestamp: 0 },
      declenche: true,
    };
  }

  return {
    etatSuivant: { compteur: nouveauCompteur, dernierTimestamp: maintenantMs },
    declenche: false,
  };
}
