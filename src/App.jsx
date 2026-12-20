import React, { useState, useMemo, useCallback, useEffect, useRef, createContext, useContext } from "react";
import { lireClasseur, rolesAuto, autoMap, CHAMPS_ROLE, manquants, extraireFeuille, analyserMois, diagnostiquer, libelleMois, finDuMois, nomDepuisFichier, parseMontant, SEUIL_ALERTE, CHUTE_ALERTE, CHUTE_PIC, situerDansLeTemps, decalerDates, debutJour, ajouterJoursA, ecartJours, relatif, SEUILS_FRAICHEUR, prevoirTresorerie, saisonDuMois, detecterAnomalies, detecterDevise } from "./analyse.js";
import { exporterAnalysePME } from "./export.js";
import { usePersistant, ORG_DEFAUT, redimensionnerImage, MOIS_NOMS, SAISONS_PRESETS, saisonVide, FOURNISSEURS, trouverFournisseur } from "./reglages.js";
import { listerConnexions, demarrerConnexion, recupererReleve, deconnecterSource, lireRetourOAuth, messageErreur, ErreurBanque } from "./banque.js";
import { empreinteFichier, enregistrerImport, lireTransactions, listerRecommandations, envoyerRecommandation, evenementRecommandation } from "./finance.js";
import { authDisponible } from "./auth.js";
import { listerInstitutions, listerAutorisations, accorderAcces, revoquerAcces, portefeuilleInstitution, pmeAutorisee, SCOPES as SCOPES_PARTAGE, SCOPE_LABEL } from "./consent.js";
import { listerIntegrations, enregistrerIntegration, revoquerIntegration } from "./integrations.js";
import { listerAlertes, acquitterAlerte } from "./alerts.js";
import { lireRapprochement, enregistrerVersement, journaliserRapprochement } from "./settlements.js";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, Cell, ComposedChart, Line,
} from "recharts";
import {
  UploadCloud, FileSpreadsheet, ArrowRight, ArrowLeft, CheckCircle2, XCircle,
  AlertTriangle, Wallet, TrendingUp, TrendingDown, Link2, Info, Table2, ShieldCheck,
  RefreshCw, ChevronRight, Landmark, Store, Smartphone, Banknote, CircleDollarSign,
  ShieldAlert, Layers, Building2, Search, Sparkles, HeartPulse, GitCompareArrows, Plus, BadgeCheck, Ban, Coins,
  Bell, Send, MessageSquare, CalendarClock, ClipboardList, RotateCcw, CheckCheck, Lightbulb, ChevronDown, X, Activity, Download, CalendarDays,
  Settings, Image as ImageIcon, Trash2, PlugZap, LineChart, Snowflake, FileDown,
} from "lucide-react";

/* ============================================================
   PLATEFORME DE CRÉDIT — MVP fusionné (modèle 2)
   Une seule application :
     • Espace PME : Import → Trésorerie → Rapprochement → Financement
     • Espace Institution (VIGIE) : risque de portefeuille
   • Analyse mois par mois de n'importe quel fichier (src/analyse.js) :
     dégradation des signaux jusqu'à l'alerte précoce
   • Recommandations : l'institution transforme l'alerte précoce en
     conseils envoyés à la PME, qui répond depuis son espace
   Le profil issu de l'import alimente VIGIE (consentement).
   Rapprochement : affiché depuis le fichier s'il est présent ;
   sinon, ajout optionnel d'un relevé qui active la détection d'écarts.
   Données réelles (NPM Multiservices) intégrées. Montants en FCFA,
   affichables dans d'autres devises (taux indicatifs, voir DEVISES).
   ============================================================ */

/* ---------- utilitaires ---------- */
const rng = (seed) => () => { let t = (seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const abreger = (n) => { const a = Math.abs(n), s = n < 0 ? "-" : ""; if (a >= 1e9) return s + (a / 1e9).toFixed(a >= 1e10 ? 0 : 1).replace(".", ",") + " Md"; if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(".", ",") + " M"; if (a >= 1e3) return s + (a / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(".", ",") + " k"; return s + Math.round(a); };
const pct = (x, d = 0) => (x * 100).toFixed(d).replace(".", ",") + " %";

/* ---------- devises d'affichage ----------
   Les données restent en FCFA ; seul l'affichage est converti.
   xof = valeur en FCFA d'une unité de la devise. Taux indicatifs relevés le
   03/10/2026 (moyenne open.er-api.com et currency-api) ; EUR et CVE : parités fixes.
   À actualiser ici si besoin. */
const TAUX_DATE = "3 octobre 2026";
const DEVISES = {
  XOF: { nom: "Franc CFA", sym: "FCFA", xof: 1 },
  EUR: { nom: "Euro", sym: "€", xof: 655.957, fixe: true },
  USD: { nom: "Dollar américain", sym: "$US", xof: 583.0 },
  GBP: { nom: "Livre sterling", sym: "£", xof: 770.55 },
  CHF: { nom: "Franc suisse", sym: "CHF", xof: 703.11 },
  CAD: { nom: "Dollar canadien", sym: "$CA", xof: 409.7 },
  CNY: { nom: "Yuan chinois", sym: "CNY", xof: 86.83 },
  GNF: { nom: "Franc guinéen", sym: "GNF", xof: 0.06615 },
  GMD: { nom: "Dalasi gambien", sym: "GMD", xof: 7.842 },
  MRU: { nom: "Ouguiya mauritanien", sym: "MRU", xof: 14.511 },
  CVE: { nom: "Escudo cap-verdien", sym: "CVE", xof: 5.9489, fixe: true },
  NGN: { nom: "Naira nigérian", sym: "₦", xof: 0.437 },
  GHS: { nom: "Cedi ghanéen", sym: "GH₵", xof: 49.557 },
  MAD: { nom: "Dirham marocain", sym: "MAD", xof: 59.144 },
  ZAR: { nom: "Rand sud-africain", sym: "ZAR", xof: 34.969 },
  KES: { nom: "Shilling kényan", sym: "KES", xof: 4.49 },
};
const GROUPES_DEVISES = [["Principales", ["XOF", "GNF", "EUR", "USD", "GBP", "CHF", "CAD", "CNY"]], ["Afrique", ["GMD", "MRU", "CVE", "NGN", "GHS", "MAD", "ZAR", "KES"]]];
const nombre = (n, dec) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(n);
// montant : valeur complète (« 4 063 500 FCFA », « 6 194,72 € ») ; court : valeur abrégée (« 9,8 M », « 15 k € »)
// code = devise d'affichage ; source = devise RÉELLE des montants du fichier.
// Les montants sont stockés dans l'unité « source » : on convertit source -> code
// (facteur 1 si on affiche dans la devise source → aucune double conversion).
function formateurs(code, source = "XOF") {
  const d = DEVISES[code] || DEVISES.XOF, src = DEVISES[source] || DEVISES.XOF;
  const f = src.xof / d.xof; // 1 montant source -> f montants code
  const dec = d.xof >= 40 ? 2 : 0; const unite = code === "XOF" ? "" : " " + d.sym;
  return { montant: (n) => nombre(n * f, dec) + " " + d.sym, court: (n) => abreger(n * f) + unite };
}
function texteTaux(code) {
  const d = DEVISES[code]; const fmt = (x) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 }).format(x);
  return d.xof >= 1 ? `1 ${d.sym} = ${fmt(d.xof)} FCFA` : `1 FCFA = ${fmt(1 / d.xof)} ${d.sym}`;
}
const DeviseContext = createContext(formateurs("XOF"));
const useMontants = () => useContext(DeviseContext);
// date et heure réelles, rafraîchies en continu : alertes, prévisions et contrôles sont situés par rapport à elles
const AujourdhuiContext = createContext({ maintenant: new Date(), aujourdhui: debutJour(new Date()) });
const useAujourdhui = () => useContext(AujourdhuiContext);
const premier = (t) => t.replace(/^1 /, "1er "); // « 1er septembre »
const dateLongueAn = (d) => premier(d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }));
const dateCourte = (d) => premier(d.toLocaleDateString("fr-FR", d.getFullYear() === new Date().getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "2-digit" }));
const cleMois = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

const C = { ink: "#0E1B2C", canvas: "#F5F6F4", vert: "#047857", teal: "#0F766E", ambre: "#B45309", or: "#A16207", rouge: "#B91C1C", rougeF: "#7F1D1D", muted: "#5B6472", hairline: "#E3E6E2" };
const STATUTS = { Sain: { c: C.vert, bg: "#ECFDF5", bd: "#A7F3D0" }, Arriérés: { c: C.or, bg: "#FEFCE8", bd: "#FDE68A" }, PAR30: { c: C.ambre, bg: "#FFFBEB", bd: "#FDE68A" }, PAR90: { c: C.rouge, bg: "#FEF2F2", bd: "#FECACA" }, Douteux: { c: C.rougeF, bg: "#FEF2F2", bd: "#FCA5A5" } };
const CANAUX = { "Virement": { c: "#0E1B2C", icone: Landmark }, "Espèces": { c: C.or, icone: Banknote }, "Orange Money": { c: "#F16E00", icone: Smartphone }, "Wave": { c: "#1DC8FF", icone: Smartphone }, "Prélèvement": { c: C.teal, icone: RefreshCw }, "Autre": { c: C.muted, icone: CircleDollarSign } };
const INSTITUTIONS = [{ id: "cayor", nom: "Cayor Crédit", conseiller: "Fatou Sarr" }, { id: "jappoo", nom: "Jappoo Microfinance", conseiller: "Ibrahima Ba" }, { id: "ndiambour", nom: "Ndiambour Capital", conseiller: "Mariama Cissé" }];

/* ---------- lecture, extraction, profil et analyse mensuelle : voir src/analyse.js ---------- */

/* ---------- rapprochement : appariement relevé importé ↔ comptabilité ---------- */
function rapprocher(E, releve) {
  const compta = E.filter((e) => e.statut === "Payé" && e.canal !== "Espèces").map((e) => ({ ...e, pris: false }));
  const rel = releve.map((r) => ({ ...r, pris: false }));
  const paires = [];
  for (const r of rel) {
    let best = null, bs = 0;
    for (const c of compta) {
      if (c.pris) continue;
      const dm = Math.abs(c.montant - r.montant) / Math.max(r.montant, 1); if (dm > 0.03) continue;
      const dj = Math.abs((new Date(c.date) - new Date(r.date)) / 86400000); if (dj > 3) continue;
      const score = (1 - dm / 0.03) * 0.6 + (1 - dj / 3) * 0.4;
      if (score > bs) { bs = score; best = c; }
    }
    if (best && bs >= 0.5) { best.pris = true; r.pris = true; paires.push({ releve: r, compta: best, ecart: r.montant - best.montant }); }
  }
  const releveOrphelins = rel.filter((r) => !r.pris);        // au relevé, pas en compta → revenu non enregistré
  const comptaOrphelins = compta.filter((c) => !c.pris);     // en compta, pas au relevé → à vérifier
  const montantNonEnreg = releveOrphelins.reduce((a, r) => a + r.montant, 0);
  const taux = compta.length ? (compta.length - comptaOrphelins.length) / compta.length : 0;
  return { paires, releveOrphelins, comptaOrphelins, montantNonEnreg, taux, nbCompta: compta.length, nbReleve: rel.length };
}

// la PME importée, construite en emprunteur-vedette à partir de l'analyse mensuelle de son fichier
function construireVedette({ mois, diag }, nomFocus, releve, temps) {
  const der = diag.dernier, sc = der.score;
  const pd = Math.max(0.02, Math.min(0.6, 0.02 + (100 - sc) / 100 * 0.42));
  const alerte = der.etat === "Alerte précoce";
  return { id: 0, isFocus: true, nom: nomFocus, secteur: "Commerce & distribution", region: "Dakar", ead: 2800000, taux: 0.14, anciennete: 19, score: sc, scoreDelta: der.delta ?? 0, dpd: 0, statut: "Sain", alertePrecoce: alerte, joursAvantStress: alerte ? temps.joursAvantTension : null, dateTension: temps.dateTension, alerteDepuis: alerte ? temps.debutEtat : null, donneesDu: temps.dateDonnees, joursDepuisDonnees: temps.joursDepuis, pd, lgd: 0.45, ecl: 2800000 * pd * 0.45, profil: der.profil, signaux: der.signaux, histo: mois.map((m) => ({ mois: libelleMois(m.cle), score: m.score })), rappro: releve ? { nonEnregistre: releve.montantNonEnreg, nb: releve.releveOrphelins.length } : null };
}

