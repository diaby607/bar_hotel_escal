/**
 * Identifiants des écrans de l'application BAR ESCAL.
 */
export type PageId =
  | 'dashboard'
  | 'produits'
  | 'categories'
  | 'caisse'
  | 'evenements'
  | 'credits'
  | 'historique'
  | 'stocks'
  | 'magasin'
  | 'depenses'
  | 'rapports'
  | 'utilisateurs'
  | 'parametres'
  | 'super_admin';

/**
 * Rôles disponibles dans l'application.
 */
export type RoleUtilisateur = 'super_admin' | 'admin' | 'comptable' | 'caissier';

/**
 * Rôles pouvant être attribués à un utilisateur créé depuis les Paramètres.
 */
export type RoleAssignable = 'admin' | 'comptable' | 'caissier';

/**
 * Compte utilisateur créé dans Paramètres.
 */
export interface Utilisateur {
  id: string;
  nom: string;
  nomUtilisateur?: string;
  motDePasse: string;
  role: RoleAssignable;
  dateCreation: string;
}

/**
 * Session active de l'utilisateur connecté.
 */
export interface SessionUtilisateur {
  id: string;
  nom: string;
  nomUtilisateur?: string;
  role: RoleUtilisateur;
}

/**
 * Statut calculé automatiquement selon la quantité en stock et le seuil d'alerte.
 */
export type StatutStock = 'en_stock' | 'stock_faible' | 'rupture';

/**
 * Représente une catégorie de boissons et jus.
 */
export interface Categorie {
  id: string;
  nom: string;
  description: string;
}

/**
 * Représente un article vendu dans la boutique.
 */
export interface Produit {
  id: string;
  reference: string;
  codeBarre: string;
  codeQr?: string;
  nom: string;
  description: string;
  categorieId: string;
  prixAchat: number;
  prixVente: number;
  stock: number;
  stockMagasin?: number;
  seuil: number;
  dateAjout: string;
  imageDataUrl?: string;
}

/**
 * Ligne d'un panier ou d'une facture de vente.
 */
export interface LigneVente {
  produitId: string;
  reference: string;
  nomProduit: string;
  quantite: number;
  prixAchatUnitaire: number;
  prixUnitaire: number;
  sousTotal: number;
}

export type ModePaiement = 'Especes' | 'Orange Money' | 'Moov Money' | 'Carte';

/**
 * Versement effectué pour rembourser une vente à crédit.
 */
export interface PaiementCredit {
  id: string;
  date: string;
  montant: number;
  modePaiement: ModePaiement;
  note?: string;
}

/**
 * Vente validée à la caisse (comptant ou à crédit).
 */
export interface Vente {
  id: string;
  numeroFacture: string;
  date: string;
  clientNom: string;
  clientTelephone?: string;
  modePaiement: ModePaiement;
  lignes: LigneVente[];
  sousTotalBrut?: number;
  remise?: number;
  total: number;
  vendeur?: string;
  estCredit?: boolean;
  montantPaye?: number;
  dateEcheanceCredit?: string;
  paiementsCredit?: PaiementCredit[];
  evenementId?: string;
  evenementNom?: string;
  echanges?: EchangeVente[];
}

/**
 * Trace d'un échange de produit effectué à partir d'un reçu existant.
 */
export interface EchangeVente {
  id: string;
  date: string;
  motif?: string;
  vendeur?: string;
  modePaiement: ModePaiement;
  lignesRetournees: LigneVente[];
  lignesNouvelles: LigneVente[];
  totalRetour: number;
  totalNouveau: number;
  /** Positif = supplément payé par le client ; Négatif = remboursement au client ; 0 = échange égal. */
  difference: number;
}

/**
 * Événement de vente privée / fête / concert avec prix spéciaux temporaires.
 * Les prix normaux du catalogue ne sont jamais modifiés.
 */
export interface EvenementVente {
  id: string;
  nom: string;
  description: string;
  dateEvenement?: string;
  actif: boolean;
  prixSpeciaux: Record<string, number>;
  dateCreation: string;
}