/* ============================================================ COMPOSANTS ============================================================ */
function Carte({ children, className = "", style = {} }) { return <div className={"rounded-xl bg-white " + className} style={{ border: `1px solid ${C.hairline}`, ...style }}>{children}</div>; }
function Barre({ valeur, couleur }) { return <div className="h-2 w-full rounded-full" style={{ background: "#EEF0ED" }}><div className="h-2 rounded-full" style={{ width: `${Math.max(0, Math.min(100, valeur))}%`, background: couleur }} /></div>; }
function StatutChip({ statut, petit }) { const s = STATUTS[statut]; return <span className={"inline-flex items-center rounded-full font-semibold " + (petit ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs")} style={{ background: s.bg, color: s.c, border: `1px solid ${s.bd}` }}>{statut}</span>; }
function Trend({ delta }) { const neg = delta < 0; return <span className="inline-flex items-center gap-0.5 text-xs font-semibold" style={{ color: neg ? C.rouge : C.vert }}>{neg ? "▾" : "▴"}{neg ? "" : "+"}{delta}</span>; }
function Vide({ icone: Ic, titre, texte, action, onAction }) {
  return <Carte className="flex flex-col items-center p-10 text-center"><Ic size={30} style={{ color: C.teal }} /><div className="mt-3 text-sm font-semibold">{titre}</div><div className="mt-1 max-w-sm text-sm" style={{ color: C.muted }}>{texte}</div>{action && <button onClick={onAction} className="mt-4 rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: C.ink }}>{action}</button>}</Carte>;
}

/* ============================================================ APP ============================================================ */
export default function App({ session } = {}) {
  // Espace d'ouverture : un compte uniquement institution démarre sur l'Espace
  // Institution ; sinon (PME, ou compte mixte) sur l'Espace PME.
  const [espace, setEspace] = useState(() => {
    const orgs = session?.organisations || [];
    const aPME = orgs.some((o) => o.type === "PME");
    const aINST = orgs.some((o) => o.type === "INSTITUTION");
    return !aPME && aINST ? "inst" : "pme";
  });
  const [pmeVue, setPmeVue] = useState("import");
  const [instActive, setInstActive] = useState("cayor");
  const [partages, setPartages] = useState(["cayor", "ndiambour"]);
  const [valides, setValides] = useState({});
  const [source, setSource] = useState(null);
  const [roles, setRoles] = useState({}); // rôle de chaque feuille : ventes, dépenses, journal ou ignorer
  const [maps, setMaps] = useState({}); // correspondance des colonnes, par feuille
  const [soldeSaisi, setSoldeSaisi] = useState(null); // trésorerie de départ saisie (sinon : détectée ou zéro)
  const [erreurImport, setErreurImport] = useState(null);
  const [impEtape, setImpEtape] = useState(0);
  const [releveAjoute, setReleveAjoute] = useState(null);
  const [releveErreur, setReleveErreur] = useState(null); // erreur d'import d'un relevé wallet/banque
  const [devise, setDevise] = useState("XOF");          // devise d'AFFICHAGE
  const [deviseSource, setDeviseSource] = useState("XOF"); // devise RÉELLE des montants du fichier
  const [deviseDetectee, setDeviseDetectee] = useState(null); // code détecté dans le fichier, ou null
  const [maintenant, setMaintenant] = useState(() => new Date());
  useEffect(() => { // horloge en temps réel (et resynchronisation au retour sur l'onglet)
    const maj = () => setMaintenant(new Date());
    const t = setInterval(maj, 30000);
    window.addEventListener("focus", maj);
    return () => { clearInterval(t); window.removeEventListener("focus", maj); };
  }, []);
  const jour = maintenant.toDateString();
  const aujourdhui = useMemo(() => debutJour(maintenant), [jour]); // eslint-disable-line react-hooks/exhaustive-deps
  const horloge = useMemo(() => ({ maintenant, aujourdhui }), [maintenant, aujourdhui]);
  const formats = useMemo(() => formateurs(devise, deviseSource), [devise, deviseSource]);
  const [notifs, setNotifs] = useState([]); // recommandations envoyées, la plus récente en premier
  const [modeles, setModeles] = useState({}); // modèles modifiés, par institution
  const [branding, setBranding] = usePersistant("vigie.branding", ORG_DEFAUT); // nom + logo, PME et institutions
  const [saisons, setSaisons] = usePersistant("vigie.saisons", []); // saisons de baisse d'activité déclarées par la PME
  const [connecteurs, setConnecteurs] = useState([]); // sources bancaires / mobile money connectées (lues depuis le backend)
  const [banqueEtat, setBanqueEtat] = useState({ dispo: null, enCours: null, erreur: null }); // dispo: backend configuré ? ; enCours: id en synchro ; erreur: {code,message}
  const [vueReglages, setVueReglages] = useState(false); // écran Réglages ouvert depuis l'en-tête

  /* ---------- Persistance (Phase 2) ----------
     Active UNIQUEMENT si l'utilisateur est authentifié et membre d'une
     organisation de type PME. Sans Supabase (mode démo), session est
     absente → persistance = false → tout ce bloc reste inerte. */
  const orgPME = useMemo(() => (session?.organisations || []).find((o) => o.type === "PME") || null, [session]);
  // Devise mémorisée de l'organisation (relue à la connexion) : réaffiche les données
  // restaurées dans la bonne devise, jusqu'à ce qu'un nouvel import en détecte une autre.
  useEffect(() => { if (orgPME?.devise) { setDeviseSource(orgPME.devise); setDevise(orgPME.devise); } }, [orgPME?.id, orgPME?.devise]);
  const persistance = !!(authDisponible && orgPME);
  // Compte réel (session authentifiée) vs démonstration. L'espace institution
  // bascule sur les données RÉELLES (consentements) dès qu'une org INSTITUTION existe.
  const compteReel = !!(authDisponible && session?.utilisateur);
  const orgINST = useMemo(() => (session?.organisations || []).find((o) => o.type === "INSTITUTION") || null, [session]);
  const instReel = compteReel && !!orgINST;
  const [empreinte, setEmpreinte] = useState(null);      // SHA-256 du dernier fichier importé (null = exemple ou aucun)
  const [persistEtat, setPersistEtat] = useState(null);  // retour discret : { etat, accepted, duplicates }
  const envoiRef = useRef(null);                          // garde-fou : un même import n'est envoyé qu'une fois

  const chargerSource = useCallback((src, solde = null) => {
    const r = rolesAuto(src.feuilles);
    setSource(src); setRoles(r); setMaps(Object.fromEntries(src.feuilles.map((f) => [f.nom, autoMap(f.colonnes, r[f.nom])])));
    // Devise réelle du fichier : détectée (ex. « (GNF) »), sinon l'utilisateur la choisit à la Validation.
    const dev = src.__persistees ? null : detecterDevise(src.feuilles);
    setDeviseDetectee(dev); setDeviseSource(dev || "XOF"); setDevise(dev || "XOF");
    setSoldeSaisi(solde); setErreurImport(null); setReleveAjoute(null); setConnecteurs([]); setImpEtape(1);
    setEmpreinte(null); setPersistEtat(null); envoiRef.current = null; // nouvel import : on repart propre (un exemple reste non persisté)
  }, []);
  const chargerFichier = useCallback(async (file, options = {}) => {
    try {
      // Garde-fous : taille et extension (évite de charger un binaire hostile ou un fichier géant en mémoire)
      const TAILLE_MAX = 15 * 1024 * 1024; // 15 Mo
      if (file.size > TAILLE_MAX) { setErreurImport(`« ${file.name} » dépasse 15 Mo. Exportez une période plus courte ou un fichier allégé.`); return; }
      if (!/\.(xlsx|xlsm|xls|csv|txt)$/i.test(file.name)) { setErreurImport(`Format non pris en charge pour « ${file.name} » : attendez un fichier .xlsx, .xls, .csv ou .txt.`); return; }
      const buf = await file.arrayBuffer();
      const lu = await lireClasseur(buf, file.name);
      const feuilles = decalerDates(lu.feuilles, options.decalerMois || 0), nomsFeuilles = lu.nomsFeuilles;
      if (!feuilles.length) { setErreurImport(`Aucune feuille exploitable dans « ${file.name} » : VIGIE cherche une ligne d'en-tête contenant une colonne de date (Date, Jour, Date opération…).`); return; }
      const aRappro = nomsFeuilles.some((n) => /rappro|relev|lettr/i.test(n));
      chargerSource({ fichier: options.decalerMois ? `${file.name} (dates recalées sur les 4 derniers mois)` : file.name, entreprise: options.entreprise || nomDepuisFichier(file.name), feuilles, recon: aRappro ? { comptes: [], lettrage: [], detecteSansDetail: true } : null }, options.soldeInitial ?? null);
      if (persistance) { try { setEmpreinte(await empreinteFichier(buf)); } catch { /* empreinte indisponible : l'import marchera, sans persistance */ } }
    } catch (e) { setErreurImport(`Lecture impossible de « ${file.name} » : fichier protégé, endommagé ou d'un format non pris en charge.`); }
  }, [chargerSource, persistance]);

  // lecture de toutes les feuilles retenues, puis analyse mois par mois
  const resultat = useMemo(() => {
    if (!source) return null;
    // Données persistées (restaurées depuis le serveur) : déjà normalisées, on
    // court-circuite l'extraction et on branche directement le moteur d'analyse.
    if (source.__persistees) {
      const ops = source.__persistees;
      const entrees = ops.filter((o) => o.sens === "ENTREE"), sorties = ops.filter((o) => o.sens === "SORTIE");
      const solde = soldeSaisi ?? 0;
      const mois = analyserMois(entrees, sorties, solde);
      const diag = diagnostiquer(mois);
      return { entrees, sorties, rejets: [], nbLignes: ops.length, nbValides: ops.length, mois, diag, profil: diag ? diag.dernier.profil : null, moisCourant: diag ? diag.dernier.cle : null, soldeDetecte: null, soldeSaisi, solde, anomalies: detecterAnomalies(entrees, sorties) };
    }
    const actives = source.feuilles.filter((f) => roles[f.nom] && roles[f.nom] !== "ignorer" && maps[f.nom] && !manquants(roles[f.nom], maps[f.nom]).length);
    const lus = actives.map((f) => ({ f, ...extraireFeuille(f, roles[f.nom], maps[f.nom]) }));
    const ops = lus.flatMap((x) => x.valides);
    const debut = (x) => x.valides.reduce((m, o) => (o.date < m ? o.date : m), "9999");
    const premiere = lus.filter((x) => x.valides.length).sort((a, b) => debut(a).localeCompare(debut(b)))[0];
    const soldeDetecte = premiere?.soldeOuverture ?? null; // report à nouveau de la feuille la plus ancienne
    const solde = soldeSaisi ?? soldeDetecte ?? 0;
    const entrees = ops.filter((o) => o.sens === "ENTREE"), sorties = ops.filter((o) => o.sens === "SORTIE");
    const mois = analyserMois(entrees, sorties, solde);
    const diag = diagnostiquer(mois);
    return { entrees, sorties, rejets: lus.flatMap((x) => x.rejets), nbLignes: actives.reduce((a, f) => a + f.lignes.length, 0), nbValides: ops.length, mois, diag, profil: diag ? diag.dernier.profil : null, moisCourant: diag ? diag.dernier.cle : null, soldeDetecte, soldeSaisi, solde, anomalies: detecterAnomalies(entrees, sorties) };
  }, [source, roles, maps, soldeSaisi]);

  const hasReleve = !!source?.recon;
  const profil = resultat?.profil || null;
  const nomFocus = (branding.pme.nom || "").trim() || (source ? source.entreprise.trim() || "Ma PME" : "");
  const instNomBase = INSTITUTIONS.find((i) => i.id === instActive).nom;
  const instNom = ((branding.inst[instActive] || {}).nom || "").trim() || instNomBase;
  const logoPME = (branding.pme.logo || "").trim();
  const logoInst = ((branding.inst[instActive] || {}).logo || "").trim();
  const temps = useMemo(() => (resultat?.diag ? situerDansLeTemps(resultat.mois, resultat.diag, aujourdhui) : null), [resultat, aujourdhui]);
  const vedette = useMemo(() => (resultat?.diag ? construireVedette(resultat, nomFocus, releveAjoute, temps) : null), [resultat, nomFocus, releveAjoute, temps]);

  const importe = impEtape >= 3 && !!profil;
  // Aperçu pédagogique du rapprochement à partir d'un relevé d'exemple reconstitué
  // (explicitement étiqueté « données simulées » dans l'écran — pas un connecteur réel).
  // Import d'un relevé (Wave / Orange Money / MTN / banque) exporté en CSV ou Excel :
  // on réutilise le moteur d'analyse (lecture → extraction) pour en tirer les
  // encaissements, puis on les rapproche de la comptabilité du mois courant.
  const chargerReleveRappro = useCallback(async (file) => {
    setReleveErreur(null);
    try {
      if (!resultat) { setReleveErreur("Importez d'abord votre fichier de gestion."); return; }
      const TAILLE_MAX = 15 * 1024 * 1024; // 15 Mo
      if (file.size > TAILLE_MAX) { setReleveErreur(`« ${file.name} » dépasse 15 Mo. Exportez une période plus courte.`); return; }
      if (!/\.(xlsx|xlsm|xls|csv|txt)$/i.test(file.name)) { setReleveErreur(`Format non pris en charge : attendez un fichier .xlsx, .xls, .csv ou .txt.`); return; }
      const buf = await file.arrayBuffer();
      const lu = await lireClasseur(buf, file.name);
      if (!lu.feuilles.length) { setReleveErreur("Aucune feuille exploitable : VIGIE cherche une colonne de date et une colonne de montant."); return; }
      const r = rolesAuto(lu.feuilles);
      const ops = lu.feuilles.flatMap((f) => {
        const role = r[f.nom]; if (!role || role === "ignorer") return [];
        const map = autoMap(f.colonnes, role);
        if (manquants(role, map).length) return [];
        return extraireFeuille(f, role, map).valides;
      });
      // un relevé = crédits reçus : on ne garde que les encaissements (ENTREE)
      const releve = ops.filter((o) => o.sens === "ENTREE").map((o) => ({ date: o.date, montant: o.montant, canal: o.canal, libelle: o.tiers && o.tiers !== "—" ? o.tiers : o.libelle, frais: 0 }));
      if (!releve.length) { setReleveErreur("Aucun encaissement lisible dans ce relevé (vérifiez les colonnes date et montant)."); return; }
      const encaissements = resultat.entrees.filter((e) => e.date.startsWith(resultat.moisCourant));
      setReleveAjoute(rapprocher(encaissements, releve));
    } catch (e) { setReleveErreur(`Lecture impossible de « ${file.name} » : fichier protégé, endommagé ou format non pris en charge.`); }
  }, [resultat]);

  /* ---------- Hydratation : zéro perte à l'actualisation ----------
     Au montage (authentifié + org PME), on restaure les transactions
     déjà persistées. Ne s'exécute qu'une fois par organisation et
     n'écrase jamais un import en cours (garde `!source`). */
  useEffect(() => {
    if (!persistance || source) return;
    let vivant = true;
    (async () => {
      try {
        const { transactions } = await lireTransactions(orgPME.id);
        if (!vivant || !transactions?.length) return;
        setSource({ __persistees: transactions, fichier: "Données enregistrées", entreprise: orgPME.nom || "Ma PME", feuilles: [], recon: null });
        setImpEtape(3);
        setPersistEtat({ etat: "hydrate", accepted: transactions.length });
      } catch { /* silencieux : l'utilisateur pourra importer manuellement */ }
    })();
    return () => { vivant = false; };
  }, [persistance, orgPME]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Sauvegarde : un import réel validé est persisté une fois ----------
     Condition : vrai fichier (empreinte présente), parcours allé à son terme
     (étape 3 + profil calculé). Les exemples (sans empreinte) ne sont jamais
     persistés → l'espace réel d'une PME n'est pas pollué par la démo. */
  useEffect(() => {
    if (!persistance || !source || source.__persistees) return;
    if (impEtape < 3 || !resultat?.profil || !empreinte) return;
    if (envoiRef.current === source) return;
    envoiRef.current = source;
    const ops = [...resultat.entrees, ...resultat.sorties];
    const dates = ops.map((o) => o.date).filter(Boolean).sort();
    enregistrerImport({ orgId: orgPME.id, filename: source.fichier || "import.xlsx", fileHash: empreinte, operations: ops, periodStart: dates[0], periodEnd: dates[dates.length - 1], currency: deviseSource })
      .then((r) => setPersistEtat({ etat: r.deja ? "inchange" : "enregistre", accepted: r.accepted, duplicates: r.duplicates }))
      .catch(() => { envoiRef.current = null; setPersistEtat({ etat: "erreur" }); });
  }, [persistance, source, impEtape, resultat, empreinte, orgPME, deviseSource]);

  /* ---------- connecteurs RÉELS : la lecture passe par le backend ----------
     Aucun secret dans le navigateur. La connexion ouvre le consentement
     hébergé du fournisseur (OAuth) ; au retour, VIGIE récupère les vraies
     transactions du mois et les rapproche de la comptabilité. */
  const encaissementsMois = useCallback(
    () => (resultat ? resultat.entrees.filter((e) => e.date.startsWith(resultat.moisCourant)) : []),
    [resultat]
  );

  const rafraichirConnexions = useCallback(async () => {
    try {
      const liste = await listerConnexions();
      setConnecteurs(liste);
      setBanqueEtat((s) => ({ ...s, dispo: true }));
    } catch (e) {
      if (e instanceof ErreurBanque && e.code === "non_configure") setBanqueEtat((s) => ({ ...s, dispo: false }));
      // autre erreur (réseau, auth) : on ne casse pas l'écran, l'utilisateur pourra réessayer
    }
  }, []);

  // synchronise une source déjà connectée : récupère le vrai relevé du mois et rapproche
  const syncApi = useCallback(async (fournisseurId) => {
    if (!resultat) return;
    const f = trouverFournisseur(fournisseurId);
    setBanqueEtat((s) => ({ ...s, enCours: fournisseurId, erreur: null }));
    try {
      const releve = await recupererReleve(fournisseurId, resultat.moisCourant, f?.canal);
      setReleveAjoute(rapprocher(encaissementsMois(), releve));
      setConnecteurs((cs) => {
        const le = new Date().toISOString();
        const autres = cs.filter((c) => c.fournisseur !== fournisseurId);
        return [{ fournisseur: fournisseurId, nb: releve.length, sync: le, depuis: (cs.find((c) => c.fournisseur === fournisseurId)?.depuis) || le }, ...autres];
      });
      setBanqueEtat((s) => ({ ...s, enCours: null, dispo: true }));
    } catch (e) {
      const code = e instanceof ErreurBanque ? e.code : "erreur";
      setBanqueEtat((s) => ({ ...s, enCours: null, dispo: code === "non_configure" ? false : s.dispo, erreur: { code, message: e.message || messageErreur(code) } }));
    }
  }, [resultat, encaissementsMois]);

  // démarre une connexion : soit redirection vers le consentement (OAuth),
  // soit, pour un compte marchand (CinetPay), synchronisation directe.
  const connecterApi = useCallback(async (fournisseurId) => {
    setBanqueEtat((s) => ({ ...s, enCours: fournisseurId, erreur: null }));
    try {
      const r = await demarrerConnexion(fournisseurId); // retour = page courante
      if (r.mode === "direct") { setBanqueEtat((s) => ({ ...s, enCours: null })); return syncApi(fournisseurId); }
      window.location.assign(r.url); // quitte l'app vers la page de consentement sécurisée
    } catch (e) {
      const code = e instanceof ErreurBanque ? e.code : "erreur";
      setBanqueEtat((s) => ({ ...s, enCours: null, dispo: code === "non_configure" ? false : s.dispo, erreur: { code, message: e.message || messageErreur(code) } }));
    }
  }, [syncApi]);

  const resyncApi = useCallback((fournisseurId) => { syncApi(fournisseurId); }, [syncApi]);
  const deconnecterApi = useCallback(async (fournisseurId) => {
    setConnecteurs((cs) => cs.filter((c) => c.fournisseur !== fournisseurId)); // retrait optimiste
    try { await deconnecterSource(fournisseurId); } catch { rafraichirConnexions(); }
  }, [rafraichirConnexions]);

  // au premier affichage de l'app : lire les sources déjà connectées, et traiter un éventuel retour OAuth
  const retourTraite = useRef(false);
  useEffect(() => {
    rafraichirConnexions();
    if (retourTraite.current) return;
    const retour = lireRetourOAuth();
    if (!retour) return;
    retourTraite.current = true;
    if (retour.statut === "ok" && retour.fournisseur) { syncApi(retour.fournisseur); }
    else if (retour.statut !== "ok") setBanqueEtat((s) => ({ ...s, erreur: { code: "refus", message: messageErreur("refus") } }));
  }, [rafraichirConnexions, syncApi]);

  // recommandations : envoi par l'institution, lecture et réponse par la PME
  const inst = INSTITUTIONS.find((i) => i.id === instActive);
  const modelesInst = useMemo(() => ({ ...MODELES_DEFAUT, ...(modeles[instActive] || {}) }), [modeles, instActive]);
  const notifsInst = useMemo(() => notifs.filter((n) => n.inst === instActive), [notifs, instActive]);
  const notifsPME = useMemo(() => notifs.filter((n) => n.empId === 0), [notifs]);
  // Badge cloche : en mode réel, compte les recommandations non lues (status 'sent')
  // du côté PME ; rafraîchi au changement d'onglet (après lecture, le compte retombe).
  const [nonLuesReel, setNonLuesReel] = useState(0);
  useEffect(() => {
    if (!(compteReel && orgPME)) { setNonLuesReel(0); return; }
    let vivant = true;
    listerRecommandations(orgPME.id)
      .then((r) => { if (vivant) setNonLuesReel((r.recommendations || []).filter((x) => x.pme_org_id === orgPME.id && x.status === "sent").length); })
      .catch(() => {});
    return () => { vivant = false; };
  }, [compteReel, orgPME, pmeVue]);
  const nonLues = (compteReel && orgPME) ? nonLuesReel : notifsPME.filter((n) => n.statut === "Envoyée").length;
  const reponsesAttente = notifsInst.filter((n) => n.statut === "Réponse reçue").length;
  const majNotif = (id, f) => setNotifs((ns) => ns.map((n) => (n.id === id ? f(n) : n)));
  const etape = (n, statut, par) => ({ ...n, statut, historique: [...n.historique, { statut, le: new Date(), par }] });
  const envoyerNotif = (e, c) => { const le = new Date(); setNotifs((ns) => [{ id: le.getTime(), inst: instActive, instNom, empId: e.id, empNom: e.nom, simule: !e.isFocus, ...c, actions: c.actions.map((texte) => ({ texte, fait: false })), envoyeLe: le, statut: "Envoyée", reponse: null, historique: [{ statut: "Envoyée", le, par: c.conseiller || instNom }] }, ...ns]); };
  const lireNotif = (id) => majNotif(id, (n) => (n.statut === "Envoyée" ? etape(n, "Lue", n.empNom) : n));
  const repondreNotif = (id, type, texte) => majNotif(id, (n) => ({ ...etape(n, "Réponse reçue", n.empNom), reponse: { type, texte, le: new Date() } }));
  const cocherAction = (id, i) => majNotif(id, (n) => ({ ...n, actions: n.actions.map((a, j) => (j === i ? { ...a, fait: !a.fait } : a)) }));
  const cloturerNotif = (id, statut) => majNotif(id, (n) => etape(n, statut, n.conseiller || n.instNom));
  const setModele = (cle, m) => setModeles((ms) => ({ ...ms, [instActive]: { ...(ms[instActive] || {}), [cle]: m } }));
  const resetModele = (cle) => setModeles((ms) => { const { [cle]: _retire, ...reste } = ms[instActive] || {}; return { ...ms, [instActive]: reste }; });

  return (
    <DeviseContext.Provider value={formats}>
    <AujourdhuiContext.Provider value={horloge}>
    <div style={{ background: C.canvas, minHeight: "100vh", color: C.ink }} className="font-sans antialiased">
      <header style={{ background: C.ink }} className="px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-white">
            {(espace === "pme" ? logoPME : logoInst)
              ? <img src={espace === "pme" ? logoPME : logoInst} alt="" className="h-9 w-9 shrink-0 rounded-lg bg-white object-contain" />
              : <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: C.teal }}>{espace === "pme" ? <Store size={18} /> : <Landmark size={18} />}</div>}
            <div><div className="text-[15px] font-bold leading-tight">{espace === "pme" ? (importe ? nomFocus : ((branding.pme.nom || "").trim() || "Espace PME")) : (instReel ? orgINST.nom : "Espace institution")}</div>
              <div className="text-[11px]" style={{ color: "#9AA7B8" }}>{espace === "pme" ? "Trésorerie & financement" : "VIGIE — risque de portefeuille"}</div></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setVueReglages((v) => !v)} aria-pressed={vueReglages} aria-label="Réglages" title="Réglages : nom, logo, saisons de baisse" className="grid h-8 w-8 place-items-center rounded-lg" style={{ background: vueReglages ? "#fff" : "#1C2E44" }}><Settings size={15} style={{ color: vueReglages ? C.ink : "#9AA7B8" }} /></button>
          <div className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs" style={{ background: "#1C2E44", color: "#9AA7B8" }} title="Date et heure actuelles : alertes, prévisions et contrôles sont calculés par rapport à elles">
            <CalendarDays size={14} /><span className="font-semibold text-white">{maintenant.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</span><span className="hidden sm:inline">· {maintenant.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
          </div>
          {espace === "pme" && (importe || nonLues > 0) && (
            <button onClick={() => { setVueReglages(false); setPmeVue("recommandations"); }} aria-label={nonLues ? `${nonLues} recommandation(s) non lue(s)` : "Recommandations"} className="relative grid h-8 w-8 place-items-center rounded-lg" style={{ background: "#1C2E44" }}>
              <Bell size={15} style={{ color: nonLues ? "#fff" : "#9AA7B8" }} />
              {nonLues > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-[16px] place-items-center rounded-full px-1 text-[10px] font-bold text-white" style={{ background: C.rouge }}>{nonLues}</span>}
            </button>
          )}
          <label className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5" style={{ background: "#1C2E44" }} title={devise === "XOF" ? "Afficher les montants dans une autre devise" : texteTaux(devise)}>
            <Coins size={14} style={{ color: "#9AA7B8" }} /><span className="sr-only">Devise d'affichage</span>
            <select value={devise} onChange={(e) => setDevise(e.target.value)} className="max-w-[9.5rem] bg-transparent text-xs font-semibold text-white outline-none">
              {GROUPES_DEVISES.map(([groupe, codes]) => <optgroup key={groupe} label={groupe} style={{ color: C.ink }}>{codes.map((c) => <option key={c} value={c} style={{ color: C.ink }}>{DEVISES[c].sym} · {DEVISES[c].nom}</option>)}</optgroup>)}
            </select>
          </label>
          <div className="flex rounded-lg p-1" style={{ background: "#1C2E44" }}>
            {[["pme", "Espace PME", Store], ["inst", "Espace Institution", Landmark]].map(([id, lbl, Ic]) => (
              <button key={id} onClick={() => { setEspace(id); setVueReglages(false); }} className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold" style={{ background: espace === id ? "#fff" : "transparent", color: espace === id ? C.ink : "#9AA7B8" }}><Ic size={14} /><span className="hidden sm:inline">{lbl}</span></button>
            ))}
          </div>
          </div>
        </div>
      </header>

      {espace === "pme" && (
        <nav className="sticky top-0 z-10 border-b bg-white/90 backdrop-blur" style={{ borderColor: C.hairline }}>
          <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-3 sm:px-8">
            {[["import", "Import", UploadCloud], ["tresorerie", "Ma trésorerie", HeartPulse], ["analyse", "Analyse", Activity], ["rapprochement", "Rapprochement", GitCompareArrows], ["anomalies", "Anomalies", Search], ["financement", "Mon financement", ShieldCheck], ["recommandations", "Recommandations", Bell], ...(orgPME ? [["partages", "Partages", Link2], ["connecteurs", "Connecteurs", Smartphone]] : [])]
            .map(([id, lbl, Ic]) => { const actif = pmeVue === id; return (
              <button key={id} onClick={() => { setVueReglages(false); setPmeVue(id); }} className="flex items-center gap-2 whitespace-nowrap px-4 py-3 text-sm font-medium" style={{ color: actif && !vueReglages ? C.ink : C.muted, borderBottom: `2px solid ${actif && !vueReglages ? C.teal : "transparent"}` }}>
                <Ic size={16} /> {lbl}
                {id === "import" && importe && <CheckCircle2 size={13} style={{ color: C.vert }} />}
                {id === "analyse" && importe && resultat.diag.niveau !== "Sain" && <span className="rounded-full px-1.5 text-[11px] font-bold text-white" style={{ background: resultat.diag.niveau === "Alerte précoce" ? C.rouge : C.ambre }}>!</span>}
                {id === "anomalies" && importe && resultat.anomalies.total > 0 && <span className="rounded-full px-1.5 text-[11px] font-bold text-white" style={{ background: resultat.anomalies.graves > 0 ? C.rouge : C.ambre }}>{resultat.anomalies.total}</span>}
                {id === "recommandations" && nonLues > 0 && <span className="rounded-full px-1.5 text-[11px] font-bold text-white" style={{ background: C.rouge }}>{nonLues}</span>}
              </button>); })}
          </div>
        </nav>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-8">
        {espace === "pme" && compteReel && orgPME && !vueReglages && <BandeauAlertesPME org={orgPME} />}
        {devise !== deviseSource && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs" style={{ background: "#F0F5F4", border: `1px solid ${C.hairline}`, color: C.muted }}>
            <span className="flex flex-wrap items-center gap-1.5"><Coins size={13} style={{ color: C.teal }} /> Montants convertis de <span className="font-semibold" style={{ color: C.ink }}>{DEVISES[deviseSource].sym}</span> et affichés en <span className="font-semibold" style={{ color: C.ink }}>{DEVISES[devise].nom} ({DEVISES[devise].sym})</span> · {DEVISES[devise].fixe || DEVISES[deviseSource].fixe ? "parité fixe" : `taux indicatif du ${TAUX_DATE}`}</span>
            <button onClick={() => setDevise(deviseSource)} className="font-semibold" style={{ color: C.teal }}>Revenir à {DEVISES[deviseSource].sym}</button>
          </div>
        )}
        {vueReglages ? <Reglages espace={espace} branding={branding} setBranding={setBranding} instActive={instActive} instNomBase={instNomBase} saisons={saisons} setSaisons={setSaisons} onClose={() => setVueReglages(false)} />
          : espace === "pme" ? (
          pmeVue === "partages" ? (compteReel && orgPME ? <Partages org={orgPME} /> : <PromptImport goImport={() => setPmeVue("import")} />)
          : pmeVue === "connecteurs" ? (compteReel && orgPME ? <Connecteurs org={orgPME} /> : <PromptImport goImport={() => setPmeVue("import")} />)
          : pmeVue === "import" ? <Import etape={impEtape} setEtape={setImpEtape} source={source} roles={roles} setRoles={setRoles} maps={maps} setMaps={setMaps} resultat={resultat} soldeSaisi={soldeSaisi} setSoldeSaisi={setSoldeSaisi} setEntreprise={(nom) => setSource({ ...source, entreprise: nom })} erreur={erreurImport} onFichier={chargerFichier} onReset={() => { setSource(null); setImpEtape(0); setReleveAjoute(null); setErreurImport(null); }} deviseSource={deviseSource} setDeviseSource={setDeviseSource} deviseDetectee={deviseDetectee} setDevise={setDevise} goVue={setPmeVue} />
            : pmeVue === "tresorerie" ? (importe ? <Tresorerie profil={profil} moisCourant={resultat.moisCourant} nbMois={resultat.mois.length} temps={temps} /> : <PromptImport goImport={() => setPmeVue("import")} />)
            : pmeVue === "analyse" ? (importe ? <AnalyseMensuelle resultat={resultat} entreprise={nomFocus} temps={temps} saisons={saisons} onReglages={() => setVueReglages(true)} /> : <PromptImport goImport={() => setPmeVue("import")} />)
              : pmeVue === "rapprochement" ? (importe ? <Rapprochement hasReleve={hasReleve} recon={source.recon} releveAjoute={releveAjoute} releveErreur={releveErreur} onReleveFichier={chargerReleveRappro} moisCourant={resultat.moisCourant} org={compteReel && orgPME ? orgPME : null} /> : <PromptImport goImport={() => setPmeVue("import")} />)
              : pmeVue === "anomalies" ? (importe ? <Anomalies resultat={resultat} /> : <PromptImport goImport={() => setPmeVue("import")} />)
              : pmeVue === "recommandations" ? (compteReel && orgPME ? <RecommandationsReelles org={orgPME} goVue={setPmeVue} /> : importe ? <Recommandations notifs={notifsPME} onLire={lireNotif} onRepondre={repondreNotif} onCocher={cocherAction} goVue={setPmeVue} /> : <PromptImport goImport={() => setPmeVue("import")} />)
                : (importe ? <Financement profil={profil} histo={vedette.histo} goVue={setPmeVue} institutions={INSTITUTIONS} partages={partages} setPartages={setPartages} valides={valides} /> : <PromptImport goImport={() => setPmeVue("import")} />)
        ) : instReel ? <EspaceInstitutionReel org={orgINST} setDeviseSource={setDeviseSource} setDevise={setDevise} />
          : <InstitutionVide onPME={() => setEspace("pme")} />}
      </main>

      {persistEtat && <PersistBadge etat={persistEtat} />}
    </div>
    </AujourdhuiContext.Provider>
    </DeviseContext.Provider>
  );
}

/* Indicateur discret de persistance (visible seulement quand l'auth est active). */
function PersistBadge({ etat }) {
  const map = {
    hydrate: { t: "Données restaurées depuis votre espace", c: C.teal, Ic: CheckCircle2 },
    enregistre: { t: "Import enregistré — conservé à l'actualisation", c: C.vert, Ic: CheckCircle2 },
    inchange: { t: "Déjà enregistré — aucun doublon créé", c: C.muted, Ic: Info },
    erreur: { t: "Enregistrement différé (réessayez l'import)", c: C.ambre, Ic: AlertTriangle },
  };
  const m = map[etat.etat] || map.enregistre;
  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-full border bg-white/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur" style={{ borderColor: C.hairline, color: C.ink }}>
      <m.Ic size={14} style={{ color: m.c }} />
      <span className="font-semibold">{m.t}</span>
    </div>
  );
}

function PromptImport({ goImport }) { return <Vide icone={UploadCloud} titre="Importez d'abord vos données" texte="Cet écran s'appuie sur votre fichier de gestion. Passez par l'onglet Import pour connecter vos ventes et dépenses." action="Aller à l'import" onAction={goImport} />; }

/* ============================================================
   Phase 3 — espace institution RÉEL & gestion des partages (PME)
   ------------------------------------------------------------
   Aucune donnée n'est inventée : l'institution ne voit que les PME
   l'ayant explicitement autorisée, et uniquement ce que l'évaluation
   officielle expose (score, état, période, instantané).
   ============================================================ */
// Montant dans la devise donnée (1:1 — on affiche la valeur telle quelle avec le bon symbole). Défaut XOF/FCFA.
const fmtMontant = (n, code = "XOF") => (n == null ? "—" : `${new Intl.NumberFormat("fr-FR").format(Math.round(Number(n) || 0))} ${(DEVISES[code] && DEVISES[code].sym) || "FCFA"}`);
const fmtMontantFCFA = (n) => fmtMontant(n, "XOF");
const ETAT_STYLE = {
  "Sain": { bg: "#ECFDF5", c: "#047857" },
  "Vigilance": { bg: "#FFFBEB", c: "#B45309" },
  "Alerte précoce": { bg: "#FEF2F2", c: C.rouge },
};
const EtatPuce = ({ etat }) => { const s = ETAT_STYLE[etat] || { bg: C.canvas, c: C.muted }; return <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: s.bg, color: s.c }}>{etat || "—"}</span>; };
const ALERTE_STYLE = { haute: { bg: "#FEF2F2", c: C.rouge }, moyenne: { bg: "#FFFBEB", c: "#B45309" }, faible: { bg: C.canvas, c: C.muted } };
const AlertePuce = ({ severity }) => { const s = ALERTE_STYLE[severity] || ALERTE_STYLE.faible; return <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: s.bg, color: s.c }}><ShieldAlert size={11} /> Alerte</span>; };
const dateFR = (iso) => { try { return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }); } catch { return "—"; } };

function InstitutionVide({ onPME }) {
  return <Vide icone={Landmark} titre="Aucune institution rattachée à votre compte" texte="Votre compte n'est membre d'aucune organisation de type institution. Si vous gérez une PME, revenez à l'espace PME." action="Aller à l'espace PME" onAction={onPME} />;
}

function EspaceInstitutionReel({ org, setDeviseSource, setDevise }) {
  const [liste, setListe] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [sel, setSel] = useState(null);

  useEffect(() => {
    let vivant = true;
    portefeuilleInstitution(org.id)
      .then((r) => { if (vivant) setListe(r.portefeuille || []); })
      .catch((e) => { if (vivant) { setErreur(e.message || "Lecture impossible."); setListe([]); } });
    return () => { vivant = false; };
  }, [org.id]);

  // L'institution voit chaque PME dans la devise de CETTE PME : la devise source
  // suit la PME ouverte, pour que le sélecteur d'affichage convertisse correctement.
  useEffect(() => { const d = sel?.devise || "XOF"; setDeviseSource(d); setDevise(d); }, [sel, setDeviseSource, setDevise]);

  if (sel) return <FichePmeReelle institutionId={org.id} pme={sel} onBack={() => setSel(null)} />;

  return (
    <div>
      <div className="mb-5">
        <div className="text-lg font-bold" style={{ color: C.ink }}>Portefeuille — PME consentantes</div>
        <p className="mt-1 text-sm" style={{ color: C.muted }}>Seules les PME qui ont accordé un partage à <span className="font-semibold">{org.nom}</span> apparaissent ici. Les accès sont contrôlés côté serveur ; une révocation les retire immédiatement.</p>
      </div>
      {erreur && <div className="mb-4 rounded-lg px-3 py-2 text-xs" style={{ background: "#FEF2F2", color: C.rouge }}>{erreur}</div>}
      {liste == null ? <div className="text-sm" style={{ color: C.muted }}>Chargement…</div>
        : liste.length === 0 ? <Vide icone={Building2} titre="Aucune PME ne partage encore ses données" texte="Dès qu'une PME vous accordera l'accès à ses évaluations, elle apparaîtra ici avec son dernier diagnostic." />
        : (
          <div className="grid gap-3 sm:grid-cols-2">
            {liste.map((p) => (
              <div key={p.pmeOrgId} className="rounded-2xl border bg-white p-4" style={{ borderColor: C.hairline }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-bold" style={{ color: C.ink }}>{p.nom}</div>
                    <div className="mt-0.5 text-[11px]" style={{ color: C.muted }}>Partagé depuis le {dateFR(p.depuis)}{p.expire ? ` · expire le ${dateFR(p.expire)}` : ""}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {p.alerte && <AlertePuce severity={p.alerte.severity} />}
                    {p.evaluation && <EtatPuce etat={p.evaluation.etat} />}
                  </div>
                </div>
                {p.alerte && <div className="mt-2 rounded-lg px-2.5 py-1.5 text-[11px]" style={{ background: (ALERTE_STYLE[p.alerte.severity] || ALERTE_STYLE.faible).bg, color: (ALERTE_STYLE[p.alerte.severity] || ALERTE_STYLE.faible).c }}>{p.alerte.message}</div>}
                {p.evaluation ? (
                  <div className="mt-3 flex items-end justify-between">
                    <div>
                      <div className="text-2xl font-bold" style={{ color: C.ink }}>{p.evaluation.score ?? "—"}<span className="text-sm font-medium" style={{ color: C.muted }}> /100</span></div>
                      <div className="text-[11px]" style={{ color: C.muted }}>évalué le {dateFR(p.evaluation.computed_at)}</div>
                    </div>
                    <button onClick={() => setSel(p)} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: C.hairline, color: C.ink }}>Voir <ChevronRight size={14} /></button>
                  </div>
                ) : <div className="mt-3 text-xs" style={{ color: C.muted }}>Partage accordé — évaluation pas encore calculée par la PME.</div>}
              </div>
            ))}
          </div>
        )}
    </div>
  );
}

/* ---------- institution : vues détaillées d'une PME (santé, analyses, graphiques, prévisions) ----------
   Toutes les données viennent du snapshot de l'évaluation officielle (série mensuelle agrégée +
   prévision), partagé sous le consentement 'assessments'. Aucune transaction brute n'est lue ici.
   Les montants sont formatés par useMontants (devise source = devise de la PME). */
function ResumeSante({ snap, der, montant, court }) {
  const p = snap.profil || {};
  const serie = snap.mois || [];
  const derMois = serie[serie.length - 1] || null;
  const cle = derMois?.cle;
  const etat = der.etat || derMois?.etat || "Sain";
  const score = der.score ?? derMois?.score;
  const st = ETATS_MOIS[etat] || ETATS_MOIS.Sain;
  const pic = serie.length > 1 ? serie.reduce((a, m) => (m.score > a.score ? m : a), serie[0]) : null;
  const phrases = [];
  if (pic && cle && pic.cle !== cle && pic.score > score) phrases.push(`Le score est passé de ${pic.score} (${libelleMois(pic.cle, true)}) à ${score} (${libelleMois(cle, true)}).`);
  else if (cle) phrases.push(`Score de ${score}/100 en ${libelleMois(cle, true)}.`);
  if (snap.prevision?.rupture) phrases.push(`Au rythme actuel, la trésorerie projetée passerait sous zéro dès ${snap.prevision.rupture.label}.`);
  else if (snap.joursTreso != null) phrases.push(`Environ ${snap.joursTreso} jours de trésorerie au dernier mois connu.`);
  const chiffres = [["Encaissé", p.encaisse, C.vert], ["À recevoir", p.creances, C.ambre], ["Décaissé", p.decaisse, C.rouge], ["À payer", p.dettes, C.or]];
  return (
    <div className="rounded-2xl p-5" style={{ background: st.bg, border: `1px solid ${st.bd}` }}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: st.c }}>{etat === "Sain" ? <CheckCircle2 size={16} /> : <ShieldAlert size={16} />} Santé financière · {etat}</div>
          <div className="mt-2 space-y-1 text-sm leading-relaxed" style={{ color: C.ink }}>{phrases.map((x) => <p key={x}>{x}</p>)}</div>
        </div>
        <div className="sm:text-right">{cle && <div className="text-[11px]" style={{ color: C.muted }}>Score de {libelleMois(cle)}</div>}<div className="font-serif text-4xl font-semibold tabular-nums" style={{ color: st.c }}>{score}</div>{derMois?.delta != null && <div className="text-xs"><Trend delta={derMois.delta} /> <span style={{ color: C.muted }}>sur un mois</span></div>}</div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {chiffres.map(([l, v, c]) => (
          <div key={l} className="rounded-xl bg-white/70 px-3 py-2" style={{ border: `1px solid ${st.bd}` }}>
            <div className="text-[11px]" style={{ color: C.muted }}>{l}</div>
            <div className="mt-0.5 font-semibold tabular-nums" style={{ color: c }}>{v != null ? court(v) : "—"}</div>
          </div>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] sm:grid-cols-4" style={{ color: C.muted }}>
        <div>Taux de recouvrement : <span className="font-semibold" style={{ color: C.ink }}>{p.taux != null ? pct(p.taux) : "—"}</span></div>
        <div>Marge : <span className="font-semibold" style={{ color: C.ink }}>{p.marge != null ? pct(p.marge) : "—"}</span></div>
        <div>Poids charges fixes : <span className="font-semibold" style={{ color: C.ink }}>{p.poidsFixe != null ? pct(p.poidsFixe) : "—"}</span></div>
        <div>Trésorerie dispo. : <span className="font-semibold" style={{ color: (snap.disponible ?? 0) >= 0 ? C.ink : C.rouge }}>{snap.disponible != null ? montant(snap.disponible) : "—"}</span></div>
      </div>
    </div>
  );
}

function GraphFluxScore({ serie, montant, court }) {
  if (!serie || !serie.length) return null;
  const donnees = serie.map((m) => ({ mois: libelleMois(m.cle), encaisse: m.encaisse, decaisse: m.decaisse, score: m.score, etat: m.etat }));
  const Point = ({ cx, cy, payload }) => <circle cx={cx} cy={cy} r={4} fill="#fff" stroke={(ETATS_MOIS[payload.etat] || ETATS_MOIS.Sain).c} strokeWidth={2.4} />;
  return (
    <Carte className="p-5">
      <div className="mb-1 text-sm font-semibold">Encaissements, décaissements et score</div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style={{ color: C.muted }}>
        <span className="flex items-center gap-1"><span className="h-2 w-3 rounded-sm" style={{ background: C.vert }} /> encaissé</span>
        <span className="flex items-center gap-1"><span className="h-2 w-3 rounded-sm" style={{ background: "#F2A7A7" }} /> décaissé</span>
        <span className="flex items-center gap-1"><span className="h-0.5 w-3" style={{ background: C.teal }} /> score (droite)</span>
        <span className="flex items-center gap-1"><span className="h-0 w-3 border-t border-dashed" style={{ borderColor: C.rouge }} /> seuil ({SEUIL_ALERTE})</span>
      </div>
      <ResponsiveContainer width="100%" height={240}>
        <ComposedChart data={donnees} margin={{ left: 0, right: 0, top: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#EEF0ED" vertical={false} />
          <XAxis dataKey="mois" tick={{ fontSize: 11, fill: C.ink }} axisLine={false} tickLine={false} />
          <YAxis yAxisId="m" tickFormatter={court} tick={{ fontSize: 10, fill: C.muted }} width={60} axisLine={false} tickLine={false} />
          <YAxis yAxisId="s" orientation="right" domain={[0, 100]} tick={{ fontSize: 10, fill: C.muted }} width={30} axisLine={false} tickLine={false} />
          <Tooltip formatter={(v, n) => (n === "score" ? [`${v}/100`, "Score"] : [montant(v), n === "encaisse" ? "Encaissé" : "Décaissé"])} contentStyle={{ borderRadius: 8, border: `1px solid ${C.hairline}`, fontSize: 12 }} cursor={{ fill: "#F5F6F4" }} />
          <ReferenceLine yAxisId="s" y={SEUIL_ALERTE} stroke={C.rouge} strokeDasharray="4 3" />
          <Bar yAxisId="m" dataKey="encaisse" fill={C.vert} radius={[3, 3, 0, 0]} maxBarSize={28} />
          <Bar yAxisId="m" dataKey="decaisse" fill="#F2A7A7" radius={[3, 3, 0, 0]} maxBarSize={28} />
          <Line yAxisId="s" type="monotone" dataKey="score" stroke={C.teal} strokeWidth={2.4} dot={<Point />} activeDot={{ r: 6 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </Carte>
  );
}

function SignauxMensuels({ snap }) {
  const ref = snap.signauxRef || [];
  const serie = snap.mois || [];
  if (!ref.length || !serie.length) return null;
  return (
    <Carte>
      <div className="border-b px-5 py-3" style={{ borderColor: C.hairline }}><div className="text-sm font-semibold">Les six signaux, mois par mois</div><div className="text-[11px]" style={{ color: C.muted }}>Vert : 65 et plus · ocre : 45 à 64 · rouge : moins de 45 · gris : historique insuffisant</div></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-xs">
        <thead><tr style={{ color: C.muted }}><th className="py-2 pl-5 pr-3 text-left font-semibold">Signal (poids)</th>{serie.map((m) => <th key={m.cle} className="px-1 py-2 text-center font-semibold">{libelleMois(m.cle)}</th>)}</tr></thead>
        <tbody>{ref.map((s, j) => (
          <tr key={s.nom} className="border-t" style={{ borderColor: C.hairline }}>
            <td className="whitespace-nowrap py-1.5 pl-5 pr-3 font-medium">{s.nom} <span style={{ color: C.muted }}>· {pct(s.poids)}</span></td>
            {serie.map((m) => { const x = (m.signaux || [])[j] || {}; return <td key={m.cle} className="px-1 py-1.5"><div className="rounded-md py-1 text-center font-semibold tabular-nums" title={x.neutre ? "Historique insuffisant : valeur neutre" : undefined} style={x.neutre ? { background: "#EEF0ED", color: C.muted } : { background: couleurSignal(x.score) + "1F", color: couleurSignal(x.score) }}>{x.neutre ? "n.d." : x.score}</div></td>; })}
          </tr>))}</tbody>
      </table></div>
    </Carte>
  );
}

function PrevisionInstitution({ snap, montant, court }) {
  const prevision = snap.prevision;
  if (!prevision || !prevision.futur?.length) return null;
  const serie = snap.mois || [];
  const histo = serie.slice(-3).map((m) => ({ label: libelleMois(m.cle), disponible: m.disponible }));
  const data = [...histo, ...prevision.futur.map((f) => ({ label: f.label, disponible: f.disponible, range: [f.bas, f.haut] }))];
  const borne = histo.length ? histo[histo.length - 1].label : null;
  const derF = prevision.futur[prevision.futur.length - 1];
  const fiable = (prevision.nbMois || 0) >= 3;
  return (
    <Carte className="p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold"><LineChart size={16} style={{ color: C.teal }} /> Prévision de trésorerie · N+1 → N+3</div>
        <span className="text-[11px]" style={{ color: C.muted }}>3 mois après {libelleMois(prevision.departCle)}</span>
      </div>
      <div className="mb-3 text-[11px] leading-relaxed" style={{ color: C.muted }}>Tendance des encaissements et décaissements récents, prolongée mois par mois et corrigée des saisons déclarées par la PME. La zone claire est la fourchette probable (l'incertitude grandit avec l'horizon).</div>
      {!fiable && <div className="mb-3 rounded-lg p-2.5 text-[11px]" style={{ background: "#FFFBEB", color: C.ambre }}>Prévision établie sur {pluriel(prevision.nbMois || 0, "mois")} d'historique seulement : elle se précisera avec davantage de mois.</div>}
      <ResponsiveContainer width="100%" height={220}>
        <ComposedChart data={data} margin={{ left: 0, right: 8, top: 6, bottom: 0 }}>
          <defs><linearGradient id="gprevInst" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.teal} stopOpacity={0.2} /><stop offset="100%" stopColor={C.teal} stopOpacity={0.04} /></linearGradient></defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#EEF0ED" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.ink }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={court} tick={{ fontSize: 10, fill: C.muted }} width={60} axisLine={false} tickLine={false} />
          <Tooltip formatter={(v, n) => (n === "range" ? null : [montant(v), "Trésorerie projetée"])} contentStyle={{ borderRadius: 8, border: `1px solid ${C.hairline}`, fontSize: 12 }} />
          <ReferenceLine y={0} stroke={C.rouge} strokeDasharray="4 3" />
          {borne && <ReferenceLine x={borne} stroke={C.muted} strokeDasharray="3 3" label={{ value: "dernier mois connu", position: "insideTopRight", fontSize: 10, fill: C.muted }} />}
          <Area dataKey="range" name="range" stroke="none" fill="url(#gprevInst)" connectNulls={false} legendType="none" isAnimationActive={false} />
          <Line type="monotone" dataKey="disponible" name="Trésorerie projetée" stroke={C.teal} strokeWidth={2.4} dot={{ r: 3, fill: C.teal }} />
        </ComposedChart>
      </ResponsiveContainer>
      {prevision.rupture
        ? <div className="mt-3 flex items-start gap-2 rounded-lg p-3 text-sm" style={{ background: "#FEF2F2", border: "1px solid #FECACA" }}><AlertTriangle size={16} className="mt-0.5 shrink-0" style={{ color: C.rouge }} /><span>Au rythme actuel, la trésorerie projetée passerait sous zéro dès <span className="font-semibold">{prevision.rupture.label}</span> ({montant(prevision.rupture.disponible)}). C'est un sujet à aborder avec la PME.</span></div>
        : <div className="mt-3 text-sm" style={{ color: C.muted }}>Trésorerie projetée fin {derF.label} : <span className="font-semibold" style={{ color: derF.disponible >= 0 ? C.teal : C.rouge }}>{montant(derF.disponible)}</span> · fourchette probable {court(derF.bas)} à {court(derF.haut)}.</div>}
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[520px] text-sm">
        <thead><tr className="text-left text-[11px]" style={{ color: C.muted }}>{["Horizon", "Mois", "Encaissements", "Décaissements", "Solde", "Trésorerie projetée"].map((h, i) => <th key={h} className={"px-3 py-2 font-semibold " + (i === 0 ? "pl-0" : "") + (i >= 2 ? " text-right" : "")}>{h}</th>)}</tr></thead>
        <tbody>{prevision.futur.map((f) => (
          <tr key={f.cle} className="border-t" style={{ borderColor: C.hairline }}>
            <td className="py-2.5 pr-3 font-semibold" style={{ color: C.teal }}>{f.horizon}</td>
            <td className="px-3 whitespace-nowrap">{f.label}</td>
            <td className="px-3 text-right tabular-nums" style={{ color: C.vert }}>{court(f.encaisse)}</td>
            <td className="px-3 text-right tabular-nums" style={{ color: C.rouge }}>{court(f.decaisse)}</td>
            <td className="px-3 text-right tabular-nums" style={{ color: f.net >= 0 ? C.ink : C.rouge }}>{f.net > 0 ? "+" : ""}{court(f.net)}</td>
            <td className="px-3 text-right tabular-nums font-semibold" style={{ color: f.disponible >= 0 ? C.ink : C.rouge }}>{court(f.disponible)}</td>
          </tr>))}</tbody>
      </table></div>
    </Carte>
  );
}

function FichePmeReelle({ institutionId, pme, onBack }) {
  const { montant, court } = useMontants(); // formate dans la devise d'affichage, convertie depuis la devise de la PME (devise source = pme.devise)
  const [data, setData] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [alertes, setAlertes] = useState([]);
  useEffect(() => {
    let vivant = true;
    pmeAutorisee(institutionId, pme.pmeOrgId)
      .then((r) => { if (vivant) setData(r); })
      .catch((e) => { if (vivant) setErreur(e.code === "consentement" ? "Le consentement de cette PME n'est plus actif." : (e.message || "Accès impossible.")); });
    listerAlertes(pme.pmeOrgId, true).then((r) => { if (vivant) setAlertes(r.alertes || []); }).catch(() => {});
    return () => { vivant = false; };
  }, [institutionId, pme.pmeOrgId]);

  const evals = data?.evaluations || [];
  const dernier = evals[0] || pme.evaluation || null;
  const snap = dernier?.snapshot || {};
  const detaille = Array.isArray(snap.mois) && snap.mois.length > 0; // évaluation enrichie : série mensuelle + prévision partagées

  return (
    <div>
      <button onClick={onBack} className="mb-4 inline-flex items-center gap-1 text-sm font-semibold" style={{ color: C.teal }}><ArrowLeft size={16} /> Portefeuille</button>
      <div className="flex items-center justify-between gap-3">
        <div className="text-lg font-bold" style={{ color: C.ink }}>{pme.nom}</div>
        {dernier && <EtatPuce etat={dernier.etat} />}
      </div>
      {erreur && <div className="mt-4 rounded-lg px-3 py-2 text-xs" style={{ background: "#FEF2F2", color: C.rouge }}>{erreur}</div>}
      {!erreur && data == null && <div className="mt-4 text-sm" style={{ color: C.muted }}>Chargement…</div>}

      {alertes.length > 0 && (
        <div className="mt-4 space-y-2">
          {alertes.map((a) => { const s = ALERTE_STYLE[a.severity] || ALERTE_STYLE.faible; return (
            <div key={a.id} className="flex items-start gap-2 rounded-xl border px-3 py-2 text-sm" style={{ borderColor: C.hairline, background: s.bg }}>
              <ShieldAlert size={15} style={{ color: s.c }} className="mt-0.5 shrink-0" />
              <div><div className="font-semibold" style={{ color: s.c }}>Alerte précoce</div><div className="text-[13px]" style={{ color: C.ink }}>{a.message}</div><div className="mt-0.5 text-[11px]" style={{ color: C.muted }}>{dateFR(a.created_at)}</div></div>
            </div>); })}
        </div>
      )}

      {dernier && detaille && (
        <div className="mt-5 space-y-5">
          <ResumeSante snap={snap} der={dernier} montant={montant} court={court} />
          <GraphFluxScore serie={snap.mois} montant={montant} court={court} />
          <SignauxMensuels snap={snap} />
          <PrevisionInstitution snap={snap} montant={montant} court={court} />
        </div>
      )}

      {dernier && !detaille && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Stat libelle="Score" valeur={`${dernier.score ?? "—"} /100`} />
          <Stat libelle="Trésorerie disponible" valeur={snap.disponible != null ? montant(snap.disponible) : "—"} />
          <Stat libelle="Jours de trésorerie" valeur={snap.joursTreso != null ? `${snap.joursTreso} j` : "—"} />
        </div>
      )}

      {evals.length > 0 && (
        <div className="mt-6">
          <div className="mb-2 text-sm font-bold" style={{ color: C.ink }}>Historique des évaluations</div>
          <div className="overflow-hidden rounded-2xl border bg-white" style={{ borderColor: C.hairline }}>
            <table className="w-full text-sm">
              <thead><tr style={{ color: C.muted }} className="text-left text-xs">
                <th className="px-3 py-2 font-semibold">Évalué le</th><th className="px-3 py-2 font-semibold">Période</th><th className="px-3 py-2 font-semibold">Score</th><th className="px-3 py-2 font-semibold">État</th>
              </tr></thead>
              <tbody>
                {evals.map((e) => (
                  <tr key={e.id} className="border-t" style={{ borderColor: C.hairline }}>
                    <td className="px-3 py-2">{dateFR(e.computed_at)}</td>
                    <td className="px-3 py-2" style={{ color: C.muted }}>{e.period_start ? `${dateFR(e.period_start)} → ${dateFR(e.period_end)}` : "—"}</td>
                    <td className="px-3 py-2 font-semibold">{e.score ?? "—"}</td>
                    <td className="px-3 py-2"><EtatPuce etat={e.etat} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px]" style={{ color: C.muted }}>Chaque évaluation est historisée avec sa version de modèle : deux dates successives expliquent l'évolution du risque.</p>
        </div>
      )}

      {!detaille && (data?.indicateurs || []).length > 0 && (
        <div className="mt-6">
          <div className="mb-2 text-sm font-bold" style={{ color: C.ink }}>Signaux du dernier diagnostic</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {data.indicateurs.map((s, i) => (
              <div key={i} className="flex items-center justify-between rounded-lg border bg-white px-3 py-2 text-sm" style={{ borderColor: C.hairline }}>
                <span style={{ color: C.muted }}>{s.name}</span><span className="font-semibold tabular-nums" style={{ color: couleurSignal(s.value) }}>{s.value}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px]" style={{ color: C.muted }}>Analyses détaillées, graphiques et prévisions disponibles dès que la PME aura recalculé son évaluation (nouvel import).</p>
        </div>
      )}

      <BlocRecommandationsInstitution institutionId={institutionId} pme={pme} assessmentId={evals[0]?.id} />
    </div>
  );
}

/* ---------- institution : émettre une recommandation vers une PME (réel, POST) ---------- */
function BlocRecommandationsInstitution({ institutionId, pme, assessmentId }) {
  const [envois, setEnvois] = useState(null);
  const [ouvert, setOuvert] = useState(false);
  const [niveau, setNiveau] = useState("Conseil");
  const [titre, setTitre] = useState("");
  const [message, setMessage] = useState("");
  const [actionsTxt, setActionsTxt] = useState("");
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState(null);
  const [ok, setOk] = useState(false);

  const charger = useCallback(() => {
    let vivant = true;
    listerRecommandations(institutionId)
      .then((r) => { if (vivant) setEnvois((r.recommendations || []).filter((x) => x.pme_org_id === pme.pmeOrgId)); })
      .catch(() => { if (vivant) setEnvois([]); });
    return () => { vivant = false; };
  }, [institutionId, pme.pmeOrgId]);
  useEffect(charger, [charger]);

  const envoyer = async () => {
    if (!titre.trim() || busy) return;
    setBusy(true); setErreur(null); setOk(false);
    try {
      const actions = actionsTxt.split("\n").map((s) => s.trim()).filter(Boolean);
      await envoyerRecommandation({ pmeOrgId: pme.pmeOrgId, institutionOrgId: institutionId, assessmentId: assessmentId || undefined, title: titre.trim(), body: message.trim() || undefined, actions: actions.length ? actions : undefined, level: niveau });
      setOk(true); setTitre(""); setMessage(""); setActionsTxt(""); setNiveau("Conseil"); setOuvert(false);
      charger();
    } catch (e) {
      setErreur(e.code === "role" ? "Votre rôle ne permet pas d'émettre une recommandation." : (e.message || "Envoi impossible."));
    } finally { setBusy(false); }
  };

  return (
    <div className="mt-8 border-t pt-6" style={{ borderColor: C.hairline }}>
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm font-bold" style={{ color: C.ink }}>Recommandations à {pme.nom}</div>
        {!ouvert && <button onClick={() => { setOuvert(true); setOk(false); }} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white" style={{ background: C.ink }}><Send size={14} /> Nouvelle recommandation</button>}
      </div>

      {ok && <div className="mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-sm" style={{ background: "#ECFDF5", color: C.vert }}><CheckCircle2 size={15} /> Recommandation envoyée — la PME la verra dans son espace.</div>}
      {erreur && <div className="mt-3 rounded-lg px-3 py-2 text-xs" style={{ background: "#FEF2F2", color: C.rouge }}>{erreur}</div>}

      {ouvert && (
        <div className="mt-3 space-y-3 rounded-2xl border p-4" style={{ borderColor: C.hairline }}>
          <div className="flex flex-wrap gap-1.5">{Object.keys(NIVEAUX).map((k) => (
            <button key={k} onClick={() => setNiveau(k)} className="rounded-full border px-3 py-1 text-xs font-semibold" style={{ borderColor: niveau === k ? NIVEAUX[k].c : C.hairline, background: niveau === k ? NIVEAUX[k].bg : "#fff", color: niveau === k ? NIVEAUX[k].c : C.muted }}>{k}</button>))}</div>
          <input value={titre} onChange={(e) => setTitre(e.target.value)} placeholder="Titre (ex. Renforcer votre trésorerie avant la saison basse)" className={CHAMP} style={{ borderColor: C.hairline }} />
          <textarea rows={4} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Message : votre analyse et vos conseils, à partir des données partagées." className={CHAMP} style={{ borderColor: C.hairline }} />
          <textarea rows={3} value={actionsTxt} onChange={(e) => setActionsTxt(e.target.value)} placeholder="Actions proposées — une par ligne (facultatif)" className={CHAMP} style={{ borderColor: C.hairline }} />
          <div className="flex justify-end gap-2">
            <button onClick={() => { setOuvert(false); setErreur(null); }} className="rounded-lg border px-3 py-1.5 text-xs font-medium" style={{ borderColor: C.hairline }}>Annuler</button>
            <button onClick={envoyer} disabled={!titre.trim() || busy} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40" style={{ background: C.ink }}>{busy ? "Envoi…" : "Envoyer"}</button>
          </div>
        </div>
      )}

      {envois == null ? <div className="mt-3 text-xs" style={{ color: C.muted }}>Chargement…</div>
        : envois.length === 0 ? <div className="mt-3 text-xs" style={{ color: C.muted }}>Aucune recommandation envoyée à cette PME pour l'instant.</div>
        : (
          <div className="mt-3 space-y-2">{envois.map((r) => (
            <div key={r.id} className="rounded-xl border bg-white p-3" style={{ borderColor: C.hairline }}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]"><NiveauChip niveau={NIVEAUX[r.level] ? r.level : "Conseil"} /><span style={{ color: C.muted }}>{dateFR(r.sent_at)}</span>{r.status && r.status !== "sent" && <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold" style={{ background: "#F0F5F4", color: C.teal }}>{STATUT_RECO[r.status] || r.status}</span>}</div>
              <div className="mt-1 text-sm font-semibold" style={{ color: C.ink }}>{r.title || "Sans titre"}</div>
              {r.body && <p className="mt-1 whitespace-pre-line text-[13px]" style={{ color: C.muted }}>{r.body}</p>}
              {(() => { const rep = [...(r.events || [])].reverse().find((e) => e.event === "reply"); return rep ? (<div className="mt-2 rounded-lg p-2 text-[12px]" style={{ background: C.canvas }}><span className="font-semibold" style={{ color: C.ink }}>Réponse de la PME</span>{rep.payload?.texte && <p className="mt-0.5 whitespace-pre-line" style={{ color: C.muted }}>{rep.payload.texte}</p>}</div>) : null; })()}
            </div>))}</div>
        )}
    </div>
  );
}

function Stat({ libelle, valeur }) {
  return <div className="rounded-2xl border bg-white p-4" style={{ borderColor: C.hairline }}><div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>{libelle}</div><div className="mt-1 text-lg font-bold" style={{ color: C.ink }}>{valeur}</div></div>;
}

function BandeauAlertesPME({ org }) {
  const [alertes, setAlertes] = useState([]);
  const [busy, setBusy] = useState(null); // id en cours d'acquittement
  useEffect(() => {
    let vivant = true;
    listerAlertes(org.id, true).then((r) => { if (vivant) setAlertes(r.alertes || []); }).catch(() => {});
    return () => { vivant = false; };
  }, [org.id]);

  async function acquitter(a) {
    setBusy(a.id);
    try { await acquitterAlerte({ orgId: org.id, alertId: a.id }); setAlertes((xs) => xs.filter((x) => x.id !== a.id)); }
    catch { /* on laisse l'alerte affichée si l'acquittement échoue */ }
    finally { setBusy(null); }
  }

  if (!alertes.length) return null;
  return (
    <div className="mb-5 space-y-2">
      {alertes.map((a) => { const s = ALERTE_STYLE[a.severity] || ALERTE_STYLE.faible; return (
        <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3" style={{ borderColor: C.hairline, background: s.bg }}>
          <div className="flex items-start gap-2">
            <ShieldAlert size={16} style={{ color: s.c }} className="mt-0.5 shrink-0" />
            <div>
              <div className="text-sm font-bold" style={{ color: s.c }}>Alerte précoce sur votre trésorerie</div>
              <div className="text-[13px]" style={{ color: C.ink }}>{a.message}</div>
              <div className="mt-0.5 text-[11px]" style={{ color: C.muted }}>Détectée le {dateFR(a.created_at)} · visible par les institutions que vous avez autorisées.</div>
            </div>
          </div>
          <button onClick={() => acquitter(a)} disabled={busy === a.id} className="inline-flex items-center gap-1 rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ borderColor: C.hairline, color: C.ink }}>
            <CheckCircle2 size={13} style={{ color: C.teal }} /> {busy === a.id ? "…" : "J'ai pris connaissance"}
          </button>
        </div>); })}
    </div>
  );
}

function Connecteurs({ org }) {
  const peut = ["owner", "finance_manager"].includes(org.role);
  const [liste, setListe] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [ok, setOk] = useState(null);
  const [busy, setBusy] = useState(false);
  const [site, setSite] = useState("");
  const [apikey, setApikey] = useState("");

  const recharger = useCallback(async () => {
    try { const r = await listerIntegrations(org.id); setListe(r.integrations || []); }
    catch (e) { setErreur(e.message || "Lecture impossible."); setListe([]); }
  }, [org.id]);
  useEffect(() => { recharger(); }, [recharger]);

  async function soumettre(e) {
    e.preventDefault(); setErreur(null); setOk(null); setBusy(true);
    try {
      if (!site.trim() || !apikey.trim()) throw new Error("Renseignez l'identifiant de site et la clé API CinetPay.");
      await enregistrerIntegration({ orgId: org.id, externalSiteId: site.trim(), apikey: apikey.trim() });
      setApikey(""); setSite("");                 // la clé ne reste jamais côté navigateur
      setOk("Compte marchand connecté. La clé est chiffrée côté serveur et ne sera plus réaffichée.");
      await recharger();
    } catch (ex) {
      setErreur(
        ex.code === "site_pris" ? "Ce compte marchand est déjà rattaché à une autre organisation."
        : ex.code === "chiffrement_indisponible" ? "Le serveur n'est pas configuré pour stocker la clé en sécurité (VIGIE_ENC_KEY)."
        : ex.code === "role" ? "Votre rôle ne permet pas de connecter un compte marchand."
        : ex.message || "Connexion impossible."
      );
    } finally { setBusy(false); }
  }
  async function revoquer(i) {
    setBusy(true); setErreur(null); setOk(null);
    try { await revoquerIntegration({ orgId: org.id, integrationId: i.id }); await recharger(); }
    catch (ex) { setErreur(ex.message || "Révocation impossible."); }
    finally { setBusy(false); }
  }

  const champ = "w-full rounded-lg border px-3 py-2 text-sm outline-none";
  return (
    <div>
      <div className="mb-5">
        <div className="text-lg font-bold" style={{ color: C.ink }}>Connecteurs d'encaissement</div>
        <p className="mt-1 text-sm" style={{ color: C.muted }}>Connectez votre compte marchand CinetPay : vos encaissements mobile money alimentent alors automatiquement votre trésorerie. Votre clé API est <span className="font-semibold">chiffrée côté serveur</span> et n'est jamais réaffichée.</p>
      </div>
      {erreur && <div className="mb-4 rounded-lg px-3 py-2 text-xs" style={{ background: "#FEF2F2", color: C.rouge }}>{erreur}</div>}
      {ok && <div className="mb-4 flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ background: "#ECFDF5", color: "#047857" }}><CheckCircle2 size={14} /> {ok}</div>}

      {peut ? (
        <form onSubmit={soumettre} className="mb-6 rounded-2xl border bg-white p-4" style={{ borderColor: C.hairline }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: C.muted }}>Identifiant de site (site_id CinetPay)</label>
              <input value={site} onChange={(e) => setSite(e.target.value)} inputMode="numeric" placeholder="ex. 105890XX" className={champ} style={{ borderColor: C.hairline }} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: C.muted }}>Clé API (secret)</label>
              <input type="password" autoComplete="off" value={apikey} onChange={(e) => setApikey(e.target.value)} placeholder="collez votre clé API" className={champ} style={{ borderColor: C.hairline }} />
            </div>
          </div>
          <div className="mt-2 flex items-start gap-1.5 text-[11px]" style={{ color: C.muted }}><ShieldCheck size={13} style={{ color: C.teal }} className="mt-0.5 shrink-0" /> La clé transite une seule fois (HTTPS), est chiffrée au repos (AES-256-GCM) et ne quitte jamais le serveur. Déclarez l'URL <code>/api/banque/notify</code> comme <code>notify_url</code> dans CinetPay.</div>
          <button type="submit" disabled={busy} className="mt-4 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ background: C.ink }}><Plus size={15} /> {busy ? "Connexion…" : "Connecter le compte marchand"}</button>
        </form>
      ) : (
        <div className="mb-6 rounded-lg px-3 py-2 text-xs" style={{ background: C.canvas, border: `1px solid ${C.hairline}`, color: C.muted }}>Seul un responsable (propriétaire ou direction financière) peut connecter un compte marchand. Vous pouvez consulter les comptes connectés ci-dessous.</div>
      )}

      <div className="text-sm font-bold" style={{ color: C.ink }}>Comptes connectés</div>
      {liste == null ? <div className="mt-2 text-sm" style={{ color: C.muted }}>Chargement…</div>
        : liste.length === 0 ? <div className="mt-2 text-sm" style={{ color: C.muted }}>Aucun compte marchand connecté pour l'instant.</div>
        : (
          <div className="mt-2 space-y-2">
            {liste.map((i) => { const actif = i.status === "active"; return (
              <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white px-4 py-3" style={{ borderColor: C.hairline }}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Smartphone size={14} style={{ color: C.teal }} />
                    <span className="font-semibold" style={{ color: C.ink }}>CinetPay · site {i.external_site_id}</span>
                    <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: actif ? "#ECFDF5" : C.canvas, color: actif ? "#047857" : C.muted }}>{actif ? "Actif" : "Révoqué"}</span>
                  </div>
                  <div className="mt-1 text-[11px]" style={{ color: C.muted }}>{i.credentials_added_at ? `Clé enregistrée le ${dateFR(i.credentials_added_at)}` : "—"}</div>
                </div>
                {peut && actif && <button onClick={() => revoquer(i)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ borderColor: C.hairline, color: C.rouge }}><Ban size={13} /> Révoquer</button>}
              </div>); })}
          </div>
        )}

      <RapprochementVersements org={org} peut={peut} />
    </div>
  );
}

function RapprochementVersements({ org, peut }) {
  const moisCourant = new Date().toISOString().slice(0, 7);
  const [mois, setMois] = useState(moisCourant);
  const [rap, setRap] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ref, setRef] = useState("");
  const [net, setNet] = useState("");
  const [frais, setFrais] = useState("");
  const [le, setLe] = useState("");

  const recharger = useCallback(async () => {
    try { const r = await lireRapprochement(org.id, mois); setRap(r.rapprochement); setErreur(null); }
    catch (e) { setErreur(e.message || "Lecture impossible."); setRap(null); }
  }, [org.id, mois]);
  useEffect(() => { recharger(); }, [recharger]);

  async function soumettre(e) {
    e.preventDefault(); setErreur(null); setBusy(true);
    try {
      if (!ref.trim() || net === "") throw new Error("Référence et montant net requis.");
      await enregistrerVersement({ orgId: org.id, providerRef: ref.trim(), netAmount: Number(net), fees: frais === "" ? null : Number(frais), settledOn: le || null });
      setRef(""); setNet(""); setFrais(""); setLe("");
      await recharger();
    } catch (ex) { setErreur(ex.message || "Enregistrement impossible."); }
    finally { setBusy(false); }
  }

  const champ = "w-full rounded-lg border px-3 py-2 text-sm outline-none";
  return (
    <div className="mt-8 border-t pt-6" style={{ borderColor: C.hairline }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-bold" style={{ color: C.ink }}>Rapprochement des versements</div>
          <p className="mt-0.5 text-[12px]" style={{ color: C.muted }}>Confronte vos encaissements CinetPay au net réellement reversé sur votre compte (frais de l'agrégateur compris).</p>
        </div>
        <input type="month" value={mois} onChange={(e) => setMois(e.target.value)} className="rounded-lg border px-3 py-1.5 text-sm" style={{ borderColor: C.hairline }} />
      </div>
      {erreur && <div className="mt-3 rounded-lg px-3 py-2 text-xs" style={{ background: "#FEF2F2", color: C.rouge }}>{erreur}</div>}

      {rap && (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <Stat libelle="Encaissé (brut)" valeur={fmtMontantFCFA(rap.brut)} />
            <Stat libelle="Reversé (net)" valeur={fmtMontantFCFA(rap.net)} />
            <Stat libelle="Frais agrégateur" valeur={fmtMontantFCFA(rap.frais)} />
            <Stat libelle="Non encore reversé" valeur={fmtMontantFCFA(rap.ecart)} />
          </div>
          <div className="mt-1.5 text-[11px]" style={{ color: C.muted }}>{rap.nbEncaissements} encaissement(s) · {rap.nbVersements} versement(s). L'écart est indicatif : les versements retardent les encaissements.</div>
          {rap.versements?.length > 0 && (
            <div className="mt-3 overflow-hidden rounded-xl border bg-white" style={{ borderColor: C.hairline }}>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs" style={{ color: C.muted }}><th className="px-3 py-2 font-semibold">Référence</th><th className="px-3 py-2 font-semibold">Net</th><th className="px-3 py-2 font-semibold">Frais</th><th className="px-3 py-2 font-semibold">Date</th></tr></thead>
                <tbody>{rap.versements.map((v) => (
                  <tr key={v.ref} className="border-t" style={{ borderColor: C.hairline }}>
                    <td className="px-3 py-2 font-medium" style={{ color: C.ink }}>{v.ref}</td>
                    <td className="px-3 py-2">{fmtMontantFCFA(v.net)}</td>
                    <td className="px-3 py-2" style={{ color: C.muted }}>{fmtMontantFCFA(v.frais)}</td>
                    <td className="px-3 py-2" style={{ color: C.muted }}>{v.le ? dateFR(v.le) : "—"}</td>
                  </tr>))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {peut && (
        <form onSubmit={soumettre} className="mt-4 rounded-2xl border bg-white p-4" style={{ borderColor: C.hairline }}>
          <div className="mb-2 text-xs font-semibold" style={{ color: C.muted }}>Enregistrer un versement reçu</div>
          <div className="grid gap-3 sm:grid-cols-4">
            <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Référence versement" className={champ} style={{ borderColor: C.hairline }} />
            <input value={net} onChange={(e) => setNet(e.target.value)} inputMode="numeric" placeholder="Net reçu (FCFA)" className={champ} style={{ borderColor: C.hairline }} />
            <input value={frais} onChange={(e) => setFrais(e.target.value)} inputMode="numeric" placeholder="Frais (FCFA)" className={champ} style={{ borderColor: C.hairline }} />
            <input type="date" value={le} onChange={(e) => setLe(e.target.value)} className={champ} style={{ borderColor: C.hairline }} />
          </div>
          <button type="submit" disabled={busy} className="mt-3 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ background: C.ink }}><Plus size={15} /> {busy ? "Enregistrement…" : "Ajouter le versement"}</button>
        </form>
      )}
    </div>
  );
}

function Partages({ org }) {
  const peut = ["owner", "finance_manager"].includes(org.role);
  const [grants, setGrants] = useState(null);
  const [annuaire, setAnnuaire] = useState([]);
  const [erreur, setErreur] = useState(null);
  const [busy, setBusy] = useState(false);
  const [instId, setInstId] = useState("");
  const [scopes, setScopes] = useState(() => new Set(["assessments"]));
  const [expire, setExpire] = useState("");
  const [note, setNote] = useState("");

  const recharger = useCallback(async () => {
    try { const r = await listerAutorisations(org.id); setGrants(r.grants || []); }
    catch (e) { setErreur(e.message || "Lecture impossible."); setGrants([]); }
  }, [org.id]);
  useEffect(() => { recharger(); listerInstitutions().then((r) => setAnnuaire(r.institutions || [])).catch(() => {}); }, [recharger]);

  const toggle = (s) => setScopes((prev) => { const n = new Set(prev); n.has(s) ? n.delete(s) : n.add(s); return n; });
  const nomInst = (id) => annuaire.find((i) => i.id === id)?.nom || `${String(id).slice(0, 8)}…`;

  async function soumettre(e) {
    e.preventDefault(); setErreur(null); setBusy(true);
    try {
      if (!instId) throw new Error("Choisissez une institution.");
      if (scopes.size === 0) throw new Error("Sélectionnez au moins une donnée à partager.");
      await accorderAcces({ pmeOrgId: org.id, institutionOrgId: instId, scopes: [...scopes], expiresAt: expire ? new Date(expire + "T23:59:59").toISOString() : null, note: note || null });
      setInstId(""); setNote(""); setExpire(""); setScopes(new Set(["assessments"]));
      await recharger();
    } catch (ex) { setErreur(ex.message || "Partage impossible."); }
    finally { setBusy(false); }
  }
  async function revoquer(g) {
    setBusy(true); setErreur(null);
    try { await revoquerAcces({ grantId: g.id, pmeOrgId: org.id }); await recharger(); }
    catch (ex) { setErreur(ex.message || "Révocation impossible."); }
    finally { setBusy(false); }
  }

  const accordes = (grants || []).filter((g) => g.pme_org_id === org.id);
  const champ = "w-full rounded-lg border px-3 py-2 text-sm outline-none";

  return (
    <div>
      <div className="mb-5">
        <div className="text-lg font-bold" style={{ color: C.ink }}>Partage de mes données</div>
        <p className="mt-1 text-sm" style={{ color: C.muted }}>Vous décidez quelle institution peut consulter vos données, pour quelles informations et jusqu'à quand. Vous pouvez révoquer un accès à tout moment — il cesse immédiatement.</p>
      </div>
      {erreur && <div className="mb-4 rounded-lg px-3 py-2 text-xs" style={{ background: "#FEF2F2", color: C.rouge }}>{erreur}</div>}

      {peut ? (
        <form onSubmit={soumettre} className="mb-6 rounded-2xl border bg-white p-4" style={{ borderColor: C.hairline }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: C.muted }}>Institution</label>
              <select value={instId} onChange={(e) => setInstId(e.target.value)} className={champ} style={{ borderColor: C.hairline }}>
                <option value="">— Choisir —</option>
                {annuaire.map((i) => <option key={i.id} value={i.id}>{i.nom}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: C.muted }}>Échéance (facultative)</label>
              <input type="date" value={expire} onChange={(e) => setExpire(e.target.value)} className={champ} style={{ borderColor: C.hairline }} />
            </div>
          </div>
          <div className="mt-3">
            <div className="mb-1 text-xs font-semibold" style={{ color: C.muted }}>Données partagées</div>
            <div className="flex flex-wrap gap-2">
              {SCOPES_PARTAGE.map((s) => { const on = scopes.has(s); return (
                <button type="button" key={s} onClick={() => toggle(s)} className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: on ? C.teal : C.hairline, background: on ? "#F0F5F4" : "#fff", color: on ? C.teal : C.muted }}>
                  {on ? <CheckCircle2 size={13} /> : <Plus size={13} />} {SCOPE_LABEL[s]}
                </button>); })}
            </div>
          </div>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note interne (facultative)" className={`${champ} mt-3`} style={{ borderColor: C.hairline }} />
          <button type="submit" disabled={busy} className="mt-4 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ background: C.ink }}>
            <ShieldCheck size={15} /> {busy ? "Enregistrement…" : "Accorder l'accès"}
          </button>
        </form>
      ) : (
        <div className="mb-6 rounded-lg px-3 py-2 text-xs" style={{ background: C.canvas, border: `1px solid ${C.hairline}`, color: C.muted }}>
          Seul un responsable (propriétaire ou direction financière) peut accorder ou révoquer un partage. Vous pouvez consulter les partages en cours ci-dessous.
        </div>
      )}

      <div className="text-sm font-bold" style={{ color: C.ink }}>Partages accordés</div>
      {grants == null ? <div className="mt-2 text-sm" style={{ color: C.muted }}>Chargement…</div>
        : accordes.length === 0 ? <div className="mt-2 text-sm" style={{ color: C.muted }}>Aucun partage pour l'instant.</div>
        : (
          <div className="mt-2 space-y-2">
            {accordes.map((g) => {
              const actif = g.status === "active" && (!g.expires_at || new Date(g.expires_at) > new Date());
              return (
                <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white px-4 py-3" style={{ borderColor: C.hairline }}>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Landmark size={14} style={{ color: C.teal }} />
                      <span className="font-semibold" style={{ color: C.ink }}>{nomInst(g.institution_org_id)}</span>
                      <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: actif ? "#ECFDF5" : C.canvas, color: actif ? "#047857" : C.muted }}>{actif ? "Actif" : g.status === "revoked" ? "Révoqué" : "Expiré"}</span>
                    </div>
                    <div className="mt-1 text-[11px]" style={{ color: C.muted }}>{(g.scopes || []).map((s) => SCOPE_LABEL[s] || s).join(" · ")}{g.expires_at ? ` · jusqu'au ${dateFR(g.expires_at)}` : ""}</div>
                  </div>
                  {peut && actif && (
                    <button onClick={() => revoquer(g)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ borderColor: C.hairline, color: C.rouge }}><Ban size={13} /> Révoquer</button>
                  )}
                </div>
              );
            })}
          </div>
        )}
    </div>
  );
}

/* ---------- Anomalies (Niveau 3 : identifier les anomalies) ---------- */
const ANOMALIE_META = {
  doublon: { label: "Doublon probable", Ic: Layers },
  inhabituel: { label: "Montant inhabituel", Ic: TrendingUp },
  exceptionnel: { label: "Opération exceptionnelle", Ic: CircleDollarSign },
};
const SEVERITE_STYLE = {
  "élevée": { bg: "#FEF2F2", c: C.rouge, label: "À vérifier en priorité" },
  "moyenne": { bg: "#FFFBEB", c: C.ambre, label: "À contrôler" },
  "faible": { bg: "#F5F6F4", c: C.muted, label: "Pour information" },
};
// Classement en 3 niveaux de confiance (distingue une anomalie avérée d'un signal à examiner ou d'un probable faux positif).
const CONFIANCE_STYLE = {
  "confirmée": { bg: "#FEF2F2", c: C.rouge, label: "Anomalie confirmée" },
  "probable": { bg: "#FFFBEB", c: C.ambre, label: "À examiner" },
  "faible": { bg: "#F5F6F4", c: C.muted, label: "Signal faible" },
};
const dateISOcourte = (iso) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y.slice(2)}`; };
function phraseAnomalie(a, court) {
  const q = a.sens === "SORTIE" ? "paiement" : "encaissement";
  if (a.type === "doublon") return `Deux ${q}s « ${a.tiers} » de ${court(a.montant)} ${a.ecartJours === 0 ? "le même jour" : `à ${a.ecartJours} jour${a.ecartJours > 1 ? "s" : ""} d'intervalle`} (${dateISOcourte(a.ops[0].date)} puis ${dateISOcourte(a.ops[1].date)}). Vérifiez qu'il ne s'agit pas d'un double ${a.sens === "SORTIE" ? "règlement" : "comptage"}.`;
  if (a.type === "inhabituel") return `${a.sens === "SORTIE" ? "Dépense" : "Encaissement"} « ${a.tiers} » de ${court(a.montant)} le ${dateISOcourte(a.date)}, soit ${a.facteur.toFixed(1)}× l'habitude pour ce tiers (~${court(a.habituel)}).`;
  return `${a.sens === "SORTIE" ? "Dépense" : "Encaissement"} isolé « ${a.tiers} » de ${court(a.montant)} le ${dateISOcourte(a.date)} — environ ${Math.round(a.facteur)}× le montant courant des opérations (~${court(a.habituel)}).`;
}
function Anomalies({ resultat }) {
  const { court } = useMontants();
  const { anomalies, parType, montantARisque } = resultat.anomalies;
  if (!anomalies.length) {
    return (
      <div className="space-y-4">
        <EnTeteAnomalies />
        <Carte className="flex flex-col items-center p-8 text-center">
          <CheckCircle2 size={30} style={{ color: C.vert }} />
          <div className="mt-3 text-sm font-semibold">Aucune anomalie détectée</div>
          <div className="mt-1 max-w-md text-sm" style={{ color: C.muted }}>VIGIE a passé en revue vos {resultat.nbValides} opérations : pas de paiement en double, de montant inhabituel ni d'opération exceptionnelle à signaler.</div>
        </Carte>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <EnTeteAnomalies />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["doublon", "Doublons"], ["inhabituel", "Inhabituels"], ["exceptionnel", "Exceptionnels"]].map(([t, lbl]) => (
          <Carte key={t} className="p-4"><div className="text-xs" style={{ color: C.muted }}>{lbl}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{parType[t] || 0}</div></Carte>
        ))}
        <Carte className="p-4"><div className="text-xs" style={{ color: C.muted }}>Montant à risque (doublons confirmés)</div><div className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: montantARisque > 0 ? C.rouge : C.ink }}>{court(montantARisque)}</div></Carte>
      </div>
      <Carte>
        <div className="border-b px-5 py-3 text-sm font-semibold" style={{ borderColor: C.hairline }}>{anomalies.length} point{anomalies.length > 1 ? "s" : ""} à vérifier</div>
        <div className="divide-y" style={{ borderColor: C.hairline }}>
          {anomalies.map((a) => { const meta = ANOMALIE_META[a.type], cf = CONFIANCE_STYLE[a.confiance] || SEVERITE_STYLE[a.severite]; return (
            <div key={a.id} className="flex items-start gap-3 px-5 py-4 text-sm">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: cf.bg, color: cf.c }}><meta.Ic size={16} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{meta.label}</span>
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: cf.bg, color: cf.c }}>{cf.label}</span>
                </div>
                <div className="mt-1" style={{ color: C.muted }}>{phraseAnomalie(a, court)}</div>
              </div>
            </div>); })}
        </div>
      </Carte>
      <p className="px-1 text-[11px]" style={{ color: C.muted }}>Chaque point est classé par niveau de confiance — <span style={{ color: C.rouge, fontWeight: 600 }}>Anomalie confirmée</span> (ex. double règlement avéré), <span style={{ color: C.ambre, fontWeight: 600 }}>À examiner</span> (montant ou dépense à contrôler), <span style={{ fontWeight: 600 }}>Signal faible</span> (reste dû, paiement partiel ou grosse vente légitime). Analyse automatique de vos {resultat.nbValides} opérations : des pistes de vérification, pas des certitudes — vous restez juge de chaque ligne.</p>
    </div>
  );
}
function EnTeteAnomalies() { return <div><h2 className="text-lg font-semibold">Anomalies</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>VIGIE repère les paiements en double, les montants inhabituels et les opérations exceptionnelles dans vos données, pour sécuriser votre trésorerie.</p></div>; }