/**
 * Historique des entrées et sorties manuelles de stock.
 */
export interface MouvementStock {
  id: string;
  produitId: string;
  nomProduit: string;
  type: 'entree' | 'sortie' | 'transfert_boutique' | 'transfert_magasin';
  emplacement?: 'boutique' | 'magasin';
  quantite: number;
  motif: string;
  date: string;
}

/**
 * Dépense courante de fonctionnement de la boutique.
 */
export interface Depense {
  id: string;
  libelle: string;
  categorie: 'Loyer' | 'Electricite' | 'Transport' | 'Salaires' | 'Autre';
  montant: number;
  date: string;
  utilisateur?: string;
}

/**
 * Fond de caisse initial ou apport manuel de trésorerie.
 */
export interface ApportCaisse {
  id: string;
  libelle: string;
  montant: number;
  date: string;
  utilisateur?: string;
}

/**
 * Modèles visuels disponibles pour la Facture A4 Pro.
 */
export type DesignFactureA4 =
  | 'classique_bleu'
  | 'moderne_emeraude'
  | 'prestige_noir'
  | 'minimal_epure';

export type FormatImpressionFacture = 'ticket_58' | 'ticket_80' | 'a5_compact' | 'a4_pro';

export type ModeLimiteCredit = 'par_client' | 'globale';

export type ThemeApparence = 'clair' | 'sombre';

/**
 * Informations générales de la boutique affichées dans l'interface et sur les reçus.
 */
export interface ParametresBoutique {
  nomBoutique: string;
  sousTitre: string;
  telephone: string;
  adresse: string;
  nomGerant: string;
  roleGerant: string;
  devise: string;
  logoDataUrl?: string;
  piedFacture?: string;
  designFactureA4?: DesignFactureA4;
  formatImpressionDefaut?: FormatImpressionFacture;
  modePdv?: boolean;
  impressionAutoVente?: boolean;
  limiteCredit?: number;
  modeLimiteCredit?: ModeLimiteCredit;
  codeMaitreAdmin?: string;
  theme?: ThemeApparence;
}

/**
 * Structure complète enregistrée dans la base de données locale (localStorage + IndexedDB).
 */
export interface BaseDonnees {
  categories: Categorie[];
  produits: Produit[];
  ventes: Vente[];
  mouvementsStock: MouvementStock[];
  depenses: Depense[];
  apportsCaisse?: ApportCaisse[];
  evenements?: EvenementVente[];
  utilisateurs: Utilisateur[];
  parametres: ParametresBoutique;
}

/**
 * Statut commercial d'abonnement d'une boutique gérée par le Super Admin.
 */
export type StatutAbonnement = 'actif' | 'essai' | 'en_retard' | 'expire';

/**
 * Métadonnées d'une boutique affichées dans l'espace Super Admin.
 */
export interface InfosBoutique {
  shopId: string;
  name: string;
  ownerId: string;
  seeded: boolean;
  actif: boolean;
  note?: string;
  forfaitMensuel?: number;
  dateFinAbonnement?: string;
  statutAbonnement?: StatutAbonnement;
  telephoneGerant?: string;
  sessionVersion?: number;
  pinDefini?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type ActionAudit =
  | 'vente_annulee'
  | 'vente_echangee'
  | 'ca_reinitialise'
  | 'produit_modifie'
  | 'produit_supprime'
  | 'stock_manuel'
  | 'utilisateur_cree'
  | 'utilisateur_modifie'
  | 'utilisateur_supprime'
  | 'parametres_modifies'
  | 'boutique_suspendue'
  | 'boutique_reactivee'
  | 'mot_de_passe_reinitialise'
  | 'deconnexion_forcee'
  | 'abonnement_modifie';

/**
 * Entrée du journal d'audit (qui a fait quoi et quand).
 */
export interface AuditLog {
  id: string;
  action: ActionAudit;
  detail: string;
  acteur: string;
  role: string;
  date: string;
}