/* ============================================================ IMPORT (4 étapes) ============================================================ */
const ETAPES = ["Dépôt", "Correspondance", "Validation", "Profil"];
// fichiers d'exemple servis depuis public/exemples (générés par scripts/generer-exemples.mjs)
const ROLES_FEUILLE = [["ventes", "Ventes (entrées)"], ["depenses", "Dépenses (sorties)"], ["journal", "Journal (entrées et sorties)"], ["ignorer", "Ignorer cette feuille"]];
const LIBELLES_CHAMPS = { date: "Date", montant: "Montant", entree: "Entrées (montant)", sortie: "Sorties (montant)", sens: "Type d'opération", canal: "Canal de paiement", statut: "Statut (payé / impayé)", tiers: "Client / fournisseur", libelle: "Libellé", ref: "Référence unique" };
const BOUTON_RETOUR = "inline-flex items-center gap-1 rounded-lg border px-4 py-2 text-sm font-medium";
const BOUTON_SUITE = "inline-flex items-center gap-1 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-40";

function Import({ etape, setEtape, source, roles, setRoles, maps, setMaps, resultat, soldeSaisi, setSoldeSaisi, setEntreprise, erreur, onFichier, onReset, deviseSource, setDeviseSource, deviseDetectee, setDevise, goVue }) {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        {ETAPES.map((e, i) => (<React.Fragment key={e}>
          <div className="flex items-center gap-2"><div className="grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold" style={{ background: i <= etape ? C.teal : "#EEF0ED", color: i <= etape ? "#fff" : C.muted }}>{i < etape ? "✓" : i + 1}</div><span className="hidden text-xs font-medium sm:inline" style={{ color: i <= etape ? C.ink : C.muted }}>{e}</span></div>
          {i < 3 && <div className="h-px w-5 sm:w-8" style={{ background: C.hairline }} />}
        </React.Fragment>))}
      </div>
      {etape === 0 && <Depot onFichier={onFichier} erreur={erreur} />}
      {etape === 1 && source && <Correspondance source={source} roles={roles} setRoles={setRoles} maps={maps} setMaps={setMaps} setEntreprise={setEntreprise} onBack={onReset} onNext={() => setEtape(2)} />}
      {etape === 2 && resultat && <Validation resultat={resultat} soldeSaisi={soldeSaisi} setSoldeSaisi={setSoldeSaisi} deviseSource={deviseSource} setDeviseSource={setDeviseSource} deviseDetectee={deviseDetectee} setDevise={setDevise} onBack={() => setEtape(1)} onNext={() => setEtape(3)} />}
      {etape === 3 && resultat && <ProfilImport resultat={resultat} onBack={() => setEtape(2)} onReset={onReset} goVue={goVue} />}
    </div>
  );
}
function Depot({ onFichier, erreur }) {
  const [drag, setDrag] = useState(false);
  return (
    <div className="space-y-4">
      <div><h2 className="text-lg font-semibold">Importez votre fichier de gestion</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>N'importe quel fichier Excel ou CSV contenant une colonne de date : une feuille ventes et une feuille dépenses, un journal de caisse, ou une feuille par mois. VIGIE répertorie tous les mois et analyse leur évolution.</p></div>
      <label onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files[0]) onFichier(e.dataTransfer.files[0]); }}
        className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center" style={{ borderColor: drag ? C.teal : C.hairline, background: drag ? "#F0F5F4" : "#fff" }}>
        <UploadCloud size={32} style={{ color: C.teal }} /><div className="mt-3 text-sm font-semibold">Glissez-déposez votre fichier ici</div>
        <div className="mt-1 text-xs" style={{ color: C.muted }}>ou cliquez pour parcourir · .xlsx, .xlsm, .xls, .csv, .txt</div>
        <input type="file" accept=".xlsx,.xlsm,.xls,.csv,.txt" className="hidden" onChange={(e) => { if (e.target.files[0]) onFichier(e.target.files[0]); e.target.value = ""; }} /></label>
      {erreur && <div className="flex items-start gap-2 rounded-lg p-3 text-sm" style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: C.rouge }}><AlertTriangle size={16} className="mt-0.5 shrink-0" /> {erreur}</div>}
      <div className="rounded-lg px-3 py-2 text-xs" style={{ background: "#F0F5F4", color: C.muted }}>Vos données ne quittent votre navigateur qu'une fois l'import validé ; elles sont alors enregistrées de façon sécurisée dans votre espace.</div>
    </div>
  );
}
function Correspondance({ source, roles, setRoles, maps, setMaps, setEntreprise, onBack, onNext }) {
  const { montant } = useMontants();
  const actives = source.feuilles.filter((f) => roles[f.nom] !== "ignorer");
  const [onglet, setOnglet] = useState(actives[0]?.nom);
  const f = actives.find((x) => x.nom === onglet) || actives[0];
  const role = f && roles[f.nom], map = f && maps[f.nom];
  const changerRole = (nom, r) => { setRoles({ ...roles, [nom]: r }); if (r !== "ignorer") setMaps({ ...maps, [nom]: autoMap(source.feuilles.find((x) => x.nom === nom).colonnes, r) }); };
  const erreurs = actives.map((x) => [x.nom, manquants(roles[x.nom], maps[x.nom])]).filter(([, m]) => m.length);
  const apercu = useMemo(() => (f && !manquants(role, map).length ? extraireFeuille(f, role, map) : null), [f, role, map]);
  const debitCredit = role === "journal" && [map.entree, map.sortie].some((c) => /d[ée]bit|cr[ée]dit/i.test(c || ""));
  return (
    <div className="space-y-4">
      <div><h2 className="text-lg font-semibold">Correspondance des colonnes</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>VIGIE a repéré les feuilles et les colonnes de votre fichier. Vérifiez le rôle de chaque feuille et corrigez une colonne si besoin : c'est ce qui rend l'outil compatible avec n'importe quel format.</p></div>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
        <div className="text-xs" style={{ color: C.muted }}>Fichier<div className="mt-1 truncate text-sm font-medium" style={{ color: C.ink }}>{source.fichier}</div></div>
        <label className="text-xs" style={{ color: C.muted }}>Nom de l'entreprise<input value={source.entreprise} onChange={(e) => setEntreprise(e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm outline-none focus:border-[#0F766E]" style={{ borderColor: C.hairline, color: C.ink }} /></label>
      </div>
      <Carte>
        <div className="border-b px-4 py-2.5 text-xs font-semibold" style={{ borderColor: C.hairline, color: C.muted }}>Feuilles du fichier</div>
        <div className="divide-y" style={{ borderColor: C.hairline }}>{source.feuilles.map((x) => (
          <div key={x.nom} className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5 sm:grid-cols-[1fr_auto_240px]" style={{ borderColor: C.hairline }}>
            <div className="min-w-0 truncate text-sm font-medium">{x.nom}</div>
            <div className="hidden text-xs sm:block" style={{ color: C.muted }}>{x.lignes.length} lignes</div>
            <select aria-label={`Rôle de la feuille ${x.nom}`} value={roles[x.nom]} onChange={(e) => changerRole(x.nom, e.target.value)} className="rounded-lg border bg-white px-2.5 py-1.5 text-sm outline-none" style={{ borderColor: C.hairline }}>{ROLES_FEUILLE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </div>))}</div>
      </Carte>
      {!actives.length ? <div className="rounded-lg p-3 text-sm" style={{ background: "#FFFBEB", color: C.ambre }}>Choisissez au moins une feuille à lire.</div> : (
        <>
          {actives.length > 1 && <div className="flex flex-wrap gap-1">{actives.map((x) => (<button key={x.nom} onClick={() => setOnglet(x.nom)} className="rounded-lg px-3 py-1.5 text-xs font-medium" style={{ background: f.nom === x.nom ? C.ink : "#fff", color: f.nom === x.nom ? "#fff" : C.muted, border: `1px solid ${C.hairline}` }}>{x.nom}</button>))}</div>}
          <Carte className="divide-y" style={{ borderColor: C.hairline }}>
            {CHAMPS_ROLE(role).map((cle) => { const requis = cle === "date" || (cle === "montant" && role !== "journal"); return (
              <div key={cle} className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5 sm:grid-cols-[220px_1fr]" style={{ borderColor: C.hairline }}>
                <div className="text-sm font-medium">{LIBELLES_CHAMPS[cle]} {requis && <span style={{ color: C.rouge }}>*</span>}</div>
                <select aria-label={LIBELLES_CHAMPS[cle]} value={map[cle] || ""} onChange={(e) => setMaps({ ...maps, [f.nom]: { ...map, [cle]: e.target.value } })} className="w-full rounded-lg border bg-white px-3 py-2 text-sm outline-none" style={{ borderColor: requis && !map[cle] ? "#FCA5A5" : C.hairline }}>
                  <option value="">— non utilisée —</option>{f.colonnes.map((c) => <option key={c} value={c}>{c}</option>)}</select>
              </div>); })}
          </Carte>
          {role === "journal" && <div className="text-xs leading-relaxed" style={{ color: C.muted }}>Journal : VIGIE lit les colonnes Entrées / Sorties, sinon la colonne de type (vente, achat, loyer…), sinon le signe du montant (négatif = sortie). Sans colonne de statut, chaque opération est considérée comme payée.{debitCredit && " Débit / crédit : le crédit est lu comme une entrée (convention d'un relevé bancaire) ; inversez les colonnes si votre fichier suit la convention comptable."}</div>}
          {apercu && (
            <Carte>
              <div className="border-b px-4 py-2.5 text-xs font-semibold" style={{ borderColor: C.hairline, color: C.muted }}>Lecture des premières lignes · {f.nom}</div>
              <div className="overflow-x-auto"><table className="w-full text-left text-xs"><tbody>
                {apercu.valides.slice(0, 4).map((o, i) => (
                  <tr key={i} className="border-b last:border-0" style={{ borderColor: C.hairline }}>
                    <td className="whitespace-nowrap px-4 py-2">{new Date(`${o.date}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}</td>
                    <td className="px-2 py-2 font-semibold" style={{ color: o.sens === "ENTREE" ? C.vert : C.rouge }}>{o.sens === "ENTREE" ? "Entrée" : "Sortie"}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{montant(o.montant)}</td>
                    <td className="px-2 py-2" style={{ color: C.muted }}>{o.canal}</td>
                    <td className="px-2 py-2" style={{ color: o.statut === "Payé" ? C.muted : C.ambre }}>{o.statut}</td>
                    <td className="max-w-[12rem] truncate px-2 py-2 pr-4" style={{ color: C.muted }}>{o.tiers !== "—" ? o.tiers : o.libelle}</td>
                  </tr>))}
              </tbody></table></div>
              {!apercu.valides.length && <div className="px-4 py-3 text-xs" style={{ color: C.rouge }}>Aucune ligne lisible avec ces colonnes : vérifiez la date et le montant.</div>}
            </Carte>
          )}
        </>
      )}
      {erreurs.length > 0 && <div className="text-xs" style={{ color: C.rouge }}>{erreurs.map(([nom, m]) => `${nom} : indiquez ${m.join(" et ")}`).join(" · ")}</div>}
      <div className="flex justify-between">
        <button onClick={onBack} className={BOUTON_RETOUR} style={{ borderColor: C.hairline }}><ArrowLeft size={15} /> Retour</button>
        <button onClick={onNext} disabled={!actives.length || erreurs.length > 0} className={BOUTON_SUITE} style={{ background: C.ink }}>Valider <ArrowRight size={15} /></button>
      </div>
    </div>
  );
}
function Validation({ resultat, soldeSaisi, setSoldeSaisi, deviseSource, setDeviseSource, deviseDetectee, setDevise, onBack, onNext }) {
  const { montant } = useMontants();
  const { nbLignes, nbValides, rejets, mois, soldeDetecte } = resultat;
  const [texteSolde, setTexteSolde] = useState(soldeSaisi != null ? String(soldeSaisi) : "");
  const raisons = Object.entries(rejets.reduce((a, r) => { (a[r.raison] = a[r.raison] || []).push(r); return a; }, {})).sort((a, b) => b[1].length - a[1].length);
  return (
    <div className="space-y-4">
      <div><h2 className="text-lg font-semibold">Validation</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>Ce que VIGIE a retenu de votre fichier, et pourquoi certaines lignes ont été écartées.</p></div>
      <div className="grid grid-cols-3 gap-4">
        {[["Lignes lues", nbLignes, C.ink], ["Opérations retenues", nbValides, C.vert], ["Lignes écartées", rejets.length, rejets.length ? C.rouge : C.muted]].map(([l, v, c]) => (
          <Carte key={l} className="p-4"><div className="text-[11px] font-medium" style={{ color: C.muted }}>{l}</div><div className="mt-1 font-serif text-2xl font-semibold tabular-nums" style={{ color: c }}>{v}</div></Carte>))}
      </div>
      {raisons.length > 0 && (
        <Carte className="p-4"><div className="mb-2 text-xs font-semibold" style={{ color: C.muted }}>Lignes écartées</div>
          <ul className="space-y-1 text-sm">{raisons.map(([raison, rs]) => <li key={raison}><span className="font-semibold tabular-nums">{rs.length}</span> · {raison} <span className="text-xs" style={{ color: C.muted }}>({rs.slice(0, 6).map((r) => `${r.feuille} l. ${r.ligne}`).join(", ")}{rs.length > 6 ? "…" : ""})</span></li>)}</ul></Carte>
      )}
      <Carte className="p-4">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2"><div className="text-xs font-semibold" style={{ color: C.muted }}>Mois répertoriés</div>{mois.length > 0 && <div className="text-xs" style={{ color: C.muted }}>{mois.length} mois · {libelleMois(mois[0].cle)} → {libelleMois(mois[mois.length - 1].cle)}</div>}</div>
        {mois.length ? <div className="flex flex-wrap gap-1.5">{mois.map((m) => <span key={m.cle} className="rounded-full border px-2.5 py-1 text-xs" style={{ borderColor: m.nbOps ? C.hairline : "#FDE68A", background: m.nbOps ? "#fff" : "#FFFBEB", color: m.nbOps ? C.ink : C.ambre }}>{libelleMois(m.cle)} · {m.nbOps ? `${m.nbOps} op.` : "aucune opération"}</span>)}</div>
          : <div className="text-sm" style={{ color: C.rouge }}>Aucune opération retenue : revenez à la correspondance des colonnes.</div>}
      </Carte>
      <Carte className="p-4" style={deviseDetectee ? {} : { borderColor: "#FDE68A", background: "#FFFBEB" }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold" style={{ color: C.muted }}>Devise des montants du fichier</div>
            <div className="mt-1 text-[11px]" style={{ color: deviseDetectee ? C.muted : C.ambre }}>{deviseDetectee ? `Détectée automatiquement dans votre fichier : ${DEVISES[deviseDetectee].nom} (${DEVISES[deviseDetectee].sym}). Changez-la si besoin.` : "Non détectée dans le fichier — choisissez la devise de vos montants pour une analyse juste."}</div>
          </div>
          <select value={deviseSource} onChange={(e) => { setDeviseSource(e.target.value); setDevise(e.target.value); }} aria-label="Devise des montants du fichier" className="rounded-lg border bg-white px-3 py-2 text-sm font-semibold outline-none focus:border-[#0F766E]" style={{ borderColor: C.hairline, color: C.ink }}>
            {GROUPES_DEVISES.map(([groupe, codes]) => <optgroup key={groupe} label={groupe}>{codes.map((c) => <option key={c} value={c}>{DEVISES[c].sym} · {DEVISES[c].nom}</option>)}</optgroup>)}
          </select>
        </div>
      </Carte>
      <Carte className="p-4">
        <label className="block text-xs font-semibold" style={{ color: C.muted }}>Trésorerie disponible au début du fichier <span className="font-normal">(facultatif)</span>
          <input inputMode="numeric" value={texteSolde} placeholder={soldeDetecte != null ? String(soldeDetecte) : "0"} onChange={(e) => { setTexteSolde(e.target.value); setSoldeSaisi(e.target.value.trim() === "" ? null : parseMontant(e.target.value)); }} className="mt-1.5 w-full max-w-xs rounded-lg border bg-white px-3 py-2 text-sm font-normal outline-none focus:border-[#0F766E]" style={{ borderColor: C.hairline, color: C.ink }} /></label>
        <div className="mt-1.5 text-[11px]" style={{ color: C.muted }}>{soldeDetecte != null ? `Détecté dans le fichier (report à nouveau / solde initial) : ${montant(soldeDetecte)}. Saisissez un autre montant pour le remplacer.` : soldeSaisi != null ? `Non trouvé dans le fichier : le montant saisi (${montant(soldeSaisi)}) est utilisé.` : "Non trouvé dans le fichier : sans lui, la trésorerie part de zéro et les jours de trésorerie sont sous-estimés."}</div>
      </Carte>
      <div className="flex justify-between">
        <button onClick={onBack} className={BOUTON_RETOUR} style={{ borderColor: C.hairline }}><ArrowLeft size={15} /> Retour</button>
        <button onClick={onNext} disabled={!nbValides} className={BOUTON_SUITE} style={{ background: C.ink }}>Voir le profil <ArrowRight size={15} /></button>
      </div>
    </div>
  );
}
function ProfilImport({ resultat, onBack, onReset, goVue }) {
  const { court } = useMontants();
  const { aujourdhui } = useAujourdhui();
  const { profil: p, mois, diag } = resultat;
  const t = situerDansLeTemps(mois, diag, aujourdhui);
  const st = ETATS_MOIS[diag.niveau];
  return (
    <div className="space-y-5">
      <div><h2 className="text-lg font-semibold">Profil calculé sur vos données</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>{mois.length > 1 ? `${mois.length} mois analysés. Chiffres de ${libelleMois(diag.dernier.cle, true)}, le dernier mois du fichier : ` : `Chiffres de ${libelleMois(diag.dernier.cle, true)} : `}l'argent réellement encaissé, distingué de ce qui reste à recevoir.</p></div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[["Encaissé (réel)", court(p.encaisse), C.vert], ["À recevoir", court(p.creances), C.ambre], ["Décaissé (réel)", court(p.decaisse), C.rouge], ["À payer", court(p.dettes), C.or]].map(([l, v, c], i) => (
          <Carte key={i} className="p-4"><div className="text-[11px] font-medium" style={{ color: C.muted }}>{l}</div><div className="mt-1 font-serif text-2xl font-semibold tabular-nums" style={{ color: c }}>{v}</div></Carte>))}
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-xl p-4" style={{ background: st.bg, border: `1px solid ${st.bd}` }}>
        {diag.niveau === "Sain" ? <CheckCircle2 size={18} style={{ color: st.c }} /> : <ShieldAlert size={18} style={{ color: st.c }} />}
        <div className="flex-1 text-sm"><span className="font-semibold" style={{ color: st.c }}>{diag.niveau === "Sain" ? "Import terminé." : diag.niveau === "Alerte précoce" ? "Alerte précoce détectée." : "Point de vigilance détecté."}</span> <span style={{ color: C.muted }}>Score de {diag.dernier.score}/100 en {libelleMois(diag.dernier.cle, true)}{diag.pic ? `, contre ${diag.pic.score} en ${libelleMois(diag.pic.cle, true)}` : ""}. Dernière opération le {dateLongueAn(t.dateDonnees)}, {relatif(-t.joursDepuis)}.</span></div>
        <button onClick={() => goVue("analyse")} className="text-sm font-semibold" style={{ color: C.teal }}>Voir l'analyse mois par mois →</button>
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <button onClick={onBack} className={BOUTON_RETOUR} style={{ borderColor: C.hairline }}><ArrowLeft size={15} /> Retour</button>
        <div className="flex gap-2">
          <button onClick={onReset} className={BOUTON_RETOUR} style={{ borderColor: C.hairline }}><RefreshCw size={14} /> Autre fichier</button>
          <button onClick={() => goVue(mois.length > 1 ? "analyse" : "tresorerie")} className={BOUTON_SUITE} style={{ background: C.ink }}>{mois.length > 1 ? "Voir l'analyse" : "Voir ma trésorerie"} <ArrowRight size={15} /></button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================ PME : ANALYSE MOIS PAR MOIS ============================================================ */
const ETATS_MOIS = { Sain: { c: C.vert, bg: "#ECFDF5", bd: "#A7F3D0" }, Vigilance: { c: C.ambre, bg: "#FFFBEB", bd: "#FDE68A" }, "Alerte précoce": { c: C.rouge, bg: "#FEF2F2", bd: "#FECACA" } };
const couleurSignal = (s) => (s >= 65 ? C.vert : s >= 45 ? C.or : C.rouge);
function EtatMois({ etat }) { const s = ETATS_MOIS[etat]; return <span className="inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: s.bg, color: s.c, border: `1px solid ${s.bd}` }}>{etat}</span>; }
const COULEUR_FRAICHEUR = { "à jour": C.vert, "à actualiser": C.ambre, ancienne: C.rouge, "dates futures": C.ambre };
function ReperesTemps({ temps: t, diag }) {
  const { montant } = useMontants();
  const { maintenant } = useAujourdhui();
  const der = diag.dernier, enAlerte = der.etat !== "Sain", couleurEtat = enAlerte ? ETATS_MOIS[der.etat].c : C.vert;
  const tuiles = [
    ["Aujourd'hui", maintenant.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }), `${maintenant.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · temps réel`, C.teal],
    ["Données du fichier", `jusqu'au ${dateLongueAn(t.dateDonnees)}`, `${relatif(-t.joursDepuis)} · ${t.fraicheur}`, COULEUR_FRAICHEUR[t.fraicheur]],
    [enAlerte ? der.etat : "Alerte précoce", t.debutEtat ? `active depuis le ${dateLongueAn(t.debutEtat)}` : "aucune en cours", t.debutEtat ? relatif(-t.joursDepuisEtat) : "score stable ou en hausse", couleurEtat],
    ["Prévision de tension", t.dateTension ? `vers le ${dateLongueAn(t.dateTension)}` : "aucune", t.dateTension ? (t.joursAvantTension >= 0 ? relatif(t.joursAvantTension) : `dépassée · ${relatif(t.joursAvantTension)}`) : "trésorerie disponible stable ou en hausse", t.dateTension ? C.rouge : C.vert],
  ];
  const jalons = [["Début du fichier", t.debutFichier, C.muted], t.debutEtat && [der.etat, t.debutEtat, couleurEtat], ["Dernière donnée", t.dateDonnees, C.ink], ["Aujourd'hui", t.aujourdhui, C.teal], t.dateTension && ["Tension prévue", t.dateTension, C.rouge]].filter(Boolean).sort((a, b) => a[1] - b[1]);
  const min = jalons[0][1], max = jalons[jalons.length - 1][1], pos = (d) => (max > min ? ((d - min) / (max - min)) * 100 : 50);
  // étiquettes : au-dessus ou au-dessous de la frise, du côté le plus dégagé ; décalées d'un cran si deux dates sont trop proches
  const dernier = { haut: -100, bas: -100 }, ECART = 14;
  const places = jalons.map(([l, d, c]) => {
    const x = pos(d), cote = x - dernier.haut >= x - dernier.bas ? "haut" : "bas", rang = x - dernier[cote] < ECART ? 1 : 0;
    dernier[cote] = x;
    return { l, d, c, x, cote, rang };
  });
  return (
    <Carte className="p-5">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><CalendarDays size={16} style={{ color: C.teal }} /> Repères dans le temps</div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">{tuiles.map(([l, v, sous, c]) => (
        <div key={l} className="rounded-lg p-3" style={{ background: C.canvas }}><div className="text-[11px] font-medium" style={{ color: C.muted }}>{l}</div><div className="mt-0.5 text-sm font-semibold">{v}</div><div className="text-[11px] font-semibold" style={{ color: c }}>{sous}</div></div>))}</div>
      <div className="relative mx-3 mb-20 mt-20 hidden h-1 rounded-full sm:block" style={{ background: "#CBD2CC" }} role="img" aria-label={"Frise : " + jalons.map(([l, d]) => `${l} ${dateLongueAn(d)}`).join(", ")}>
        {places.map(({ l, d, c, x, cote, rang }) => { const ancre = x < 10 ? "left-0" : x > 90 ? "right-0 text-right" : "left-1/2 -translate-x-1/2 text-center"; const decalage = 22 + rang * 30; return (
          <div key={l} className="absolute" style={{ left: `${x}%`, top: -6 }}>
            <div className="-ml-2 h-4 w-4 rounded-full border-[3px] bg-white" style={{ borderColor: c }} />
            {rang > 0 && <div className="absolute left-0 w-px" style={{ background: c, opacity: 0.5, height: 30, [cote === "haut" ? "bottom" : "top"]: 16 }} />}
            <div className={"absolute whitespace-nowrap text-[10px] leading-tight " + ancre} style={{ [cote === "haut" ? "bottom" : "top"]: decalage }}><div className="font-semibold" style={{ color: c }}>{l}</div><div style={{ color: C.muted }}>{dateCourte(d)}</div></div>
          </div>); })}
      </div>
      {t.fraicheur !== "à jour" && (
        <div className="mt-4 flex items-start gap-2 rounded-lg p-3 text-xs leading-relaxed sm:mt-0" style={{ background: "#FFFBEB", border: "1px solid #FDE68A" }}>
          <AlertTriangle size={14} className="mt-0.5 shrink-0" style={{ color: C.ambre }} />
          <span>{t.fraicheur === "dates futures" ? "Certaines dates du fichier sont postérieures à aujourd'hui : vérifiez la colonne de date ou l'horloge de l'appareil." : <>Les données s'arrêtent au {dateLongueAn(t.dateDonnees)}, {relatif(-t.joursDepuis)} : l'analyse décrit la situation à cette date, pas celle d'aujourd'hui. Si la tendance des deux derniers mois s'est poursuivie, la trésorerie disponible serait aujourd'hui d'environ <span className="font-semibold">{montant(t.disponibleEstime)}</span> — à confirmer avec un fichier à jour.</>}</span>
        </div>
      )}
    </Carte>
  );
}
function AnalyseMensuelle({ resultat, entreprise, temps: t, saisons = [], onReglages }) {
  const { montant, court } = useMontants();
  const { mois, diag, solde, soldeDetecte, soldeSaisi } = resultat;
  const st = ETATS_MOIS[diag.niveau], der = diag.dernier;
  const prevision = useMemo(() => prevoirTresorerie(mois, saisons), [mois, saisons]);
  const saisonDer = saisonDuMois(der.cle, saisons);
  const donnees = mois.map((m) => ({ mois: libelleMois(m.cle), encaisse: m.encaisse, decaisse: m.decaisse, score: m.score, etat: m.etat }));
  const titre = { "Alerte précoce": "Alerte précoce : la situation se dégrade", Vigilance: "Vigilance : des signaux faiblissent", Sain: "Situation saine" }[diag.niveau];
  const phrases = [
    diag.pic ? `Le score est passé de ${diag.pic.score} en ${libelleMois(diag.pic.cle, true)} à ${der.score} en ${libelleMois(der.cle, true)} (${diag.chute} point${Math.abs(diag.chute) > 1 ? "s" : ""}).`
      : mois.length === 1 ? `Votre fichier couvre un seul mois (${libelleMois(der.cle, true)}) : la tendance apparaîtra dès qu'il contiendra au moins deux mois.` : `Score de ${der.score}/100 en ${libelleMois(der.cle, true)}, sans baisse en cours.`,
    t.premiereAlerte && `VIGIE aurait déclenché l'alerte précoce dès le ${dateLongueAn(t.premiereAlerte)} (données de ${libelleMois(diag.premiereAlerte.cle, true)}), ${relatif(-ecartJours(t.aujourdhui, t.premiereAlerte))}.`,
    t.dateTension && (t.joursAvantTension >= 0 ? `Au rythme des deux derniers mois, la trésorerie disponible serait épuisée vers le ${dateLongueAn(t.dateTension)}, ${relatif(t.joursAvantTension)}.` : `Au rythme des deux derniers mois, la trésorerie disponible aurait été épuisée vers le ${dateLongueAn(t.dateTension)}, ${relatif(t.joursAvantTension)} : sans données plus récentes, la situation actuelle est à vérifier en priorité.`),
    saisonDer && diag.niveau !== "Sain" && `${libelleMois(der.cle, true)} tombe dans une saison de baisse que vous avez déclarée (${saisonDer.nom}) : ce recul peut être normal pour votre activité.`,
  ].filter(Boolean);
  const Point = ({ cx, cy, payload }) => <circle cx={cx} cy={cy} r={4.5} fill="#fff" stroke={ETATS_MOIS[payload.etat].c} strokeWidth={2.5} />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Analyse mois par mois</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>{entreprise} · {mois.length > 1 ? `${mois.length} mois répertoriés, de ${libelleMois(mois[0].cle)} à ${libelleMois(der.cle)}` : `1 mois répertorié (${libelleMois(der.cle)})`} · {mois.reduce((a, m) => a + m.nbOps, 0)} opérations.</p></div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => exporterAnalysePME(resultat, prevision, entreprise, "xlsx").catch((e) => console.error("Export Excel impossible", e))} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold" style={{ borderColor: C.hairline, color: C.ink }}><FileDown size={14} style={{ color: C.teal }} /> Export Excel</button>
          <button onClick={() => exporterAnalysePME(resultat, prevision, entreprise, "csv").catch((e) => console.error("Export CSV impossible", e))} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold" style={{ borderColor: C.hairline, color: C.ink }}><Download size={14} style={{ color: C.teal }} /> CSV</button>
        </div>
      </div>
      <div className="rounded-2xl p-5 sm:p-6" style={{ background: st.bg, border: `1px solid ${st.bd}` }}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: st.c }}>{diag.niveau === "Sain" ? <CheckCircle2 size={17} /> : <ShieldAlert size={17} />} {titre}</div>
            <div className="mt-2 space-y-1 text-sm leading-relaxed">{phrases.map((p) => <p key={p}>{p}</p>)}</div>
            {diag.signauxEnBaisse.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{diag.signauxEnBaisse.map((s) => <span key={s.nom} className="rounded-full bg-white px-2.5 py-1 text-xs" style={{ border: `1px solid ${st.bd}` }}><span className="font-semibold">{s.nom}</span> <span style={{ color: C.muted }}>{s.de} → </span><span className="font-semibold" style={{ color: couleurSignal(s.a) }}>{s.a}</span></span>)}</div>}
          </div>
          <div className="sm:text-right"><div className="text-[11px]" style={{ color: C.muted }}>Score de {libelleMois(der.cle)}</div><div className="font-serif text-4xl font-semibold tabular-nums" style={{ color: st.c }}>{der.score}</div>{der.delta != null && <div className="text-xs"><Trend delta={der.delta} /> <span style={{ color: C.muted }}>sur un mois</span></div>}</div>
        </div>
      </div>
      <ReperesTemps temps={t} diag={diag} />
      <Prevision prevision={prevision} mois={mois} saisons={saisons} onReglages={onReglages} />
      <Carte className="p-5">
        <div className="mb-1 text-sm font-semibold">Encaissements, décaissements et score</div>
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style={{ color: C.muted }}><span className="flex items-center gap-1"><span className="h-2 w-3 rounded-sm" style={{ background: C.vert }} /> encaissé</span><span className="flex items-center gap-1"><span className="h-2 w-3 rounded-sm" style={{ background: "#F2A7A7" }} /> décaissé</span><span className="flex items-center gap-1"><span className="h-0.5 w-3" style={{ background: C.teal }} /> score (échelle de droite)</span><span className="flex items-center gap-1"><span className="h-0 w-3 border-t border-dashed" style={{ borderColor: C.rouge }} /> seuil d'alerte ({SEUIL_ALERTE})</span></div>
        <ResponsiveContainer width="100%" height={240}>
          <ComposedChart data={donnees} margin={{ left: 0, right: 0, top: 8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEF0ED" vertical={false} />
            <XAxis dataKey="mois" tick={{ fontSize: 11, fill: C.ink }} axisLine={false} tickLine={false} />
            <YAxis yAxisId="m" tickFormatter={court} tick={{ fontSize: 10, fill: C.muted }} width={60} axisLine={false} tickLine={false} />
            <YAxis yAxisId="s" orientation="right" domain={[0, 100]} tick={{ fontSize: 10, fill: C.muted }} width={30} axisLine={false} tickLine={false} />
            <Tooltip formatter={(v, n) => (n === "score" ? [`${v}/100`, "Score"] : [montant(v), n === "encaisse" ? "Encaissé" : "Décaissé"])} contentStyle={{ borderRadius: 8, border: `1px solid ${C.hairline}`, fontSize: 12 }} cursor={{ fill: "#F5F6F4" }} />
            <ReferenceLine yAxisId="s" y={SEUIL_ALERTE} stroke={C.rouge} strokeDasharray="4 3" />
            <Bar yAxisId="m" dataKey="encaisse" fill={C.vert} radius={[3, 3, 0, 0]} maxBarSize={28} />
            <Bar yAxisId="m" dataKey="decaisse" fill="#F2A7A7" radius={[3, 3, 0, 0]} maxBarSize={28} />
            <Line yAxisId="s" type="monotone" dataKey="score" stroke={C.teal} strokeWidth={2.4} dot={<Point />} activeDot={{ r: 6 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </Carte>
      <Carte>
        <div className="border-b px-5 py-3 text-sm font-semibold" style={{ borderColor: C.hairline }}>Mois par mois</div>
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm">
          <thead><tr className="text-left text-[11px]" style={{ color: C.muted }}>{["Mois", "Opérations", "Ventes", "Encaissé", "Décaissé", "Solde du mois", "Trésorerie dispo.", "Score", "Évolution", "État"].map((h, i) => <th key={h} className={"px-3 py-2 font-semibold " + (i === 0 ? "pl-5" : "") + (i >= 1 && i <= 7 ? " text-right" : "")}>{h}</th>)}</tr></thead>
          <tbody>{mois.map((m) => (
            <tr key={m.cle} className="border-t" style={{ borderColor: C.hairline }}>
              <td className="whitespace-nowrap py-2.5 pl-5 pr-3 font-medium">{libelleMois(m.cle)}{saisonDuMois(m.cle, saisons) && <span title={saisonDuMois(m.cle, saisons).nom} className="ml-1.5 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 align-middle text-[10px] font-semibold" style={{ background: "#EFF6FF", color: "#1D4ED8" }}><Snowflake size={9} /> saison</span>}</td>
              <td className="px-3 text-right tabular-nums" style={{ color: m.nbOps ? C.ink : C.ambre }}>{m.nbOps}</td>
              <td className="px-3 text-right tabular-nums">{court(m.ventes)}</td>
              <td className="px-3 text-right tabular-nums" style={{ color: C.vert }}>{court(m.encaisse)}</td>
              <td className="px-3 text-right tabular-nums" style={{ color: C.rouge }}>{court(m.decaisse)}</td>
              <td className="px-3 text-right tabular-nums" style={{ color: m.net >= 0 ? C.ink : C.rouge }}>{m.net > 0 ? "+" : ""}{court(m.net)}</td>
              <td className="px-3 text-right tabular-nums" style={{ color: m.disponible >= 0 ? C.ink : C.rouge }}>{court(m.disponible)}</td>
              <td className="px-3 text-right font-serif text-base font-semibold tabular-nums">{m.score}</td>
              <td className="px-3">{m.delta != null ? <Trend delta={m.delta} /> : <span style={{ color: C.muted }}>—</span>}</td>
              <td className="px-3 pr-5"><EtatMois etat={m.etat} /></td>
            </tr>))}</tbody>
        </table></div>
      </Carte>
      <Carte>
        <div className="border-b px-5 py-3" style={{ borderColor: C.hairline }}><div className="text-sm font-semibold">Les six signaux, mois par mois</div><div className="text-[11px]" style={{ color: C.muted }}>Vert : 65 et plus · ocre : 45 à 64 · rouge : moins de 45 · gris : pas encore assez d'historique pour ce signal</div></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-xs">
          <thead><tr style={{ color: C.muted }}><th className="py-2 pl-5 pr-3 text-left font-semibold">Signal (poids)</th>{mois.map((m) => <th key={m.cle} className="px-1 py-2 text-center font-semibold">{libelleMois(m.cle)}</th>)}</tr></thead>
          <tbody>{der.signaux.map((s, j) => (
            <tr key={s.nom} className="border-t" style={{ borderColor: C.hairline }}>
              <td className="whitespace-nowrap py-1.5 pl-5 pr-3 font-medium">{s.nom} <span style={{ color: C.muted }}>· {pct(s.poids)}</span></td>
              {mois.map((m) => { const x = m.signaux[j]; return <td key={m.cle} className="px-1 py-1.5"><div className="rounded-md py-1 text-center font-semibold tabular-nums" title={x.neutre ? "Historique insuffisant : valeur neutre" : undefined} style={x.neutre ? { background: "#EEF0ED", color: C.muted } : { background: couleurSignal(x.score) + "1F", color: couleurSignal(x.score) }}>{x.neutre ? "n.d." : x.score}</div></td>; })}
            </tr>))}</tbody>
        </table></div>
      </Carte>
      <div className="rounded-lg p-3 text-[11px] leading-relaxed" style={{ background: "#fff", border: `1px solid ${C.hairline}`, color: C.muted }}>
        Trésorerie disponible : solde de départ ({soldeSaisi != null ? `saisi : ${montant(solde)}` : soldeDetecte != null ? `détecté dans le fichier : ${montant(solde)}` : "non renseigné, compté à zéro"}) + encaissements − décaissements, moins les factures fournisseurs encore impayées.
        Alerte précoce : score inférieur à {SEUIL_ALERTE} avec une baisse d'au moins {CHUTE_ALERTE} points en un mois, ou de {CHUTE_PIC} points depuis le meilleur des trois mois précédents (règle du portefeuille des institutions, complétée pour les dégradations lentes).
      </div>
    </div>
  );
}

/* ============================================================ PME : PRÉVISION DE TRÉSORERIE (N+1 → N+3) ============================================================ */
function Prevision({ prevision, mois, saisons = [], onReglages }) {
  const { montant, court } = useMontants();
  if (!prevision || !prevision.futur.length) return null;
  const histo = mois.slice(-3).map((m) => ({ label: libelleMois(m.cle), disponible: m.disponible }));
  const data = [...histo, ...prevision.futur.map((f) => ({ label: f.label, disponible: f.disponible, range: [f.bas, f.haut] }))];
  const borne = histo.length ? histo[histo.length - 1].label : null;
  const der = prevision.futur[prevision.futur.length - 1];
  const fiable = prevision.nbMois >= 3;
  return (
    <Carte className="p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold"><LineChart size={16} style={{ color: C.teal }} /> Prévision de trésorerie · N+1 → N+3</div>
        <span className="text-[11px]" style={{ color: C.muted }}>3 mois après {libelleMois(prevision.departCle)}</span>
      </div>
      <div className="mb-3 text-[11px] leading-relaxed" style={{ color: C.muted }}>Tendance des encaissements et décaissements des derniers mois, prolongée mois par mois et corrigée de vos saisons déclarées. La zone claire est la fourchette probable (l'incertitude grandit avec l'horizon).</div>
      {!fiable && <div className="mb-3 rounded-lg p-2.5 text-[11px]" style={{ background: "#FFFBEB", color: C.ambre }}>Prévision établie sur {pluriel(prevision.nbMois, "mois")} d'historique seulement : elle se précisera avec davantage de mois.</div>}
      <ResponsiveContainer width="100%" height={220}>
        <ComposedChart data={data} margin={{ left: 0, right: 8, top: 6, bottom: 0 }}>
          <defs><linearGradient id="gprev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.teal} stopOpacity={0.2} /><stop offset="100%" stopColor={C.teal} stopOpacity={0.04} /></linearGradient></defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#EEF0ED" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.ink }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={court} tick={{ fontSize: 10, fill: C.muted }} width={60} axisLine={false} tickLine={false} />
          <Tooltip formatter={(v, n) => (n === "range" ? null : [montant(v), "Trésorerie disponible"])} contentStyle={{ borderRadius: 8, border: `1px solid ${C.hairline}`, fontSize: 12 }} />
          <ReferenceLine y={0} stroke={C.rouge} strokeDasharray="4 3" />
          {borne && <ReferenceLine x={borne} stroke={C.muted} strokeDasharray="3 3" label={{ value: "dernier mois connu", position: "insideTopRight", fontSize: 10, fill: C.muted }} />}
          <Area dataKey="range" name="range" stroke="none" fill="url(#gprev)" connectNulls={false} legendType="none" isAnimationActive={false} />
          <Line type="monotone" dataKey="disponible" name="Trésorerie disponible" stroke={C.teal} strokeWidth={2.4} dot={{ r: 3, fill: C.teal }} />
        </ComposedChart>
      </ResponsiveContainer>
      {prevision.rupture
        ? <div className="mt-3 flex items-start gap-2 rounded-lg p-3 text-sm" style={{ background: "#FEF2F2", border: "1px solid #FECACA" }}><AlertTriangle size={16} className="mt-0.5 shrink-0" style={{ color: C.rouge }} /><span>Au rythme actuel, la trésorerie projetée passerait sous zéro dès <span className="font-semibold">{prevision.rupture.label}</span> ({montant(prevision.rupture.disponible)}). C'est le moment d'anticiper (report d'achats, relance des créances, rendez-vous avec le financeur).</span></div>
        : <div className="mt-3 text-sm" style={{ color: C.muted }}>Trésorerie projetée fin {der.label} : <span className="font-semibold" style={{ color: der.disponible >= 0 ? C.teal : C.rouge }}>{montant(der.disponible)}</span> · fourchette probable {court(der.bas)} à {court(der.haut)}.</div>}
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[520px] text-sm">
        <thead><tr className="text-left text-[11px]" style={{ color: C.muted }}>{["Horizon", "Mois", "Encaissements", "Décaissements", "Solde", "Trésorerie projetée", "Saison"].map((h, i) => <th key={h} className={"px-3 py-2 font-semibold " + (i === 0 ? "pl-0" : "") + (i >= 2 && i <= 5 ? " text-right" : "")}>{h}</th>)}</tr></thead>
        <tbody>{prevision.futur.map((f) => (
          <tr key={f.cle} className="border-t" style={{ borderColor: C.hairline }}>
            <td className="py-2.5 pr-3 font-semibold" style={{ color: C.teal }}>{f.horizon}</td>
            <td className="px-3 whitespace-nowrap">{f.label}</td>
            <td className="px-3 text-right tabular-nums" style={{ color: C.vert }}>{court(f.encaisse)}</td>
            <td className="px-3 text-right tabular-nums" style={{ color: C.rouge }}>{court(f.decaisse)}</td>
            <td className="px-3 text-right tabular-nums" style={{ color: f.net >= 0 ? C.ink : C.rouge }}>{f.net > 0 ? "+" : ""}{court(f.net)}</td>
            <td className="px-3 text-right tabular-nums font-semibold" style={{ color: f.disponible >= 0 ? C.ink : C.rouge }}>{court(f.disponible)}</td>
            <td className="px-3 whitespace-nowrap">{f.saison ? <span title={f.saison} className="inline-flex items-center gap-0.5 text-[11px] font-semibold" style={{ color: "#1D4ED8" }}><Snowflake size={10} /> −{pct(f.baisse)}</span> : <span style={{ color: C.muted }}>—</span>}</td>
          </tr>))}</tbody>
      </table></div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: C.muted }}>
        <Snowflake size={12} style={{ color: "#1D4ED8" }} /> Les saisons de baisse réduisent les encaissements prévus.
        <button onClick={onReglages} className="font-semibold" style={{ color: C.teal }}>{saisons.length ? "Modifier mes saisons" : "Déclarer mes saisons de baisse"} →</button>
      </div>
    </Carte>
  );
}

/* ============================================================ PME : TRÉSORERIE ============================================================ */
function Tresorerie({ profil: p, moisCourant, nbMois, temps }) {
  const { montant, court } = useMontants();
  return (
    <div className="space-y-5">
      <div><h2 className="text-lg font-semibold">Ma trésorerie · {libelleMois(moisCourant, true)}</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>Ce qui est réellement entré, ce qui reste à encaisser, et votre position si tout se règle{nbMois > 1 ? ` — dernier des ${nbMois} mois de votre fichier (voir l'onglet Analyse pour l'évolution)` : ""}. Données jusqu'au {dateLongueAn(temps.dateDonnees)}, {relatif(-temps.joursDepuis)}{temps.fraicheur !== "à jour" ? " : la situation d'aujourd'hui peut être différente" : ""}.</p></div>
      <Carte className="p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div><div className="text-xs font-medium" style={{ color: C.muted }}>Trésorerie nette réalisée (mois)</div><div className="mt-1 font-serif text-3xl font-semibold tabular-nums" style={{ color: p.realise >= 0 ? C.teal : C.rouge }}>{montant(p.realise)}</div><div className="mt-1 text-[11px]" style={{ color: C.muted }}>encaissé − décaissé, hors impayés</div></div>
          <div className="sm:border-l sm:pl-4" style={{ borderColor: C.hairline }}><div className="text-xs font-medium" style={{ color: C.muted }}>Position projetée</div><div className="mt-1 font-serif text-3xl font-semibold tabular-nums" style={{ color: p.projete >= 0 ? C.teal : C.rouge }}>{montant(p.projete)}</div><div className="mt-1 text-[11px]" style={{ color: C.muted }}>+ créances à encaisser − dettes à payer</div></div>
        </div>
      </Carte>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[["Encaissé", court(p.encaisse), C.vert, TrendingUp], ["À recevoir", court(p.creances), C.ambre, RefreshCw], ["Décaissé", court(p.decaisse), C.rouge, TrendingDown], ["À payer", court(p.dettes), C.or, RefreshCw]].map(([l, v, c, Ic], i) => (
          <Carte key={i} className="p-4"><div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: C.muted }}><Ic size={13} /> {l}</div><div className="mt-1 font-serif text-2xl font-semibold tabular-nums" style={{ color: c }}>{v}</div></Carte>))}
      </div>
      <Carte className="p-5">
        <div className="mb-3 text-sm font-semibold">D'où vient l'argent encaissé</div>
        <div className="space-y-3">{p.canaux.map((c) => { const cfg = CANAUX[c.canal] || CANAUX["Autre"]; const Ic = cfg.icone; return (
          <div key={c.canal}><div className="flex items-center justify-between text-sm"><span className="flex items-center gap-2"><Ic size={14} style={{ color: cfg.c }} /> {c.canal}</span><span className="tabular-nums" style={{ color: C.muted }}>{court(c.montant)} · {pct(c.part)}</span></div><div className="mt-1"><Barre valeur={c.part * 100} couleur={cfg.c} /></div></div>); })}
        </div>
      </Carte>
    </div>
  );
}

/* ============================================================ PME : RAPPROCHEMENT (conditionnel) ============================================================ */
function Rapprochement({ hasReleve, recon, releveAjoute, releveErreur, onReleveFichier, moisCourant, org }) {
  const { court } = useMontants();
  const relevePanel = <ReleveImport onFichier={onReleveFichier} erreur={releveErreur} moisCourant={moisCourant} />;
  // Branche A : rapprochement présent dans le fichier
  if (hasReleve) {
    if (recon.detecteSansDetail) {
      return (<div className="space-y-4"><EnTeteRappro /><Carte className="flex items-start gap-3 p-5"><CheckCircle2 size={18} style={{ color: C.vert, marginTop: 1 }} /><div className="text-sm"><span className="font-semibold">Rapprochement détecté dans votre fichier.</span></div></Carte>{relevePanel}{releveAjoute && <ResultatRappro r={releveAjoute} org={org} periode={moisCourant} />}</div>);
    }
    const totC = recon.comptes.reduce((a, c) => a + c.comptable, 0), totR = recon.comptes.reduce((a, c) => a + c.releve, 0);
    return (
      <div className="space-y-5">
        <EnTeteRappro />
        <Carte>
          <div className="border-b px-5 py-3 text-sm font-semibold" style={{ borderColor: C.hairline }}>Solde comptable vs relevé bancaire{recon.mois && <span className="font-normal" style={{ color: C.muted }}> · {libelleMois(recon.mois, true)}, présent dans le fichier</span>}</div>
          <div className="divide-y" style={{ borderColor: C.hairline }}>
            {recon.comptes.map((c, i) => { const ecart = c.releve - c.comptable; return (
              <div key={i} className="grid grid-cols-2 items-center gap-2 px-5 py-3 text-sm sm:grid-cols-4">
                <div className="font-medium">{c.compte}</div>
                <div className="text-right tabular-nums sm:text-left"><div className="text-[10px]" style={{ color: C.muted }}>comptable</div>{court(c.comptable)}</div>
                <div className="text-right tabular-nums sm:text-left"><div className="text-[10px]" style={{ color: C.muted }}>relevé</div>{court(c.releve)}</div>
                <div className="text-right tabular-nums"><div className="text-[10px]" style={{ color: C.muted }}>écart</div><span style={{ color: ecart === 0 ? C.muted : ecart > 0 ? C.ambre : C.rouge, fontWeight: 600 }}>{ecart > 0 ? "+" : ""}{court(ecart)}</span></div>
              </div>); })}
            <div className="grid grid-cols-2 items-center gap-2 px-5 py-3 text-sm sm:grid-cols-4" style={{ background: "#FAFBFA" }}>
              <div className="font-semibold">Total trésorerie</div>
              <div className="text-right tabular-nums font-semibold sm:text-left">{court(totC)}</div>
              <div className="text-right tabular-nums font-semibold sm:text-left">{court(totR)}</div>
              <div className="text-right tabular-nums font-semibold" style={{ color: (totR - totC) ? C.ambre : C.muted }}>{totR - totC > 0 ? "+" : ""}{court(totR - totC)}</div>
            </div>
          </div>
        </Carte>
        <Carte>
          <div className="border-b px-5 py-3 text-sm font-semibold" style={{ borderColor: C.hairline }}>Lettrage — écritures pointées</div>
          <div className="divide-y" style={{ borderColor: C.hairline }}>
            {recon.lettrage.map((l, i) => { const ok = l.statut === "Lettré"; return (
              <div key={i} className="flex items-center gap-3 px-5 py-3 text-sm">
                {ok ? <CheckCircle2 size={16} style={{ color: C.vert }} /> : <AlertTriangle size={16} style={{ color: C.ambre }} />}
                <div className="min-w-0 flex-1"><div className="truncate font-medium">{l.tiers}</div><div className="text-[11px]" style={{ color: C.muted }}>{l.piece} · {l.date}</div></div>
                <div className="text-right"><div className="font-semibold tabular-nums">{court(l.montant)}</div><div className="text-[11px]" style={{ color: ok ? C.vert : C.ambre }}>{l.statut}</div></div>
              </div>); })}
          </div>
        </Carte>
        {relevePanel}
        {releveAjoute && <ResultatRappro r={releveAjoute} org={org} periode={moisCourant} />}
      </div>
    );
  }

  // Branche B : pas de rapprochement dans le fichier → import d'un relevé wallet/banque
  return (
    <div className="space-y-5">
      <EnTeteRappro />
      {relevePanel}
      {releveAjoute && <ResultatRappro r={releveAjoute} org={org} periode={moisCourant} />}
    </div>
  );
}

/* ---------- import d'un relevé réel (Wave / Orange Money / MTN / banque) ----------
   Le PME exporte son relevé (CSV ou Excel) depuis son appli mobile money ou son
   espace bancaire, puis le dépose ici. VIGIE en extrait les encaissements et les
   rapproche de la comptabilité du mois. Aucun secret, aucun connecteur tiers requis.
   (Le connecteur automatique CinetPay reste câblé — voir ConnecteursAPI — et sera
   activé plus tard.) */
function ReleveImport({ onFichier, erreur, moisCourant }) {
  const [drag, setDrag] = useState(false);
  return (
    <Carte className="p-5">
      <div className="flex items-start gap-3"><FileSpreadsheet size={18} className="mt-0.5 shrink-0" style={{ color: C.teal }} />
        <div><div className="text-sm font-semibold">Importer un relevé pour le rapprochement</div>
          <div className="mt-0.5 text-xs" style={{ color: C.muted }}>Déposez le relevé exporté (CSV ou Excel) de votre Wave, Orange Money, MTN MoMo ou de votre banque. VIGIE en lit les encaissements et les rapproche de votre comptabilité du mois ({moisCourant ? libelleMois(moisCourant, true) : "en cours"}).</div></div>
      </div>
      <label onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files[0]) onFichier(e.dataTransfer.files[0]); }}
        className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center" style={{ borderColor: drag ? C.teal : C.hairline, background: drag ? "#F0F5F4" : "#fff" }}>
        <UploadCloud size={26} style={{ color: C.teal }} /><div className="mt-2 text-sm font-semibold">Glissez-déposez le relevé ici</div>
        <div className="mt-1 text-xs" style={{ color: C.muted }}>ou cliquez pour parcourir · .xlsx, .xls, .csv, .txt</div>
        <input type="file" accept=".xlsx,.xlsm,.xls,.csv,.txt" className="hidden" onChange={(e) => { if (e.target.files[0]) onFichier(e.target.files[0]); e.target.value = ""; }} /></label>
      {erreur && <div className="mt-3 flex items-start gap-2 rounded-lg p-2.5 text-[11px] leading-relaxed" style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B" }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {erreur}</div>}
    </Carte>
  );
}
/* ---------- connecteurs RÉELS : banque / mobile money via backend sécurisé ----------
   Aucun secret n'est saisi ni stocké dans le navigateur : la connexion ouvre
   le consentement hébergé du fournisseur (OAuth). Au retour, VIGIE lit les
   vraies transactions renvoyées par le backend et les rapproche. */
function ConnecteursAPI({ connecteurs = [], moisCourant, banqueEtat = {}, onConnecter, onSync, onDeconnecter }) {
  const estConnecte = (id) => connecteurs.find((c) => c.fournisseur === id);
  const nonConfigure = banqueEtat.dispo === false;
  const enCours = banqueEtat.enCours;
  const erreur = banqueEtat.erreur;
  return (
    <Carte className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3"><PlugZap size={18} className="mt-0.5 shrink-0" style={{ color: C.teal }} />
          <div><div className="text-sm font-semibold">Connecter une banque ou un mobile money</div>
            <div className="mt-0.5 text-xs" style={{ color: C.muted }}>VIGIE lit automatiquement le relevé réel via l'API du fournisseur et le rapproche de votre comptabilité du mois ({moisCourant ? libelleMois(moisCourant, true) : "en cours"}).</div></div></div>
        {connecteurs.length > 0 && <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: "#ECFDF5", color: C.vert }}><CheckCircle2 size={11} /> {connecteurs.length} source(s) connectée(s)</span>}
      </div>

      {nonConfigure && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border p-2.5 text-[11px] leading-relaxed" style={{ borderColor: "#FCD34D", background: "#FFFBEB", color: "#92400E" }}>
          <AlertTriangle size={13} className="mt-0.5 shrink-0" /> <span>La connexion bancaire n'est pas encore activée sur le serveur. Un administrateur doit configurer l'agrégateur (clés d'API côté backend). En attendant, utilisez l'import de fichier ou l'aperçu de démonstration ci-dessous.</span>
        </div>
      )}
      {erreur && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border p-2.5 text-[11px] leading-relaxed" style={{ borderColor: "#FCA5A5", background: "#FEF2F2", color: "#991B1B" }}>
          <AlertTriangle size={13} className="mt-0.5 shrink-0" /> <span>{erreur.message}</span>
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {FOURNISSEURS.map((f) => { const c = estConnecte(f.id); const busy = enCours === f.id; return (
          <div key={f.id} className="rounded-xl border" style={{ borderColor: C.hairline, background: "#fff" }}>
            <div className="flex items-center gap-3 p-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: f.couleur + "18" }}>{f.type === "banque" ? <Landmark size={16} style={{ color: f.couleur }} /> : <Smartphone size={16} style={{ color: f.couleur }} />}</div>
              <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{f.nom}</div><div className="truncate text-[11px]" style={{ color: C.muted }}>{c ? `${c.nb != null ? "Synchronisé · " + c.nb + " ligne(s)" : "Connecté"}${(c.sync || c.depuis) ? " · " + new Date(c.sync || c.depuis).toLocaleDateString("fr-FR") : ""}` : f.note}</div></div>
              {c
                ? <div className="flex gap-1"><button onClick={() => onSync(f.id)} disabled={busy} title="Resynchroniser" className="grid h-8 w-8 place-items-center rounded-lg border disabled:opacity-50" style={{ borderColor: C.hairline, color: C.teal }}><RefreshCw size={14} className={busy ? "animate-spin" : ""} /></button><button onClick={() => onDeconnecter(f.id)} disabled={busy} title="Déconnecter" className="grid h-8 w-8 place-items-center rounded-lg border disabled:opacity-50" style={{ borderColor: C.hairline, color: C.muted }}><X size={14} /></button></div>
                : <button onClick={() => onConnecter(f.id)} disabled={nonConfigure || busy} title={nonConfigure ? "Connexion bancaire non configurée sur le serveur" : "Connexion sécurisée (OAuth)"} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40" style={{ background: C.ink }}>{busy ? <><RefreshCw size={12} className="animate-spin" /> Ouverture…</> : <><ShieldCheck size={12} /> Connecter en sécurité</>}</button>}
            </div>
          </div>); })}
      </div>

      <div className="mt-3 rounded-lg p-2.5 text-[11px] leading-relaxed" style={{ background: C.canvas, color: C.muted }}>
        <ShieldCheck size={11} className="mr-1 inline" /> Connexion sécurisée : la lecture des encaissements passe par votre agrégateur (compte marchand configuré sur le serveur). Vos clés et identifiants ne transitent jamais par le navigateur — seules les transactions sont récupérées, via le serveur.
      </div>
    </Carte>
  );
}
function EnTeteRappro() { return <div><h2 className="text-lg font-semibold">Rapprochement bancaire</h2></div>; }
function ResultatRappro({ r, org, periode }) {
  const { montant, court } = useMontants();
  const [etatJ, setEtatJ] = useState(null); // null | 'envoi' | 'ok' | 'err'
  const journaliser = async () => {
    if (!org || etatJ === "envoi") return;
    setEtatJ("envoi");
    try {
      await journaliserRapprochement({ orgId: org.id, periode: periode || null, taux: r.taux, montantNonEnregistre: r.montantNonEnreg, nbPaires: r.paires.length, nbReleveOrphelins: r.releveOrphelins.length, nbComptaOrphelins: r.comptaOrphelins.length, nbReleve: r.nbReleve, nbCompta: r.nbCompta });
      setEtatJ("ok");
    } catch { setEtatJ("err"); }
  };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[["Lignes du relevé", r.nbReleve, C.ink], ["Rapprochées", `${pct(r.taux)}`, C.vert], ["Non enregistrés", r.releveOrphelins.length, C.rouge], ["À vérifier", r.comptaOrphelins.length, C.ambre]].map(([l, v, c], i) => (
          <Carte key={i} className="p-4"><div className="text-[11px] font-medium" style={{ color: C.muted }}>{l}</div><div className="mt-1 font-serif text-2xl font-semibold tabular-nums" style={{ color: c }}>{v}</div></Carte>))}
      </div>
      {r.montantNonEnreg > 0 && (
        <div className="flex items-start gap-3 rounded-xl p-4" style={{ background: "#FEF2F2", border: "1px solid #FECACA" }}>
          <AlertTriangle size={18} style={{ color: C.rouge, marginTop: 2 }} />
          <div className="text-sm"><span className="font-semibold" style={{ color: C.rouge }}>{montant(r.montantNonEnreg)} présents sur le relevé mais absents de votre comptabilité.</span></div>
        </div>
      )}
      <Carte>
        <div className="border-b px-5 py-3 text-sm font-semibold" style={{ borderColor: C.hairline }}>Encaissements non enregistrés</div>
        <div className="divide-y" style={{ borderColor: C.hairline }}>
          {r.releveOrphelins.map((o, i) => { const cfg = CANAUX[o.canal] || CANAUX["Autre"]; const Ic = cfg.icone; return (
            <div key={i} className="flex items-center gap-3 px-5 py-3 text-sm">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: cfg.c + "18" }}><Ic size={15} style={{ color: cfg.c }} /></div>
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{o.libelle}</div><div className="text-[11px]" style={{ color: C.muted }}>{o.canal} · {o.date}</div></div>
              <div className="text-right"><div className="font-semibold tabular-nums">{court(o.montant)}</div><div className="flex items-center justify-end gap-1 text-[11px]" style={{ color: C.rouge }}><XCircle size={11} /> à enregistrer</div></div>
            </div>); })}
        </div>
      </Carte>
      {org && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3" style={{ borderColor: C.hairline }}>
          <div className="text-[12px]" style={{ color: C.muted }}>Conservez une trace auditée de ce rapprochement (période, taux, écarts) dans votre journal.</div>
          {etatJ === "ok"
            ? <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: C.vert }}><CheckCircle2 size={14} /> Rapprochement journalisé</span>
            : <div className="flex items-center gap-2">
                {etatJ === "err" && <span className="text-xs" style={{ color: C.rouge }}>Échec — réessayez.</span>}
                <button onClick={journaliser} disabled={etatJ === "envoi"} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:opacity-40" style={{ background: C.ink }}><ShieldCheck size={14} /> {etatJ === "envoi" ? "Journalisation…" : "Journaliser ce rapprochement"}</button>
              </div>}
        </div>
      )}
    </div>
  );
}

/* ============================================================ PME : FINANCEMENT (+ consentement) ============================================================ */
function Financement({ profil: p, histo, goVue, institutions, partages, setPartages, valides }) {
  const sante = p.marge > 0.25 ? { l: "Solide", c: C.vert } : p.marge > 0.1 ? { l: "Correct", c: C.or } : { l: "Fragile", c: C.rouge };
  const ind = [["Taux d'encaissement", p.taux, "part des ventes déjà payées", p.taux > 0.7], ["Marge nette", p.marge, "(ventes − charges) / ventes", p.marge > 0.25], ["Poids des charges fixes", p.poidsFixe, "loyer + salaires / ventes", p.poidsFixe < 0.2]];
  return (
    <div className="space-y-5">
      <div><h2 className="text-lg font-semibold">Mon financement</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>Votre santé financière telle qu'un financeur la lirait — chaque élément expliqué, rien d'obscur.</p></div>
      <Carte className="flex flex-col items-center p-6 text-center">
        <div className="text-xs font-medium" style={{ color: C.muted }}>Votre situation ce mois-ci</div>
        <div className="mt-1 font-serif text-4xl font-semibold" style={{ color: sante.c }}>{sante.l}</div>
      </Carte>
      <Carte className="p-5">
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2"><div className="text-sm font-semibold">Votre évolution sur {histo.length} mois</div><button onClick={() => goVue("analyse")} className="text-xs font-semibold" style={{ color: C.teal }}>Analyse détaillée →</button></div>
        <div className="mb-3 text-[11px]" style={{ color: C.muted }}>Votre score VIGIE, mois par mois.</div>
        {histo.length < 2 ? <div className="rounded-lg p-3 text-sm" style={{ background: C.canvas, color: C.muted }}>Votre fichier couvre un seul mois ({histo[0].mois}, score {histo[0].score}/100) : importez plusieurs mois pour suivre votre évolution.</div> : <ResponsiveContainer width="100%" height={160}>
          <AreaChart data={histo} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
            <defs><linearGradient id="gfin" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.teal} stopOpacity={0.25} /><stop offset="100%" stopColor={C.teal} stopOpacity={0} /></linearGradient></defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#EEF0ED" vertical={false} /><XAxis dataKey="mois" tick={{ fontSize: 11, fill: C.ink }} axisLine={false} tickLine={false} /><YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: C.muted }} width={28} axisLine={false} tickLine={false} />
            <Tooltip formatter={(v) => [`${v}/100`, "Score"]} contentStyle={{ borderRadius: 8, border: `1px solid ${C.hairline}`, fontSize: 12 }} /><ReferenceLine y={SEUIL_ALERTE} stroke={C.rouge} strokeDasharray="4 3" /><Area type="monotone" dataKey="score" stroke={C.teal} strokeWidth={2.2} fill="url(#gfin)" dot={{ r: 3, fill: C.teal }} />
          </AreaChart>
        </ResponsiveContainer>}
      </Carte>
      <Carte className="p-5"><div className="mb-3 text-sm font-semibold">Ce qui compte pour un financeur</div>
        <div className="space-y-3">{ind.map(([l, v, note, bon], i) => (
          <div key={i}><div className="flex items-center justify-between text-sm"><span className="font-medium">{l}</span><span className="text-xs font-semibold" style={{ color: bon ? C.vert : C.ambre }}>{pct(v)}</span></div>
            <div className="mt-1"><Barre valeur={v * 100} couleur={bon ? C.vert : C.ambre} /></div><div className="mt-1 text-[11px]" style={{ color: C.muted }}>{note}</div></div>))}
        </div>
      </Carte>
      <Carte className="p-5">
        <div className="flex items-start gap-3"><Link2 size={18} style={{ color: C.teal, marginTop: 2 }} />
          <div><div className="text-sm font-semibold">Partager mon profil avec mes institutions partenaires</div>
            <p className="mt-1 text-sm" style={{ color: C.muted }}>Choisissez les établissements autorisés à consulter votre profil. Vous restez propriétaire de vos données et pouvez retirer un accès à tout moment.</p></div></div>
        <div className="mt-4 space-y-2">
          {institutions.map((inst) => {
            const on = partages.includes(inst.id); const validee = (valides[inst.id] || []).includes(0);
            return (
              <div key={inst.id} className="flex items-center justify-between rounded-lg border p-3" style={{ borderColor: C.hairline, background: on ? "#F0F5F4" : "#fff" }}>
                <div><div className="text-sm font-medium">{inst.nom}</div>
                  <div className="text-[11px]" style={{ color: validee ? C.vert : C.muted }}>{on ? (validee ? "Profil partagé · dossier validé" : "Profil partagé · en attente de validation") : "Non partagé"}</div></div>
                <button onClick={() => setPartages(on ? partages.filter((x) => x !== inst.id) : [...partages, inst.id])} role="switch" aria-checked={on} className="relative h-6 w-11 shrink-0 rounded-full" style={{ background: on ? C.teal : "#CBD2CC" }}><span className="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all" style={{ left: on ? 22 : 2 }} /></button>
              </div>
            );
          })}
        </div>
      </Carte>
    </div>
  );
}

function ficheData(e, aujourdhui = debutJour(new Date())) {
  const noms = [["Jours de trésorerie", 0.22], ["Régularité des encaissements", 0.20], ["Tendance du CA", 0.15], ["Poids des charges fixes", 0.15], ["Stabilité du solde", 0.14], ["Discipline de trésorerie", 0.14]];
  if (e.isFocus && e.profil) {
    const p = e.profil;
    return { bridge: { encaisse: p.encaisse, creances: p.creances, decaisse: p.decaisse, projete: p.projete }, histo: e.histo, signaux: e.signaux }; // signaux réels du dernier mois
  }
  const r = rng(1000 + e.id); const serie = []; let solde = e.ead * (0.12 + r() * 0.1); const net = e.score > 60 ? 1 : e.score > 50 ? 0.4 : -0.5;
  for (let d = 0; d <= 60; d++) { const date = ajouterJoursA(aujourdhui, d); // projection à partir d'aujourd'hui
    const choc = (d === 22 || d === 44) ? -e.ead * 0.11 : 0; solde += net * (e.ead * 0.004) * (0.6 + r() * 0.8) + choc; serie.push({ d, date, dateLabel: date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" }), solde }); }
  const rupture = serie.find((p) => p.d > 0 && p.solde < 0);
  const signaux = noms.map(([nom, poids]) => ({ nom, poids, score: Math.max(5, Math.min(98, e.score + Math.round((r() - 0.5) * 34))) }));
  return { serie, rupture, signaux };
}

/* ============================================================ RECOMMANDATIONS (alerte précoce → action) ============================================================
   Détecter (alerte précoce) → diagnostiquer (points de vigilance) → recommander (modèles modifiables
   par l'institution, relus par un conseiller avant l'envoi) → dialoguer (réponse de la PME) → mesurer.
   Démo sans serveur : les messages vivent en mémoire ; seule la PME importée a un espace consultable. */
const NIVEAUX = {
  Conseil: { c: C.teal, bg: "#F0F5F4", bd: "#B7D7D3" },
  Vigilance: { c: C.ambre, bg: "#FFFBEB", bd: "#FDE68A" },
  "Action requise": { c: C.rouge, bg: "#FEF2F2", bd: "#FECACA" },
};
const DELAI_DEFAUT = { Conseil: 0, Vigilance: 15, "Action requise": 7 }; // jours laissés pour répondre
const ETATS_NOTIF = { "Envoyée": { c: C.muted, bg: "#EEF0ED" }, "Lue": { c: C.teal, bg: "#F0F5F4" }, "Réponse reçue": { c: C.ambre, bg: "#FFFBEB" }, "Résolue": { c: C.vert, bg: "#ECFDF5" }, "À escalader": { c: C.rouge, bg: "#FEF2F2" } };
const REPONSES = [
  ["compris", "J'ai compris", CheckCheck, null],
  ["plan", "Je propose un plan", ClipboardList, "Décrivez ce que vous comptez faire, et d'ici quand."],
  ["rdv", "Je demande un rendez-vous", CalendarClock, "Indiquez vos disponibilités (jour, heure, à l'agence ou par téléphone)."],
  ["precision", "J'apporte une précision", MessageSquare, "Expliquez ce qui se passe de votre côté."],
];
const PRECISIONS = ["Baisse saisonnière (hivernage, Tabaski, Magal…)", "Un client important a payé en retard", "Achat de stock exceptionnel ce mois-ci"];
const libelleReponse = (type) => REPONSES.find((r) => r[0] === type)[1];
const DELAI_RELANCE = 14; // jours : un même point n'est pas signalé deux fois dans cet intervalle
const DELAI_REVERIF = 15; // jours : revérification des signaux après l'envoi
const ECRAN_POINT = { "Données à actualiser": ["import", "Import"], "Ventes impayées": ["tresorerie", "Ma trésorerie"], "Encaissements non enregistrés": ["rapprochement", "Rapprochement"], "Poids des charges fixes": ["financement", "Mon financement"] };
const MODELES_DEFAUT = {
  "Données à actualiser": { titre: "Merci d'actualiser vos données", texte: "Les dernières données que vous partagez avec nous datent du {valeur} : un fichier à jour nous permettra de vérifier votre situation actuelle.", actions: ["Importer dans VIGIE un fichier de gestion à jour", "Inclure les ventes et dépenses des dernières semaines"] },
  "Tension de trésorerie": { titre: "Une tension de trésorerie est possible", texte: "Au rythme actuel, votre solde pourrait passer sous zéro vers le {valeur}.", actions: ["Prendre rendez-vous avec votre conseiller", "Anticiper les paiements importants des prochaines semaines"] },
  "Jours de trésorerie": { titre: "Votre réserve de trésorerie s'amenuise", texte: "Votre trésorerie disponible couvre moins de jours de charges qu'auparavant ({valeur}).", actions: ["Reporter ou fractionner le prochain achat de stock", "Négocier un délai de paiement avec un fournisseur", "Mettre de côté une partie des encaissements de la semaine"] },
  "Régularité des encaissements": { titre: "Vos rentrées d'argent deviennent irrégulières", texte: "Vos encaissements arrivent par à-coups ces dernières semaines ({valeur}).", actions: ["Relancer les clients qui ont des factures en attente", "Proposer le paiement par Wave ou Orange Money", "Convenir d'un échéancier avec les gros clients"] },
  "Tendance du CA": { titre: "Votre chiffre d'affaires recule", texte: "Vos ventes sont orientées à la baisse ({valeur}).", actions: ["Repérer les produits ou les clients en recul", "Relancer vos clients habituels", "Faire le point avec votre conseiller sur la saison à venir"] },
  "Poids des charges fixes": { titre: "Vos charges fixes pèsent lourd", texte: "Le loyer et les salaires représentent une part élevée de vos ventes ({valeur}).", actions: ["Revoir les charges qui peuvent être réduites ou étalées", "Renégocier le loyer ou son échéance"] },
  "Stabilité du solde": { titre: "Votre solde varie fortement", texte: "Votre solde de trésorerie connaît de fortes variations ({valeur}).", actions: ["Étaler les gros achats sur plusieurs semaines", "Éviter de concentrer plusieurs paiements importants le même jour"] },
  "Discipline de trésorerie": { titre: "Des échéances méritent attention", texte: "Le suivi de vos échéances et de vos règlements mérite attention ({valeur}).", actions: ["Lister les paiements à venir sur 30 jours", "Établir un échéancier avec les fournisseurs concernés"] },
  "Ventes impayées": { titre: "Des ventes restent à encaisser", texte: "Des factures clients restent impayées : {valeur}.", actions: ["Relancer les clients concernés", "Proposer un paiement fractionné ou par mobile money", "Fixer une date limite de règlement"] },
  "Encaissements non enregistrés": { titre: "Des encaissements manquent dans votre comptabilité", texte: "Votre rapprochement fait apparaître des encaissements non enregistrés : {valeur}.", actions: ["Enregistrer ces encaissements dans votre fichier", "Faire le rapprochement à chaque fin de mois"] },
};
const MSG_FCFA = formateurs("XOF"); // les messages sont rédigés en FCFA, la devise de la PME
const dateLongue = (d) => premier(d.toLocaleDateString("fr-FR", d.getFullYear() === new Date().getFullYear() ? { day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" }));
const dateHeure = (d) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + " à " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const ajouterJours = (d, j) => new Date(d.getTime() + j * 864e5);
const remplir = (texte, vars) => texte.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;

// ce que l'institution observe dans les données partagées : projection, signaux faibles, profil, rapprochement
function pointsVigilance(e, f, aujourdhui) {
  const pts = [];
  if (e.isFocus && e.joursDepuisDonnees > SEUILS_FRAICHEUR.aJour) pts.push({ cle: "Données à actualiser", valeur: `${dateLongue(e.donneesDu)}, il y a ${e.joursDepuisDonnees} jours`, grave: e.joursDepuisDonnees > SEUILS_FRAICHEUR.aActualiser });
  const tension = f.rupture ? f.rupture.date : e.dateTension; // projection du portefeuille, ou analyse du fichier de la PME
  if (tension && ecartJours(tension, aujourdhui) >= 0) pts.push({ cle: "Tension de trésorerie", valeur: dateLongue(tension), grave: true }); // une date déjà passée n'est pas une prévision
  [...f.signaux].filter((s) => s.score < 65 && !s.neutre).sort((a, b) => a.score - b.score).forEach((s) => pts.push({ cle: s.nom, valeur: `indicateur à ${s.score}/100`, grave: s.score < 45 }));
  const p = e.profil;
  if (p && p.ventesTotal && p.creances / p.ventesTotal > 0.15) pts.push({ cle: "Ventes impayées", valeur: `${MSG_FCFA.montant(p.creances)}, soit ${pct(p.creances / p.ventesTotal)} des ventes du mois (${pluriel(p.nbCreances, "facture")})` });
  if (e.rappro && e.rappro.nonEnregistre > 0) pts.push({ cle: "Encaissements non enregistrés", valeur: `${MSG_FCFA.montant(e.rappro.nonEnregistre)} (${pluriel(e.rappro.nb, "opération")})` });
  return pts;
}
function niveauDefaut(e) {
  if (e.dpd > 30) return "Action requise";
  if (e.dpd > 0) return "Vigilance";
  if (e.alertePrecoce) return e.joursAvantStress < 20 ? "Action requise" : e.joursAvantStress <= 45 ? "Vigilance" : "Conseil";
  return "Conseil";
}
function rediger(e, instNom, conseiller, pts, modeles) {
  const vars = { pme: e.nom, institution: instNom };
  const lignes = pts.map((pt) => "– " + remplir(modeles[pt.cle].texte, { ...vars, valeur: pt.valeur }));
  const suite = e.dpd === 0
    ? "Aucune échéance n'est en retard : c'est le bon moment pour agir. Les actions ci-dessous peuvent vous aider, et je reste disponible pour en parler."
    : "Nous souhaitons trouver avec vous la meilleure solution. Les actions ci-dessous sont une première piste, et je reste disponible pour en parler.";
  return {
    titre: pts.length === 1 ? remplir(modeles[pts[0].cle].titre, vars) : "Quelques points de vigilance sur votre trésorerie",
    message: `Bonjour ${e.nom},\n\nEn suivant les données de trésorerie que vous partagez avec ${instNom}, nous avons relevé ${pts.length > 1 ? "quelques points de vigilance" : "un point de vigilance"} :\n${lignes.join("\n")}\n\n${suite}\n\n${conseiller} — ${instNom}`,
    actions: [...new Set(pts.flatMap((pt) => modeles[pt.cle].actions.map((a) => a.trim()).filter(Boolean)))],
  };
}
function NiveauChip({ niveau }) { const s = NIVEAUX[niveau]; return <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: s.bg, color: s.c, border: `1px solid ${s.bd}` }}>{niveau}</span>; }
function EtatChip({ etat, icone }) { const s = ETATS_NOTIF[etat]; return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: s.bg, color: s.c }}>{icone && <Send size={9} />}{etat}</span>; }
const CHAMP = "w-full rounded-lg border bg-white px-3 py-2 text-sm outline-none focus:border-[#0F766E]";
function Etiquette({ children, droite }) { return <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold" style={{ color: C.muted }}><span>{children}</span>{droite}</div>; }

/* ---------- institution : points de vigilance et rédaction, sur la fiche emprunteur ---------- */
function SectionRecommandation({ e, points, inst, modeles, notifs, onEnvoyer }) {
  const [redaction, setRedaction] = useState(false);
  const [envoye, setEnvoye] = useState(false);
  const bloques = {}; // point → date du dernier envoi, s'il date de moins de DELAI_RELANCE jours
  notifs.forEach((n) => { if ((new Date() - n.envoyeLe) / 864e5 < DELAI_RELANCE) n.points.forEach((cle) => { if (!bloques[cle] || n.envoyeLe > bloques[cle]) bloques[cle] = n.envoyeLe; }); });
  const disponibles = points.filter((pt) => !bloques[pt.cle]);
  return (
    <Carte className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3"><Lightbulb size={18} className="mt-0.5 shrink-0" style={{ color: C.ambre }} />
          <div><div className="text-sm font-semibold">Points de vigilance {points.length > 0 && <span className="font-normal" style={{ color: C.muted }}>· {points.length}</span>}</div>
            <div className="mt-0.5 text-xs" style={{ color: C.muted }}>Ce que montrent les données partagées par l'emprunteur. Transformez-les en recommandation : vous relisez et ajustez avant l'envoi.</div></div></div>
        {!redaction && disponibles.length > 0 && <button onClick={() => { setRedaction(true); setEnvoye(false); }} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-white" style={{ background: C.ink }}><Send size={14} /> Préparer une recommandation</button>}
      </div>
      {points.length === 0 ? <div className="mt-4 rounded-lg p-3 text-sm" style={{ background: "#ECFDF5", color: C.vert }}>Aucun point de vigilance : les signaux sont au vert.</div> : (
        <ul className="mt-4 divide-y rounded-lg border" style={{ borderColor: C.hairline }}>
          {points.map((pt) => { const b = bloques[pt.cle]; return (
            <li key={pt.cle} className="flex items-start gap-3 px-3 py-2.5 text-sm" style={{ borderColor: C.hairline }}>
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: pt.grave ? C.rouge : C.ambre }} />
              <div className="min-w-0 flex-1"><span className="font-medium">{pt.cle}</span> <span style={{ color: C.muted }}>· {pt.valeur}</span>
                {b && <div className="text-[11px]" style={{ color: C.muted }}>Déjà signalé le {dateLongue(b)} — nouvel envoi possible à partir du {dateLongue(ajouterJours(b, DELAI_RELANCE))}</div>}</div>
            </li>); })}
        </ul>
      )}
      {envoye && <div className="mt-4 flex items-start gap-2 rounded-lg p-3 text-sm" style={{ background: "#ECFDF5", color: C.vert }}><CheckCircle2 size={16} className="mt-0.5 shrink-0" /> <span>Recommandation envoyée à {e.nom}. {e.isFocus ? "La PME la retrouve dans son espace, onglet Recommandations." : "Elle est enregistrée dans l'onglet Suivi."}</span></div>}
      {redaction && <Redaction e={e} points={disponibles} inst={inst} modeles={modeles} onEnvoyer={(c) => { onEnvoyer(c); setRedaction(false); setEnvoye(true); }} onAnnuler={() => setRedaction(false)} />}
      {notifs.length > 0 && (
        <div className="mt-5"><div className="mb-2 text-xs font-semibold" style={{ color: C.muted }}>Messages envoyés à cet emprunteur</div>
          <div className="divide-y rounded-lg border" style={{ borderColor: C.hairline }}>{notifs.map((n) => (
            <div key={n.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs" style={{ borderColor: C.hairline }}><span style={{ color: C.muted }}>{dateHeure(n.envoyeLe)}</span><span className="min-w-0 flex-1 truncate font-medium">{n.titre}</span><NiveauChip niveau={n.niveau} /><EtatChip etat={n.statut} /></div>))}</div></div>
      )}
    </Carte>
  );
}
function Redaction({ e, points, inst, modeles, onEnvoyer, onAnnuler }) {
  const [choisis, setChoisis] = useState(() => points.slice(0, 3).map((pt) => pt.cle));
  const [niveau, setNiveau] = useState(() => niveauDefaut(e));
  const [delai, setDelai] = useState(() => DELAI_DEFAUT[niveauDefaut(e)]);
  const [conseiller, setConseiller] = useState(inst.conseiller);
  const [manuel, setManuel] = useState(null); // null : le brouillon suit les modèles ; sinon, texte retouché à la main
  const [nouvelle, setNouvelle] = useState("");
  const retenus = points.filter((pt) => choisis.includes(pt.cle));
  const brouillon = manuel || (retenus.length ? rediger(e, inst.nom, conseiller, retenus, modeles) : { titre: "", message: "", actions: [] });
  const modifier = (champ, v) => setManuel({ ...brouillon, [champ]: v });
  const ajouterAction = () => { if (nouvelle.trim()) { modifier("actions", [...brouillon.actions, nouvelle.trim()]); setNouvelle(""); } };
  const pret = retenus.length > 0 && brouillon.titre.trim() && brouillon.message.trim();
  return (
    <div className="mt-5 grid gap-6 border-t pt-5 lg:grid-cols-2" style={{ borderColor: C.hairline }}>
      <div className="space-y-4">
        <div className="text-sm font-semibold">Rédiger la recommandation</div>
        <fieldset>
          <legend className="mb-1.5 text-xs font-semibold" style={{ color: C.muted }}>Points à inclure</legend>
          <div className="space-y-1.5">{points.map((pt) => (
            <label key={pt.cle} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 accent-[#0F766E]" checked={choisis.includes(pt.cle)} onChange={() => setChoisis(choisis.includes(pt.cle) ? choisis.filter((c) => c !== pt.cle) : [...choisis, pt.cle])} /><span>{pt.cle} <span style={{ color: C.muted }}>· {pt.valeur}</span></span></label>))}</div>
          {manuel && <div className="mt-1.5 text-[11px]" style={{ color: C.muted }}>Message retouché à la main : il ne suit plus les points cochés.</div>}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Etiquette>Niveau</Etiquette>
            <div className="flex flex-wrap gap-1">{Object.keys(NIVEAUX).map((nv) => (
              <button key={nv} onClick={() => { setNiveau(nv); setDelai(DELAI_DEFAUT[nv]); }} aria-pressed={niveau === nv} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold" style={niveau === nv ? { background: NIVEAUX[nv].bg, color: NIVEAUX[nv].c, borderColor: NIVEAUX[nv].bd } : { borderColor: C.hairline, color: C.muted }}>{nv}</button>))}</div></div>
          <div><Etiquette>Réponse souhaitée</Etiquette>
            <select aria-label="Délai de réponse souhaité" value={delai} onChange={(ev) => setDelai(Number(ev.target.value))} className={CHAMP} style={{ borderColor: C.hairline }}><option value={0}>Sans délai</option><option value={7}>Sous 7 jours</option><option value={15}>Sous 15 jours</option><option value={30}>Sous 30 jours</option></select></div>
        </div>
        <div><Etiquette>Titre</Etiquette><input aria-label="Titre" value={brouillon.titre} onChange={(ev) => modifier("titre", ev.target.value)} className={CHAMP} style={{ borderColor: C.hairline }} /></div>
        <div><Etiquette droite={manuel && <button onClick={() => setManuel(null)} className="inline-flex items-center gap-1 font-medium" style={{ color: C.teal }}><RotateCcw size={11} /> Repartir des modèles</button>}>Message</Etiquette>
          <textarea aria-label="Message" rows={11} value={brouillon.message} onChange={(ev) => modifier("message", ev.target.value)} className={CHAMP + " leading-relaxed"} style={{ borderColor: C.hairline }} /></div>
        <div><Etiquette>Actions proposées</Etiquette>
          <ul className="space-y-1.5">{brouillon.actions.map((a, i) => (
            <li key={i} className="flex items-center gap-2"><input aria-label={`Action ${i + 1}`} value={a} onChange={(ev) => modifier("actions", brouillon.actions.map((x, j) => (j === i ? ev.target.value : x)))} className={CHAMP + " py-1.5"} style={{ borderColor: C.hairline }} />
              <button onClick={() => modifier("actions", brouillon.actions.filter((_, j) => j !== i))} aria-label="Retirer cette action" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border" style={{ borderColor: C.hairline, color: C.muted }}><X size={14} /></button></li>))}</ul>
          <div className="mt-1.5 flex gap-2"><input aria-label="Nouvelle action" value={nouvelle} onChange={(ev) => setNouvelle(ev.target.value)} onKeyDown={(ev) => { if (ev.key === "Enter") ajouterAction(); }} placeholder="Ajouter une action…" className={CHAMP + " py-1.5"} style={{ borderColor: C.hairline }} />
            <button onClick={ajouterAction} disabled={!nouvelle.trim()} className="inline-flex shrink-0 items-center gap-1 rounded-lg border px-3 text-xs font-semibold disabled:opacity-40" style={{ borderColor: C.hairline }}><Plus size={13} /> Ajouter</button></div></div>
        <div><Etiquette>Signé par</Etiquette><input aria-label="Signé par" value={conseiller} onChange={(ev) => setConseiller(ev.target.value)} className={CHAMP} style={{ borderColor: C.hairline }} /></div>
      </div>
      <div className="space-y-3">
        <div className="text-sm font-semibold">Aperçu côté PME</div>
        <CarteNotif apercu n={{ id: "apercu", instNom: inst.nom, niveau, delai, titre: brouillon.titre, message: brouillon.message, actions: brouillon.actions.filter((a) => a.trim()).map((texte) => ({ texte, fait: false })), points: retenus.map((pt) => pt.cle), envoyeLe: new Date(), statut: "Envoyée", reponse: null }} />
        <div className="rounded-lg p-3 text-[11px] leading-relaxed" style={{ background: C.canvas, color: C.muted }}>
          Rien n'est envoyé automatiquement : la recommandation part seulement quand vous cliquez sur « Envoyer ». Un même point ne peut pas être signalé deux fois en moins de {DELAI_RELANCE} jours.
          {!e.isFocus && " Démo : seule la PME importée dispose d'un espace consultable ; pour cet emprunteur, l'envoi est enregistré dans le Suivi, sans réponse simulée."}
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={onAnnuler} className="rounded-lg border px-4 py-2 text-sm font-medium" style={{ borderColor: C.hairline }}>Annuler</button>
          <button disabled={!pret} onClick={() => onEnvoyer({ niveau, delai, conseiller, titre: brouillon.titre.trim(), message: brouillon.message.trim(), actions: brouillon.actions.map((a) => a.trim()).filter(Boolean), points: retenus.map((pt) => pt.cle) })} className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" style={{ background: C.vert }}><Send size={14} /> Envoyer à la PME</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- message tel que la PME le reçoit (aussi utilisé comme aperçu) ---------- */
function CarteNotif({ n, apercu = false, onLire, onRepondre, onCocher, goVue, lectureSeule = false }) {
  const { aujourdhui } = useAujourdhui();
  const [ouvert, setOuvert] = useState(apercu);
  const [mode, setMode] = useState(null);
  const [texte, setTexte] = useState("");
  const nv = NIVEAUX[n.niveau];
  const nouveau = !apercu && n.statut === "Envoyée";
  const echeance = n.delai ? ajouterJours(n.envoyeLe, n.delai) : null;
  const liens = Object.values(Object.fromEntries(n.points.filter((cle) => ECRAN_POINT[cle]).map((cle) => [ECRAN_POINT[cle][0], ECRAN_POINT[cle]])));
  const basculer = () => { if (!ouvert && n.statut === "Envoyée") onLire?.(n.id); setOuvert(!ouvert); };
  const annuler = () => { setMode(null); setTexte(""); };
  const entete = (
    <>
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: nv.bg }}><Landmark size={16} style={{ color: nv.c }} /></div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]"><span className="font-semibold" style={{ color: C.ink }}>{n.instNom}</span><NiveauChip niveau={n.niveau} />{nouveau && <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white" style={{ background: C.rouge }}>Nouveau</span>}<span style={{ color: C.muted }}>{dateHeure(n.envoyeLe)}</span></div>
        <div className="mt-1 text-sm font-semibold">{n.titre || "Sans titre"}</div>
      </div>
    </>
  );
  return (
    <Carte className="overflow-hidden" style={{ borderLeft: `3px solid ${nv.c}` }}>
      {apercu ? <div className="flex items-start gap-3 p-4">{entete}</div>
        : <button onClick={basculer} aria-expanded={ouvert} className="flex w-full items-start gap-3 p-4 text-left hover:bg-[#FAFBFA]">{entete}<ChevronDown size={16} className={"mt-2 shrink-0 transition-transform " + (ouvert ? "rotate-180" : "")} style={{ color: C.muted }} /></button>}
      {ouvert && (
        <div className="space-y-4 border-t px-4 pb-4 pt-3" style={{ borderColor: C.hairline }}>
          <p className="whitespace-pre-line text-sm leading-relaxed">{n.message}</p>
          {n.actions.length > 0 && (
            <div><div className="mb-2 text-xs font-semibold">Actions proposées</div>
              <ul className="space-y-1.5">{n.actions.map((a, i) => (
                <li key={i}><label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 accent-[#0F766E]" checked={a.fait} disabled={apercu || lectureSeule} onChange={() => onCocher?.(n.id, i)} /><span style={{ color: a.fait ? C.muted : C.ink, textDecoration: a.fait ? "line-through" : "none" }}>{a.texte}</span></label></li>))}</ul></div>
          )}
          {echeance && <div className="flex items-center gap-1.5 text-xs font-medium" style={{ color: nv.c }}><CalendarClock size={13} /> Réponse souhaitée avant le {dateLongue(echeance)} · {n.reponse ? "répondu" : ecartJours(echeance, aujourdhui) < 0 ? `délai dépassé (${relatif(ecartJours(echeance, aujourdhui))})` : relatif(ecartJours(echeance, aujourdhui))}</div>}
          {!apercu && liens.length > 0 && <div className="flex flex-wrap gap-3">{liens.map(([vue, lbl]) => <button key={vue} onClick={() => goVue(vue)} className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: C.teal }}>Voir « {lbl} » <ChevronRight size={13} /></button>)}</div>}
          {n.statut === "Résolue" && <div className="text-xs font-medium" style={{ color: C.vert }}>Point clos par {n.instNom}.</div>}
          {n.statut === "À escalader" && <div className="text-xs font-medium" style={{ color: C.ambre }}>Votre conseiller va vous recontacter.</div>}
          {!lectureSeule && (n.reponse ? (
            <div className="rounded-lg p-3 text-xs" style={{ background: C.canvas }}><span className="font-semibold">Votre réponse · {libelleReponse(n.reponse.type)}</span> <span style={{ color: C.muted }}>· {dateHeure(n.reponse.le)}</span>{n.reponse.texte && <p className="mt-1 whitespace-pre-line text-sm">{n.reponse.texte}</p>}</div>
          ) : mode ? (
            <div className="space-y-2 rounded-lg border p-3" style={{ borderColor: C.hairline }}>
              <div className="text-xs font-semibold">{libelleReponse(mode)}</div>
              {mode === "precision" && <div className="flex flex-wrap gap-1.5">{PRECISIONS.map((pr) => <button key={pr} onClick={() => setTexte(texte ? texte + "\n" + pr : pr)} className="rounded-full border px-2.5 py-1 text-[11px]" style={{ borderColor: C.hairline, color: C.muted }}>{pr}</button>)}</div>}
              <textarea rows={3} value={texte} onChange={(ev) => setTexte(ev.target.value)} placeholder={REPONSES.find((r) => r[0] === mode)[3]} aria-label={libelleReponse(mode)} className={CHAMP} style={{ borderColor: C.hairline }} />
              <div className="flex justify-end gap-2"><button onClick={annuler} className="rounded-lg border px-3 py-1.5 text-xs font-medium" style={{ borderColor: C.hairline }}>Annuler</button>
                <button onClick={() => { onRepondre(n.id, mode, texte.trim()); annuler(); }} disabled={!texte.trim()} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40" style={{ background: C.ink }}>Envoyer ma réponse</button></div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">{REPONSES.map(([id, lbl, Ic, aide]) => (
              <button key={id} disabled={apercu} onClick={() => (aide ? setMode(id) : onRepondre(n.id, id, ""))} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:cursor-default" style={{ borderColor: C.hairline, color: C.ink }}><Ic size={13} style={{ color: C.teal }} /> {lbl}</button>))}</div>
          ))}
        </div>
      )}
    </Carte>
  );
}

/* ---------- PME : recommandations RÉELLES (via /api/recommendations) ---------- */
const STATUT_RECO = { sent: "Envoyée", read: "Lue", replied: "Réponse reçue", closed: "Résolue" };
// Adapte une recommandation du serveur (avec ses events) à la forme CarteNotif.
function recoVersNotif(r) {
  const niveau = NIVEAUX[r.level] ? r.level : "Conseil";
  const actions = Array.isArray(r.actions)
    ? r.actions.map((a) => (typeof a === "string" ? { texte: a, fait: false } : { texte: a.texte || a.text || "", fait: !!a.fait }))
    : [];
  const events = Array.isArray(r.events) ? r.events : [];
  const rep = [...events].reverse().find((e) => e.event === "reply");
  const reponse = rep ? { type: rep.payload?.type || "autre", texte: rep.payload?.texte || "", le: rep.at ? new Date(rep.at) : new Date() } : null;
  return { id: r.id, instNom: r.institution_name || "Institution partenaire", niveau, titre: r.title || "", message: r.body || "", actions, points: [], delai: null, envoyeLe: r.sent_at ? new Date(r.sent_at) : new Date(), statut: STATUT_RECO[r.status] || "Lue", reponse };
}
function RecommandationsReelles({ org, goVue }) {
  const [recos, setRecos] = useState(null);
  const [erreur, setErreur] = useState(null);
  const charger = useCallback(() => {
    let vivant = true;
    listerRecommandations(org.id)
      .then((r) => { if (vivant) setRecos((r.recommendations || []).map(recoVersNotif)); })
      .catch((e) => { if (vivant) { setErreur(e.message || "Lecture impossible."); setRecos([]); } });
    return () => { vivant = false; };
  }, [org.id]);
  useEffect(charger, [charger]);

  const onLire = (id) => { evenementRecommandation({ recommendationId: id, event: "read" }).then(charger).catch(() => {}); };
  const onRepondre = (id, type, texte) => { evenementRecommandation({ recommendationId: id, event: "reply", payload: { type, texte } }).then(charger).catch((e) => setErreur(e.message || "Envoi impossible.")); };
  const onCocher = (id, i) => {
    const n = (recos || []).find((x) => x.id === id);
    const fait = !(n && n.actions[i] && n.actions[i].fait);
    evenementRecommandation({ recommendationId: id, event: "action_done", payload: { index: i, fait } }).then(charger).catch(() => {});
  };

  if (recos == null) return <div className="text-sm" style={{ color: C.muted }}>Chargement…</div>;
  return (
    <>
      {erreur && <div className="mb-4 rounded-lg px-3 py-2 text-xs" style={{ background: "#FEF2F2", color: C.rouge }}>{erreur}</div>}
      <Recommandations notifs={recos} goVue={goVue} onLire={onLire} onRepondre={onRepondre} onCocher={onCocher} />
    </>
  );
}

/* ---------- PME : mes recommandations ---------- */
function Recommandations({ notifs, onLire, onRepondre, onCocher, goVue, lectureSeule = false }) {
  const aTraiter = lectureSeule ? 0 : notifs.filter((n) => !n.reponse && n.statut !== "Résolue").length;
  return (
    <div className="space-y-5">
      <div><h2 className="text-lg font-semibold">Mes recommandations</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>Les conseils de vos institutions partenaires, établis à partir des données que vous leur partagez.{lectureSeule ? "" : " Ils servent à agir tôt : vous pouvez répondre, proposer un plan ou demander un rendez-vous."}</p></div>
      {notifs.length === 0 ? <Vide icone={Bell} titre="Aucune recommandation pour l'instant" texte="Quand une institution avec qui vous partagez votre profil vous enverra un conseil, il apparaîtra ici." /> : (
        <>
          {aTraiter > 0 && <div className="text-xs font-semibold" style={{ color: C.ambre }}>{pluriel(aTraiter, "recommandation")} en attente de votre réponse</div>}
          <div className="space-y-3">{notifs.map((n) => <CarteNotif key={n.id} n={n} onLire={onLire} onRepondre={onRepondre} onCocher={onCocher} goVue={goVue} lectureSeule={lectureSeule} />)}</div>
        </>
      )}
    </div>
  );
}

/* ---------- institution : suivi des messages et modèles ---------- */
function Suivi({ notifs, instNom, modeles, modelesPerso, setModele, resetModele, onCloturer, onOpen, setVue }) {
  const [onglet, setOnglet] = useState("messages");
  const [ouvert, setOuvert] = useState(null);
  const nb = (f) => notifs.filter(f).length;
  const reponses = nb((n) => n.reponse);
  return (
    <div className="space-y-5">
      <div><h2 className="text-lg font-semibold">Suivi des recommandations</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>Les messages envoyés par {instNom} à partir de l'alerte précoce, et les réponses des PME. Chaque envoi est relu par un conseiller et horodaté.</p></div>
      <div className="flex gap-1">{[["messages", `Messages (${notifs.length})`], ["modeles", "Modèles"]].map(([id, lbl]) => (
        <button key={id} onClick={() => setOnglet(id)} className="rounded-lg px-3 py-1.5 text-xs font-medium" style={{ background: onglet === id ? C.ink : "#fff", color: onglet === id ? "#fff" : C.muted, border: `1px solid ${C.hairline}` }}>{lbl}</button>))}</div>
      {onglet === "modeles" ? <Modeles instNom={instNom} modeles={modeles} modelesPerso={modelesPerso} setModele={setModele} resetModele={resetModele} />
        : notifs.length === 0 ? <Vide icone={Send} titre="Aucune recommandation envoyée" texte="Ouvrez un emprunteur depuis l'Alerte précoce : ses points de vigilance y sont listés, prêts à devenir une recommandation." action="Voir l'alerte précoce" onAction={() => setVue("watch")} />
        : (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">{[["Envoyées", notifs.length, C.ink], ["Lues", nb((n) => n.statut !== "Envoyée"), C.teal], ["Réponses", reponses, C.ambre], ["Taux de réponse", pct(reponses / notifs.length), C.vert]].map(([l, v, c]) => (
              <Carte key={l} className="p-4"><div className="text-[11px] font-medium" style={{ color: C.muted }}>{l}</div><div className="mt-1 font-serif text-2xl font-semibold tabular-nums" style={{ color: c }}>{v}</div></Carte>))}</div>
            <Carte><div className="divide-y" style={{ borderColor: C.hairline }}>{notifs.map((n) => <LigneSuivi key={n.id} n={n} ouvert={ouvert === n.id} onBasculer={() => setOuvert(ouvert === n.id ? null : n.id)} onCloturer={onCloturer} onOpen={onOpen} />)}</div></Carte>
          </>
        )}
    </div>
  );
}
function LigneSuivi({ n, ouvert, onBasculer, onCloturer, onOpen }) {
  const { aujourdhui } = useAujourdhui();
  const reverif = ajouterJours(n.envoyeLe, DELAI_REVERIF), avantReverif = ecartJours(reverif, aujourdhui);
  const clos = n.statut === "Résolue" || n.statut === "À escalader";
  return (
    <div style={{ borderColor: C.hairline }}>
      <button onClick={onBasculer} aria-expanded={ouvert} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-left text-sm hover:bg-[#FAFBFA]">
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-medium">{n.empNom}</span><NiveauChip niveau={n.niveau} /></div><div className="truncate text-[11px]" style={{ color: C.muted }}>{n.titre}</div></div>
        <span className="text-[11px]" style={{ color: C.muted }}>{dateHeure(n.envoyeLe)}</span><EtatChip etat={n.statut} /><ChevronDown size={15} className={"transition-transform " + (ouvert ? "rotate-180" : "")} style={{ color: C.muted }} />
      </button>
      {ouvert && (
        <div className="grid gap-5 px-5 pb-5 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-3">
            <p className="whitespace-pre-line rounded-lg p-3 text-[13px] leading-relaxed" style={{ background: C.canvas }}>{n.message}</p>
            {n.actions.length > 0 && <ul className="space-y-1 text-xs">{n.actions.map((a, i) => <li key={i} className="flex items-center gap-1.5" style={{ color: a.fait ? C.vert : C.muted }}>{a.fait ? <CheckCircle2 size={13} /> : <span className="mx-[2px] h-2.5 w-2.5 rounded-full border" style={{ borderColor: C.muted }} />} {a.texte}{a.fait && " — fait par la PME"}</li>)}</ul>}
          </div>
          <div className="space-y-3 text-xs">
            {n.reponse ? (
              <div className="rounded-lg p-3" style={{ background: "#FFFBEB", border: "1px solid #FDE68A" }}><div className="font-semibold" style={{ color: C.ambre }}>Réponse de la PME · {libelleReponse(n.reponse.type)}</div>{n.reponse.texte && <p className="mt-1 whitespace-pre-line text-[13px]" style={{ color: C.ink }}>{n.reponse.texte}</p>}</div>
            ) : <div className="rounded-lg p-3" style={{ background: C.canvas, color: C.muted }}>{n.simule ? "Démo : cet emprunteur n'a pas d'espace PME simulé, aucune réponse n'arrivera." : "En attente de la réponse de la PME."}</div>}
            <div><div className="mb-1 font-semibold" style={{ color: C.muted }}>Historique</div>
              <ol className="space-y-1">{n.historique.map((h, i) => <li key={i} className="flex flex-wrap gap-x-2"><span className="font-semibold" style={{ color: ETATS_NOTIF[h.statut].c }}>{h.statut}</span><span style={{ color: C.muted }}>{dateHeure(h.le)} · {h.par}</span></li>)}</ol></div>
            <div className="flex items-center gap-1.5" style={{ color: C.muted }}><CalendarClock size={13} /> Revérification des signaux prévue le {dateLongue(reverif)} · <span className="font-semibold" style={{ color: avantReverif <= 0 ? C.ambre : C.muted }}>{avantReverif < 0 ? `à faire, en retard (${relatif(avantReverif)})` : avantReverif === 0 ? "à faire aujourd'hui" : relatif(avantReverif)}</span></div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button onClick={() => onOpen(n.empId)} className="rounded-lg border px-3 py-1.5 font-semibold" style={{ borderColor: C.hairline }}>Ouvrir la fiche</button>
              {!clos && <>
                <button onClick={() => onCloturer(n.id, "Résolue")} className="rounded-lg px-3 py-1.5 font-semibold text-white" style={{ background: C.vert }}>Marquer résolue</button>
                <button onClick={() => onCloturer(n.id, "À escalader")} className="rounded-lg border px-3 py-1.5 font-semibold" style={{ borderColor: "#FECACA", color: C.rouge }}>À escalader</button>
              </>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
function Modeles({ instNom, modeles, modelesPerso, setModele, resetModele }) {
  const variable = (v) => <code className="rounded bg-white px-1 text-[12px]" style={{ color: C.ink }}>{`{${v}}`}</code>;
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed" style={{ color: C.muted }}>Un modèle par point de vigilance : il pré-remplit les recommandations de {instNom}, et le conseiller peut encore tout ajuster avant l'envoi. Variables : {variable("pme")} {variable("valeur")} {variable("institution")}. Les modifications s'appliquent aux prochains messages.</p>
      <div className="grid gap-4 lg:grid-cols-2">{Object.keys(MODELES_DEFAUT).map((cle) => { const m = modeles[cle]; const perso = !!modelesPerso[cle]; return (
        <Carte key={cle} className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">{cle}{perso && <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: C.canvas, color: C.teal }}>modifié</span>}</div>
            {perso && <button onClick={() => resetModele(cle)} className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: C.muted }}><RotateCcw size={11} /> Réinitialiser</button>}
          </div>
          <div><Etiquette>Titre</Etiquette><input aria-label={`Titre — ${cle}`} value={m.titre} onChange={(ev) => setModele(cle, { ...m, titre: ev.target.value })} className={CHAMP} style={{ borderColor: C.hairline }} /></div>
          <div><Etiquette>Texte</Etiquette><textarea aria-label={`Texte — ${cle}`} rows={2} value={m.texte} onChange={(ev) => setModele(cle, { ...m, texte: ev.target.value })} className={CHAMP} style={{ borderColor: C.hairline }} /></div>
          <div><Etiquette>Actions proposées (une par ligne)</Etiquette><textarea aria-label={`Actions — ${cle}`} rows={3} value={m.actions.join("\n")} onChange={(ev) => setModele(cle, { ...m, actions: ev.target.value.split("\n") })} className={CHAMP} style={{ borderColor: C.hairline }} /></div>
        </Carte>); })}</div>
    </div>
  );
}

/* ============================================================ RÉGLAGES (identité + saisons) ============================================================ */
function Reglages({ espace, branding, setBranding, instActive, instNomBase, saisons, setSaisons, onClose }) {
  const estPME = espace === "pme";
  const org = estPME ? (branding.pme || { nom: "", logo: "" }) : (branding.inst[instActive] || { nom: "", logo: "" });
  const [erreurLogo, setErreurLogo] = useState("");
  const majOrg = (champ, val) => {
    if (estPME) setBranding({ ...branding, pme: { ...branding.pme, [champ]: val } });
    else setBranding({ ...branding, inst: { ...branding.inst, [instActive]: { ...(branding.inst[instActive] || {}), [champ]: val } } });
  };
  const choisirLogo = async (file) => { setErreurLogo(""); if (!file) return; try { majOrg("logo", await redimensionnerImage(file)); } catch (e) { setErreurLogo(e.message || "Image invalide."); } };
  const titre = estPME ? "PME / entreprise" : `Institution — ${instNomBase}`;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-lg font-semibold">Réglages</h2><p className="mt-1 text-sm" style={{ color: C.muted }}>Personnalisez l'identité affichée{estPME ? " et déclarez vos saisons de baisse d'activité" : ""}. Enregistré sur cet appareil.</p></div>
        <button onClick={onClose} className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-sm font-medium" style={{ borderColor: C.hairline }}><X size={15} /> Fermer</button>
      </div>
      <Carte className="p-5">
        <div className="mb-4 flex items-center gap-2 text-sm font-semibold"><Settings size={16} style={{ color: C.teal }} /> Identité · {titre}</div>
        <div className="grid gap-5 sm:grid-cols-[auto_1fr]">
          <div className="flex flex-col items-center gap-2">
            <div className="grid h-24 w-24 place-items-center overflow-hidden rounded-xl border" style={{ borderColor: C.hairline, background: org.logo ? "#fff" : C.canvas }}>
              {org.logo ? <img src={org.logo} alt="Logo" className="h-full w-full object-contain" /> : <ImageIcon size={28} style={{ color: C.muted }} />}
            </div>
            <div className="flex gap-1.5">
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold" style={{ borderColor: C.hairline }}><UploadCloud size={13} /> Logo<input type="file" accept="image/*" className="hidden" onChange={(e) => { choisirLogo(e.target.files[0]); e.target.value = ""; }} /></label>
              {org.logo && <button onClick={() => majOrg("logo", "")} className="grid h-8 w-8 place-items-center rounded-lg border" style={{ borderColor: C.hairline, color: C.muted }} title="Retirer le logo"><Trash2 size={14} /></button>}
            </div>
          </div>
          <div className="space-y-3">
            <label className="block text-xs font-semibold" style={{ color: C.muted }}>{estPME ? "Nom de l'entreprise / PME" : "Nom de l'institution"}
              <input value={org.nom || ""} onChange={(e) => majOrg("nom", e.target.value)} placeholder={estPME ? "Ex. NPM Multiservices" : instNomBase} className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm font-normal outline-none focus:border-[#0F766E]" style={{ borderColor: C.hairline, color: C.ink }} /></label>
            {erreurLogo && <div className="text-xs" style={{ color: C.rouge }}>{erreurLogo}</div>}
            <div className="text-[11px] leading-relaxed" style={{ color: C.muted }}>Le nom et le logo apparaissent dans l'en-tête{estPME ? " et sur vos exports" : " et sur le portefeuille"}. Image PNG, JPG… redimensionnée automatiquement.</div>
          </div>
        </div>
      </Carte>
      {estPME ? <ReglagesSaisons saisons={saisons} setSaisons={setSaisons} /> : <div className="text-[11px]" style={{ color: C.muted }}>Astuce : changez d'institution dans l'en-tête pour configurer chacune séparément.</div>}
    </div>
  );
}
function ReglagesSaisons({ saisons, setSaisons }) {
  const maj = (id, champ, val) => setSaisons(saisons.map((s) => (s.id === id ? { ...s, [champ]: val } : s)));
  const retirer = (id) => setSaisons(saisons.filter((s) => s.id !== id));
  const ajouter = (preset) => setSaisons([...saisons, { ...saisonVide(), ...(preset || {}) }]);
  const presetsRestants = SAISONS_PRESETS.filter((p) => !saisons.some((s) => s.nom === p.nom));
  return (
    <Carte className="p-5">
      <div className="mb-1 flex items-center gap-2 text-sm font-semibold"><Snowflake size={16} style={{ color: "#1D4ED8" }} /> Saisons de baisse d'activité</div>
      <p className="mb-4 text-sm leading-relaxed" style={{ color: C.muted }}>Déclarez les périodes où votre chiffre d'affaires baisse normalement (hivernage, fêtes de fin d'année, Tabaski…). VIGIE en tient compte dans la prévision de trésorerie et ne confond pas ces baisses attendues avec une dégradation.</p>
      {saisons.length === 0 ? <div className="rounded-lg p-3 text-sm" style={{ background: C.canvas, color: C.muted }}>Aucune saison déclarée pour l'instant.</div> : (
        <div className="space-y-3">{saisons.map((s) => (
          <div key={s.id} className="grid grid-cols-1 gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_auto_auto_auto_auto]" style={{ borderColor: C.hairline }}>
            <input value={s.nom} onChange={(e) => maj(s.id, "nom", e.target.value)} placeholder="Nom de la saison (ex. Fêtes de fin d'année)" className="rounded-lg border bg-white px-2.5 py-1.5 text-sm outline-none focus:border-[#0F766E]" style={{ borderColor: C.hairline }} />
            <label className="flex items-center gap-1 text-xs" style={{ color: C.muted }}>de <select aria-label="Mois de début" value={s.moisDebut} onChange={(e) => maj(s.id, "moisDebut", Number(e.target.value))} className="rounded-lg border bg-white px-2 py-1.5 text-sm outline-none" style={{ borderColor: C.hairline }}>{MOIS_NOMS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}</select></label>
            <label className="flex items-center gap-1 text-xs" style={{ color: C.muted }}>à <select aria-label="Mois de fin" value={s.moisFin} onChange={(e) => maj(s.id, "moisFin", Number(e.target.value))} className="rounded-lg border bg-white px-2 py-1.5 text-sm outline-none" style={{ borderColor: C.hairline }}>{MOIS_NOMS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}</select></label>
            <label className="flex items-center gap-1 text-xs" style={{ color: C.muted }}>baisse <select aria-label="Ampleur de la baisse" value={Math.round(s.baisse * 100)} onChange={(e) => maj(s.id, "baisse", Number(e.target.value) / 100)} className="rounded-lg border bg-white px-2 py-1.5 text-sm outline-none" style={{ borderColor: C.hairline }}>{[10, 15, 20, 25, 30, 40, 50].map((p) => <option key={p} value={p}>−{p} %</option>)}</select></label>
            <button onClick={() => retirer(s.id)} className="grid h-9 w-9 place-items-center justify-self-end rounded-lg border" style={{ borderColor: C.hairline, color: C.muted }} title="Supprimer cette saison"><Trash2 size={14} /></button>
          </div>))}</div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button onClick={() => ajouter()} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold text-white" style={{ background: C.ink }}><Plus size={14} /> Ajouter une saison</button>
        {presetsRestants.length > 0 && <span className="text-xs" style={{ color: C.muted }}>ou un modèle :</span>}
        {presetsRestants.map((p) => <button key={p.nom} onClick={() => ajouter(p)} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium" style={{ borderColor: C.hairline, color: C.ink }}><Plus size={11} /> {p.nom}</button>)}
      </div>
    </Carte>
  );
}
