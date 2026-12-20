/* ============================================================
   VIGIE — lecture des fichiers et analyse mois par mois
   Fonctions pures (sans React), testables hors navigateur.
   • Lecture : Excel (.xlsx, .xlsm, .xls) et texte (.csv, .txt) —
     séparateur et encodage détectés, dates au format français d'abord.
   • Structures reconnues : feuille(s) ventes + feuille(s) dépenses,
     journal(s) de caisse (colonnes entrée/sortie, colonne de type ou
     montant signé), y compris une feuille par mois.
   • Analyse : profil de chaque mois, six signaux, score, tendance,
     dégradation et alerte précoce.
   ============================================================ */

export const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const clamp = (x) => Math.max(0, Math.min(100, Math.round(x)));

/* ---------- valeurs : dates, montants, canaux, statuts, sens ---------- */
const MOIS_TEXTE = { janv: 1, janvier: 1, fevr: 2, fevrier: 2, mars: 3, avr: 4, avril: 4, mai: 5, juin: 6, juil: 7, juillet: 7, aout: 8, sept: 9, septembre: 9, oct: 10, octobre: 10, nov: 11, novembre: 11, dec: 12, decembre: 12 };
function iso(y, m, d) {
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (y < 1990 || y > 2100 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
// ordre "jm" (15/06/2026, par défaut) ou "mj" (06/15/2026), déduit de toute la colonne
export function ordreDates(valeurs) {
  let jm = false, mj = false;
  for (const v of valeurs) {
    const m = typeof v === "string" && v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/);
    if (!m) continue;
    if (+m[1] > 12) jm = true;
    if (+m[2] > 12) mj = true;
  }
  return mj && !jm ? "mj" : "jm";
}
export function parseDate(v, ordre = "jm") {
  if (v == null || v === "") return null;
  if (v instanceof Date) return isNaN(v) ? null : iso(v.getFullYear(), v.getMonth() + 1, v.getDate());
  if (typeof v === "number") { // numéro de série Excel (jours depuis le 30/12/1899)
    if (v < 20000 || v > 80000) return null;
    const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86400) * 1000);
    return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  const s = norm(v);
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) return ordre === "mj" ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
  if ((m = s.match(/^(\d{1,2})(?:er)?[\s-]+([a-z]+)\.?[\s-]+(\d{2,4})/))) { const mo = MOIS_TEXTE[m[2]]; return mo ? iso(+m[3], mo, +m[1]) : null; }
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDate(Number(s));
  return null;
}
// « 1 250 000 FCFA », « 1.250.000 », « 1 250 000,50 », « (50 000) », « -50000 F »…
export function parseMontant(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  let s = String(v).trim(), neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/[\s  ']/g, "").replace(/(fcfa|cfa|xof|frs?|f|€|eur|\$|usd)\.?$/i, "").replace(/^(fcfa|xof|€|\$)/i, "");
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); } else if (s.endsWith("-")) { neg = !neg; s = s.slice(0, -1); } else if (s.startsWith("+")) s = s.slice(1);
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const p = s.lastIndexOf("."), c = s.lastIndexOf(",");
  if (p >= 0 && c >= 0) { const dec = p > c ? "." : ","; s = s.split(dec === "." ? "," : ".").join("").replace(",", "."); }
  else if (p >= 0 || c >= 0) { const parts = s.split(p >= 0 ? "." : ","); s = parts.length > 2 || parts[parts.length - 1].length === 3 ? parts.join("") : parts.join("."); }
  const n = Number(s);
  return isFinite(n) ? (neg ? -n : n) : null;
}
export const normCanal = (v) => { const s = norm(v); if (s.includes("virement") || s.includes("banque") || s.includes("cheque")) return "Virement"; if (s.includes("espece") || s.includes("cash") || s.includes("caisse")) return "Espèces"; if (s.includes("orange")) return "Orange Money"; if (s.includes("wave")) return "Wave"; if (s.includes("prelev")) return "Prélèvement"; return "Autre"; };
// sans colonne de statut, ou statut non reconnu : l'opération est considérée comme payée
export const normStatut = (v) => (/(impay|non[ -]?(paye|regle|solde)|attente|a payer|a recevoir|a encaisser|partiel|^du$)/.test(norm(v)) ? "Impayé" : "Payé");
export function classerSens(v) {
  const s = norm(v);
  if (!s) return null;
  if (/(vente|entree|recette|encaiss|credit|apport|recu|versement client|reglement client|paiement client|depot)/.test(s)) return "ENTREE";
  if (/(depense|sortie|achat|charge|decaiss|debit|paiement|frais|salaire|loyer|retrait|approvision|fournisseur)/.test(s)) return "SORTIE";
  return null;
}

/* ---------- lecture du fichier ---------- */
const SYN = {
  date: ["date", "jour", "date operation", "date de l'operation", "date facture", "date valeur", "date de paiement"],
  entree: ["entree", "entrees", "encaissement", "encaissements", "recette", "recettes", "credit", "credits", "montant entree"],
  sortie: ["sortie", "sorties", "decaissement", "decaissements", "depense", "depenses", "debit", "debits", "montant sortie"],
  montant: ["montant", "montant ttc", "ttc", "montant total", "total", "somme", "valeur", "prix total", "debit", "credit", "montant debite", "montant credite", "montant ht"],
  sens: ["type", "sens", "nature", "categorie", "type d'operation", "mouvement"],
  canal: ["mode", "mode de paiement", "moyen", "moyen de paiement", "canal", "paiement", "reglement", "mode de reglement"],
  statut: ["statut", "etat", "situation", "statut paiement"],
  tiers: ["client", "fournisseur", "tiers", "beneficiaire", "contrepartie", "nom du client"],
  libelle: ["libelle", "produit", "designation", "description", "article", "objet", "motif", "libelle de l'operation"],
  ref: ["cle", "reference", "ref", "piece", "n° piece", "numero", "n°", "no"],
  // Feuilles facture/règlement : distinguer l'argent réellement mouvementé de la facturation.
  montantRegle: ["montant regle", "montant paye", "montant encaisse", "montant du reglement", "montant reglement", "encaisse reel", "net regle", "encaisse", "verse", "montant verse", "montant encaissee", "encaissee"],
  dateReglement: ["date dernier reglement", "date du dernier reglement", "date de reglement", "date reglement", "date du reglement", "date de paiement", "date paiement", "date d'encaissement", "date encaissement"],
  soldeRestant: ["solde restant", "reste a payer", "reste du", "restant du", "reliquat", "solde du"],
  echeance: ["date echeance", "echeance", "date d'echeance", "date limite de paiement"],
};
const estEnteteDate = (c) => typeof c === "string" && (SYN.date.includes(norm(c)) || norm(c).startsWith("date"));
function construireFeuille(nom, rows) {
  let h = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const r = rows[i] || [];
    if (r.some(estEnteteDate) && r.filter((c) => c != null && c !== "").length >= 2) { h = i; break; }
  }
  if (h < 0) return null;
  const vus = {};
  const colonnes = rows[h].map((c, j) => { let n = c == null || String(c).trim() === "" ? `Colonne ${j + 1}` : String(c).trim(); if (vus[n]) n = `${n} (${++vus[n]})`; else vus[n] = 1; return n; });
  const lignes = [];
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    if (r.every((c) => c == null || c === "")) continue;
    const o = { __ligne: i + 1 };
    colonnes.forEach((c, j) => (o[c] = r[j] ?? null));
    lignes.push(o);
  }
  return { nom, colonnes, lignes };
}
function decoderTexte(buffer) {
  const octets = new Uint8Array(buffer);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(octets).replace(/^﻿/, ""); }
  catch { return new TextDecoder("windows-1252").decode(octets); } // exports Excel « CSV (séparateur : point-virgule) »
}
function lireCSV(texte) {
  const premieres = texte.split(/\r?\n/).filter((l) => l.trim()).slice(0, 15);
  const compter = (l, s) => { let n = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (!q && ch === s) n++; } return n; };
  const sep = [";", ",", "\t", "|"].map((s) => [s, premieres.reduce((a, l) => a + compter(l, s), 0)]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < texte.length; i++) {
    const ch = texte[i];
    if (q) { if (ch === '"') { if (texte[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && texte[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => (c.trim() === "" ? null : c.trim())));
}
// renvoie les feuilles exploitables (celles qui ont une colonne de date) et le nom de toutes les feuilles
export async function lireClasseur(buffer, nomFichier = "") {
  if (/\.(csv|txt|tsv)$/i.test(nomFichier)) {
    const f = construireFeuille(nomFichier.replace(/\.[^.]+$/, ""), lireCSV(decoderTexte(buffer)));
    return { feuilles: f ? [f] : [], nomsFeuilles: [nomFichier] };
  }
  // xlsx (volumineux) n'est chargé qu'ici, pour les fichiers Excel : hors du bundle
  // initial de l'app (ouverture) et du bundle serverless (finance.js n'utilise que le scoring).
  const XLSX = await import("xlsx");
  const wb = XLSX.read(buffer, { type: "array", cellDates: false });
  const feuilles = wb.SheetNames.map((nom) => construireFeuille(nom, XLSX.utils.sheet_to_json(wb.Sheets[nom], { header: 1, raw: true, defval: null, blankrows: false }))).filter(Boolean);
  return { feuilles, nomsFeuilles: wb.SheetNames };
}
export const nomDepuisFichier = (n) => { const s = String(n).replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim(); return s.charAt(0).toUpperCase() + s.slice(1); };

/* ---------- détection automatique de la devise du fichier ----------
   Cherche un code/symbole de devise dans les en-têtes (fort indice, ex.
   « Montant (GNF) ») et dans les premières cellules. Retourne le code le
   plus fréquent (parmi les devises connues de l'app), ou null si rien de
   fiable — dans ce cas l'app demande à l'utilisateur de choisir. */
const DEVISES_CONNUES = { xof: "XOF", fcfa: "XOF", cfa: "XOF", gnf: "GNF", eur: "EUR", euro: "EUR", "€": "EUR", usd: "USD", "us$": "USD", "$us": "USD", gbp: "GBP", "£": "GBP", chf: "CHF", cad: "CAD", cny: "CNY", "¥": "CNY", gmd: "GMD", mru: "MRU", cve: "CVE", ngn: "NGN", "₦": "NGN", ghs: "GHS", ghc: "GHS", mad: "MAD", dh: "MAD", zar: "ZAR", kes: "KES" };
const MOTS_DEVISE = Object.keys(DEVISES_CONNUES).sort((a, b) => b.length - a.length);
const echappe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function detecterDevise(feuilles = []) {
  const compte = {};
  const scan = (txt, poids) => {
    const s = norm(txt);
    if (!s) return;
    for (const mot of MOTS_DEVISE) {
      const b = /[a-z0-9]/.test(mot[0]) ? `(^|[^a-z0-9])${echappe(mot)}($|[^a-z0-9])` : echappe(mot);
      if (new RegExp(b).test(s)) { const code = DEVISES_CONNUES[mot]; compte[code] = (compte[code] || 0) + poids; break; } // 1 code par cellule (le plus spécifique)
    }
  };
  for (const f of feuilles) {
    (f.colonnes || []).forEach((c) => scan(c, 4));                 // en-têtes : indice fort (ex. « (GNF) »)
    (f.lignes || []).slice(0, 50).forEach((l) => Object.values(l).forEach((v) => { if (typeof v === "string") scan(v, 1); }));
  }
  const tri = Object.entries(compte).sort((a, b) => b[1] - a[1]);
  return tri.length ? tri[0][0] : null;
}

/* ---------- rôle des feuilles et correspondance des colonnes ---------- */
// ventes (entrées), dépenses (sorties), journal (entrées et sorties) ou ignorer
export function rolesAuto(feuilles) {
  const r = {};
  feuilles.forEach((f) => { const n = norm(f.nom); r[f.nom] = /(rappro|releve|lettr|synthese|resume|bilan|mode.?emploi|parametre|notice|instruction|lisez|read.?me|accueil|sommaire|dashboard|tableau.?de.?bord|config|glossaire|legende|a propos|about|page.?de.?garde|couverture|menu)/.test(n) ? "ignorer" : /(vente|encaiss|recette|chiffre)/.test(n) ? "ventes" : /(depense|achat|charge|decaiss|fournisseur)/.test(n) ? "depenses" : null; });
  const nommees = Object.values(r).some((x) => x === "ventes" || x === "depenses");
  feuilles.forEach((f) => { if (r[f.nom] == null) r[f.nom] = nommees ? "ignorer" : "journal"; }); // ex. une feuille par mois
  return r;
}
export const CHAMPS_ROLE = (role) => role === "journal"
  ? ["date", "dateReglement", "echeance", "entree", "sortie", "montantRegle", "montant", "soldeRestant", "sens", "canal", "statut", "tiers", "libelle", "ref"]
  : ["date", "dateReglement", "echeance", "montantRegle", "montant", "soldeRestant", "canal", "statut", "tiers", "libelle", "ref"];
export function autoMap(colonnes, role) {
  const champs = CHAMPS_ROLE(role), m = {}, pris = new Set();
  const cols = colonnes.map((c) => [c, norm(c)]);
  for (const passe of ["exact", "debut", "contient"]) {
    for (const champ of champs) {
      if (m[champ] || (passe === "contient" && (champ === "sens" || champ === "ref"))) continue;
      const syn = SYN[champ];
      const t = cols.find(([c, n]) => !pris.has(c) && syn.some((s) => (passe === "exact" ? n === s : passe === "debut" ? n.startsWith(s + " ") || n.startsWith(s + "(") : n.includes(s))));
      if (t) { m[champ] = t[0]; pris.add(t[0]); }
    }
  }
  champs.forEach((c) => { if (!m[c]) m[c] = ""; });
  return m;
}
// ce qui manque pour lire une feuille (vide si tout va bien)
export function manquants(role, map) {
  const r = [];
  if (!map.date) r.push("la date");
  const aMontant = map.montant || map.montantRegle || map.soldeRestant || (role === "journal" && (map.entree || map.sortie));
  if (!aMontant) r.push(role === "journal" ? "un montant (ou des colonnes entrée / sortie)" : "le montant");
  return r;
}

/* ---------- extraction des opérations ---------- */
const LIGNE_TOTAL = /^(total|sous[- ]total|report|a nouveau|solde)/;
const OUVERTURE = /^(solde (initial|d'ouverture|de depart|au)|report( a nouveau)?\b|a nouveau)/;
// renvoie les opérations valides, les lignes rejetées (avec la raison) et le solde d'ouverture s'il figure en tête
export function extraireFeuille(f, role, map) {
  const valides = [], rejets = [];
  const ordre = ordreDates(f.lignes.map((l) => l[map.date]));
  const ordreReg = map.dateReglement ? ordreDates(f.lignes.map((l) => l[map.dateReglement])) : ordre;
  // Feuille facture/règlement : montant réglé (encaissé/décaissé) + reste dû (créance/dette) distincts.
  const aReglement = !!(map.montantRegle || map.soldeRestant);
  let soldeOuverture = null;
  const rejeter = (l, raison) => rejets.push({ feuille: f.nom, ligne: l.__ligne, raison });
  // une colonne « référence » qui se répète souvent n'est pas un identifiant : on ne s'en sert pas pour les doublons
  const refs = map.ref ? f.lignes.map((l) => l[map.ref]).filter((x) => x != null && x !== "").map(String) : [];
  const refUnique = refs.length > 0 && new Set(refs).size >= refs.length * 0.7;
  const vus = new Set();
  for (const l of f.lignes) {
    const brut = l[map.date];
    const texte = norm([brut, l[map.libelle], l[map.sens], l[map.tiers]].filter((x) => typeof x === "string").join(" | "));
    if (!valides.length && soldeOuverture == null && OUVERTURE.test(texte.replace(/^[\d/.-]+ \| /, ""))) { // « Report à nouveau », « Solde initial »…
      const v = [l[map.entree], l[map.montant]].map(parseMontant).find((x) => x != null) ?? (parseMontant(l[map.sortie]) != null ? -parseMontant(l[map.sortie]) : null);
      if (v != null) { soldeOuverture = v; continue; }
    }
    if (brut == null || brut === "") continue; // ligne sans date : séparateur, note…
    if (typeof brut === "string" && LIGNE_TOTAL.test(norm(brut))) { rejeter(l, "ligne de total ou de report"); continue; }
    const date = parseDate(brut, ordre);
    if (!date) { rejeter(l, "date illisible"); continue; }

    // référence (dédoublonnage de saisie) : une seule fois par ligne source
    const ref = refUnique && l[map.ref] != null && l[map.ref] !== "" ? String(l[map.ref]) : null;
    if (ref && vus.has(ref)) { rejeter(l, "doublon"); continue; }
    if (ref) vus.add(ref);
    const tiers = l[map.tiers] != null && l[map.tiers] !== "" ? String(l[map.tiers]) : "—";
    const libelle = l[map.libelle] != null ? String(l[map.libelle]) : "";
    const canal = normCanal(l[map.canal]);
    const ajouter = (sens, montant, statut, d) => valides.push({ sens, date: d || date, montant: Math.round(montant), ref, canal, statut, tiers, libelle });

    // ---- Mode FACTURE / RÈGLEMENT ----
    // On sépare l'argent réellement mouvementé (montant réglé, à SA date de règlement)
    // du reste dû (créance si vente, dette si dépense ; à l'échéance). La trésorerie
    // et les anomalies s'appuient ainsi sur des encaissements/décaissements réels,
    // jamais sur la date ou le montant de la facture.
    if (aReglement) {
      const sens = role === "ventes" ? "ENTREE" : role === "depenses" ? "SORTIE" : (map.sens ? classerSens(l[map.sens]) : null);
      if (!sens) { rejeter(l, "type d'opération non reconnu"); continue; }
      const piece = parseMontant(l[map.montant]);
      const regle = map.montantRegle ? parseMontant(l[map.montantRegle]) : null;
      let solde = map.soldeRestant ? parseMontant(l[map.soldeRestant]) : null;
      if (solde == null && piece != null) solde = piece - (regle || 0);
      const dReg = map.dateReglement ? parseDate(l[map.dateReglement], ordreReg) : null;
      let pousse = false;
      if (regle != null && regle > 0) { ajouter(sens, regle, "Payé", dReg || date); pousse = true; }       // encaissé / décaissé réel, à sa date de règlement
      if (solde != null && solde > 0.5) { ajouter(sens, solde, "Impayé", date); pousse = true; }           // reste dû (créance / dette), rattaché au mois de la pièce
      if (!pousse) {
        if (piece != null && piece > 0) ajouter(sens, piece, map.statut ? normStatut(l[map.statut]) : "Payé", date);
        else rejeter(l, "montant illisible");
      }
      continue;
    }

    // ---- Mode simple (comportement historique) : un montant par ligne ----
    const mvts = [];
    if (role !== "journal") {
      const m = parseMontant(l[map.montant]);
      if (m == null) { rejeter(l, "montant illisible"); continue; }
      if (m <= 0) { rejeter(l, "montant nul ou négatif"); continue; }
      mvts.push([role === "ventes" ? "ENTREE" : "SORTIE", m]);
    } else if (map.entree || map.sortie) {
      const e = parseMontant(l[map.entree]), s = parseMontant(l[map.sortie]);
      if (e) mvts.push([e > 0 ? "ENTREE" : "SORTIE", Math.abs(e)]);
      if (s) mvts.push(["SORTIE", Math.abs(s)]);
      if (!mvts.length) { rejeter(l, "aucun montant"); continue; }
    } else {
      const m = parseMontant(l[map.montant]);
      if (m == null) { rejeter(l, "montant illisible"); continue; }
      if (m === 0) { rejeter(l, "montant nul"); continue; }
      const sens = map.sens ? classerSens(l[map.sens]) || (m < 0 ? "SORTIE" : null) : m < 0 ? "SORTIE" : "ENTREE";
      if (!sens) { rejeter(l, "type d'opération non reconnu"); continue; }
      mvts.push([sens, Math.abs(m)]);
    }
    for (const [sens, montant] of mvts) ajouter(sens, montant, map.statut ? normStatut(l[map.statut]) : "Payé");
  }
  return { valides, rejets, soldeOuverture };
}

/* ---------- profil d'une période ---------- */
const CHARGE_FIXE = /loyer|bail|salaire|personnel|paie\b/i;
export function calculerProfil(E, S) {
  const s = (a, f) => a.filter(f).reduce((x, y) => x + y.montant, 0);
  const encaisse = s(E, (e) => e.statut === "Payé"), creances = s(E, (e) => e.statut === "Impayé");
  const decaisse = s(S, (e) => e.statut === "Payé"), dettes = s(S, (e) => e.statut === "Impayé");
  const ventesTotal = encaisse + creances;
  const parCanal = {}; E.filter((e) => e.statut === "Payé").forEach((e) => (parCanal[e.canal] = (parCanal[e.canal] || 0) + e.montant));
  const canaux = Object.entries(parCanal).map(([canal, montant]) => ({ canal, montant, part: montant / (encaisse || 1) })).sort((a, b) => b.montant - a.montant);
  const chargesFixes = s(S, (e) => CHARGE_FIXE.test(`${e.libelle} ${e.tiers}`));
  const taux = ventesTotal ? encaisse / ventesTotal : 0;
  const marge = ventesTotal ? (ventesTotal - (decaisse + dettes)) / ventesTotal : 0;
  const poidsFixe = ventesTotal ? chargesFixes / ventesTotal : chargesFixes > 0 ? 1 : 0;
  return { encaisse, creances, decaisse, dettes, ventesTotal, realise: encaisse - decaisse, projete: encaisse - decaisse + creances - dettes, canaux, taux, marge, poidsFixe, chargesFixes, nbCreances: E.filter((e) => e.statut === "Impayé").length };
}

/* ---------- analyse mois par mois ---------- */
export const SIGNAUX = [["Jours de trésorerie", 0.22], ["Régularité des encaissements", 0.20], ["Tendance du CA", 0.15], ["Poids des charges fixes", 0.15], ["Stabilité du solde", 0.14], ["Discipline de trésorerie", 0.14]];
export const SEUIL_ALERTE = 66; // score sous lequel une baisse déclenche l'alerte précoce (même règle que le portefeuille)
export const CHUTE_ALERTE = 11; // baisse sur un mois
export const CHUTE_PIC = 15; // ou baisse depuis le meilleur des trois mois précédents
const MOIS_LONGS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MOIS_COURTS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
export const libelleMois = (cle, long = false) => { const [y, m] = cle.split("-").map(Number); return `${(long ? MOIS_LONGS : MOIS_COURTS)[m - 1]} ${y}`; };
export const finDuMois = (cle) => { const [y, m] = cle.split("-").map(Number); return new Date(y, m, 0); };
const moyenne = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const ecartType = (a) => { const m = moyenne(a); return Math.sqrt(moyenne(a.map((x) => (x - m) ** 2))); };

export function analyserMois(E, S, soldeInitial = 0) {
  const presents = [...new Set([...E, ...S].map((x) => x.date.slice(0, 7)))].sort();
  if (!presents.length) return [];
  const cles = []; // tous les mois entre le premier et le dernier, y compris ceux sans aucune opération
  for (let [y, m] = presents[0].split("-").map(Number); ; ) { const k = `${y}-${String(m).padStart(2, "0")}`; cles.push(k); if (k === presents[presents.length - 1]) break; if (++m > 12) { m = 1; y++; } }
  const res = [];
  let cumul = soldeInitial, dettesCumul = 0, dispoPrec = soldeInitial;
  for (const cle of cles) {
    const e = E.filter((x) => x.date.startsWith(cle)), s = S.filter((x) => x.date.startsWith(cle));
    const p = calculerProfil(e, s);
    // une facture fournisseur encore impayée à la date du fichier l'était aussi à la fin du mois :
    // la trésorerie disponible déduit donc les dettes accumulées
    cumul += p.realise; dettesCumul += p.dettes;
    const disponible = cumul - dettesCumul, variation = disponible - dispoPrec; dispoPrec = disponible;
    const jours = finDuMois(cle).getDate();
    const engageJour = (p.decaisse + p.dettes) / jours;
    const joursTreso = engageJour > 0 ? Math.max(0, disponible) / engageJour : disponible > 0 ? 90 : 0;
    const semaines = [0, 0, 0, 0];
    e.filter((x) => x.statut === "Payé").forEach((x) => (semaines[Math.min(3, Math.floor((+x.date.slice(8, 10) - 1) / 7))] += x.montant));
    const cv = moyenne(semaines) > 0 ? ecartType(semaines) / moyenne(semaines) : 1;
    const prec = res.slice(-3);
    const refVentes = prec.length ? moyenne(prec.map((x) => x.ventes)) : 0;
    const varCA = refVentes > 0 ? p.ventesTotal / refVentes - 1 : null;
    const fenetre = [...prec.slice(-2).map((x) => x.net), p.realise];
    const baseVentes = moyenne([...prec.slice(-2).map((x) => x.ventes), p.ventesTotal]) || 1;
    const ratioDettes = p.decaisse + p.dettes > 0 ? p.dettes / (p.decaisse + p.dettes) : 0;
    const valeurs = [
      [clamp(100 * (1 - Math.exp(-joursTreso / 20)))],
      [clamp(0.5 * (100 - cv * 80) + 0.5 * p.taux * 100)],
      varCA == null ? [70, true] : [clamp(70 + varCA * 150)], // neutre sans historique
      [clamp(100 - p.poidsFixe * 250)],
      fenetre.length < 2 ? [75, true] : [clamp(100 - (ecartType(fenetre) / baseVentes) * 200)],
      [clamp(100 - ratioDettes * 200)],
    ];
    const signaux = SIGNAUX.map(([nom, poids], j) => ({ nom, poids, score: valeurs[j][0], neutre: !!valeurs[j][1] }));
    const dates = [...e, ...s].map((x) => x.date).sort();
    res.push({ cle, premiereOp: dates[0] || null, derniereOp: dates[dates.length - 1] || null, nbOps: e.length + s.length, ventes: p.ventesTotal, encaisse: p.encaisse, creances: p.creances, decaisse: p.decaisse, dettes: p.dettes, net: p.realise, cumul, dettesCumul, disponible, variation, joursTreso: Math.round(joursTreso), varCA, signaux, score: Math.round(signaux.reduce((a, x) => a + x.poids * x.score, 0)), profil: p });
  }
  res.forEach((m, i) => {
    const prev = res[i - 1];
    m.delta = prev ? m.score - prev.score : null;
    m.pic = i ? Math.max(...res.slice(Math.max(0, i - 3), i).map((x) => x.score)) : null;
    m.motifs = prev ? m.signaux.map((x, j) => ({ nom: x.nom, de: prev.signaux[j].score, a: x.score })).filter((x, j) => x.a - x.de <= -10 && !m.signaux[j].neutre) : [];
    const baisse = prev && (m.delta <= -CHUTE_ALERTE || m.score - m.pic <= -CHUTE_PIC || (prev.etat === "Alerte précoce" && m.delta <= 0));
    const glissement = i >= 2 && m.score < prev.score && prev.score < res[i - 2].score && m.score - res[i - 2].score <= -8;
    m.etat = m.score < SEUIL_ALERTE && baisse ? "Alerte précoce" : glissement || m.score < 50 ? "Vigilance" : "Sain";
  });
  return res;
}

// synthèse : niveau actuel, début de la dégradation, signaux en cause, tension de trésorerie
export function diagnostiquer(mois) {
  if (!mois.length) return null;
  const der = mois[mois.length - 1];
  let i = mois.length - 1;
  while (i > 0 && mois[i].score < mois[i - 1].score) i--;
  const pic = i < mois.length - 1 ? mois[i] : null; // dernier sommet avant la baisse en cours
  const signauxEnBaisse = pic ? der.signaux.map((s, j) => ({ nom: s.nom, de: pic.signaux[j].score, a: s.score })).filter((s, j) => s.a - s.de <= -10 && !der.signaux[j].neutre).sort((a, b) => (a.a - a.de) - (b.a - b.de)) : [];
  const variationRecente = moyenne(mois.slice(-2).map((m) => m.variation)); // évolution de la trésorerie disponible
  const joursAvantTension = variationRecente < 0 ? Math.max(0, Math.round(der.disponible / (-variationRecente / 30))) : null;
  const premiereAlerte = mois.find((m) => m.etat === "Alerte précoce") || null;
  return { niveau: der.etat, dernier: der, pic, chute: pic ? der.score - pic.score : 0, signauxEnBaisse, variationRecente, joursAvantTension, premiereAlerte, nbMois: mois.length };
}

/* ---------- repères dans le temps : tout est situé par rapport à la date du jour ---------- */
export const JOUR = 864e5;
export const debutJour = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const ajouterJoursA = (d, j) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + j);
export const ecartJours = (a, b) => Math.round((debutJour(a) - debutJour(b)) / JOUR); // a − b, en jours
export const depuisISO = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const relatif = (j) => (j === 0 ? "aujourd'hui" : j === 1 ? "demain" : j === -1 ? "hier" : j > 0 ? `dans ${j} jours` : `il y a ${-j} jours`);
export const SEUILS_FRAICHEUR = { aJour: 35, aActualiser: 75 }; // jours écoulés depuis la dernière opération
// une alerte sur le mois M devient visible le lendemain de sa clôture
export const dateDetection = (cle) => ajouterJoursA(finDuMois(cle), 1);
export function situerDansLeTemps(mois, diag, aujourdhui) {
  if (!diag) return null;
  const der = diag.dernier, finDonnees = finDuMois(der.cle);
  const dateDonnees = der.derniereOp ? depuisISO(der.derniereOp) : finDonnees;
  const joursDepuis = ecartJours(aujourdhui, dateDonnees);
  const fraicheur = joursDepuis < 0 ? "dates futures" : joursDepuis <= SEUILS_FRAICHEUR.aJour ? "à jour" : joursDepuis <= SEUILS_FRAICHEUR.aActualiser ? "à actualiser" : "ancienne";
  // début de l'état en cours (série de mois consécutifs dans le même état, hors « Sain »)
  let k = mois.length - 1;
  while (k > 0 && der.etat !== "Sain" && mois[k - 1].etat === der.etat) k--;
  const debutEtat = der.etat !== "Sain" ? dateDetection(mois[k].cle) : null;
  // projection de la trésorerie disponible jusqu'à aujourd'hui, au rythme des deux derniers mois
  const dateTension = diag.joursAvantTension != null ? ajouterJoursA(finDonnees, diag.joursAvantTension) : null;
  const joursProjetes = Math.max(0, ecartJours(aujourdhui, finDonnees));
  return {
    aujourdhui: debutJour(aujourdhui), debutFichier: mois[0].premiereOp ? depuisISO(mois[0].premiereOp) : depuisISO(`${mois[0].cle}-01`),
    dateDonnees, joursDepuis, fraicheur,
    debutEtat, joursDepuisEtat: debutEtat ? ecartJours(aujourdhui, debutEtat) : null,
    premiereAlerte: diag.premiereAlerte ? dateDetection(diag.premiereAlerte.cle) : null,
    dateTension, joursAvantTension: dateTension ? ecartJours(dateTension, aujourdhui) : null,
    joursProjetes, disponibleEstime: der.disponible + (diag.variationRecente || 0) * (joursProjetes / 30),
  };
}
// recale les dates d'un fichier de n mois (utilisé pour que l'exemple intégré couvre les derniers mois écoulés)
export function decalerDates(feuilles, n) {
  if (!n) return feuilles;
  return feuilles.map((f) => {
    const col = f.colonnes.find(estEnteteDate);
    if (!col) return f;
    const ordre = ordreDates(f.lignes.map((l) => l[col]));
    return { ...f, lignes: f.lignes.map((l) => {
      const iso0 = parseDate(l[col], ordre);
      if (!iso0) return l;
      const [y, m, d] = iso0.split("-").map(Number), t = y * 12 + (m - 1) + n, ny = Math.floor(t / 12), nm = (t % 12) + 1;
      return { ...l, [col]: iso(ny, nm, Math.min(d, new Date(ny, nm, 0).getDate())) };
    }) };
  });
}

/* ---------- saisons déclarées par la PME (baisses de revenus normales) ----------
   Une saison couvre des mois de l'année (moisDebut → moisFin, 1 à 12, avec
   passage d'année possible : ex. décembre → janvier) et annonce une baisse
   attendue du chiffre d'affaires (baisse = 0 à 1). */
export const moisEntre = (m, a, b) => (a <= b ? m >= a && m <= b : m >= a || m <= b);
export function saisonDuMois(cle, saisons = []) {
  const m = Number(cle.split("-")[1]);
  return saisons.find((s) => s && s.nom && moisEntre(m, Number(s.moisDebut), Number(s.moisFin))) || null;
}

/* ---------- prévision de trésorerie : N+1 → N+3 ----------
   Tendance (régression linéaire simple) sur les encaissements et les
   décaissements des derniers mois, projetée sur l'horizon, corrigée des
   saisons déclarées, avec une fourchette qui s'élargit selon la volatilité. */
function tendanceLineaire(vals) {
  const n = vals.length;
  if (n === 0) return { base: 0, pente: 0 };
  if (n === 1) return { base: vals[0], pente: 0 };
  const xm = (n - 1) / 2, ym = moyenne(vals);
  let num = 0, den = 0;
  vals.forEach((y, x) => { num += (x - xm) * (y - ym); den += (x - xm) ** 2; });
  const pente = den ? num / den : 0;
  return { base: ym + pente * (n - 1 - xm), pente }; // base = valeur estimée au dernier mois connu
}
export function prevoirTresorerie(mois, saisons = [], horizon = 3) {
  if (!mois || !mois.length) return null;
  const der = mois[mois.length - 1];
  const fen = mois.slice(-Math.min(6, mois.length)); // jusqu'à 6 mois pour estimer la tendance
  const te = tendanceLineaire(fen.map((m) => m.encaisse));
  const td = tendanceLineaire(fen.map((m) => m.decaisse));
  const sigma = mois.length >= 2 ? ecartType(fen.map((m) => m.net)) : Math.abs(der.net) * 0.25;
  const [y0, m0] = der.cle.split("-").map(Number);
  const futur = []; let dispo = der.disponible, rupture = null;
  for (let h = 1; h <= horizon; h++) {
    const t = y0 * 12 + (m0 - 1) + h, cle = `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
    const saison = saisonDuMois(cle, saisons);
    let encaisse = Math.max(0, te.base + te.pente * h);
    if (saison) encaisse *= 1 - Math.max(0, Math.min(1, Number(saison.baisse) || 0));
    const decaisse = Math.max(0, td.base + td.pente * h);
    const net = encaisse - decaisse; dispo += net;
    const marge = sigma * Math.sqrt(h);
    const pt = { cle, label: libelleMois(cle), horizon: `N+${h}`, encaisse: Math.round(encaisse), decaisse: Math.round(decaisse), net: Math.round(net), disponible: Math.round(dispo), bas: Math.round(dispo - 1.5 * marge), haut: Math.round(dispo + 1.5 * marge), saison: saison ? saison.nom : null, baisse: saison ? Number(saison.baisse) || 0 : 0 };
    if (!rupture && pt.disponible < 0) rupture = pt;
    futur.push(pt);
  }
  return { futur, rupture, departCle: der.cle, departDisponible: der.disponible, base: { encaisse: Math.round(te.base), decaisse: Math.round(td.base) }, penteEncaisse: te.pente, sigma: Math.round(sigma), nbMois: mois.length };
}

/* ---------- détection d'anomalies (Niveau 3 : identifier les anomalies) ----------
   Analyse directe des opérations importées (E = entrées, S = sorties), sans relevé.
   Trois familles, chacune explicable en clair à la PME :
   • doublon      : même tiers, même montant, à quelques jours → risque de double paiement / double saisie
   • inhabituel   : montant très au-dessus de l'habitude d'un tiers récurrent (outlier robuste médiane / MAD)
   • exceptionnel : grosse opération isolée, sans historique connu pour ce tiers
   Les familles ne se recoupent pas : une opération déjà signalée (priorité
   doublon > inhabituel > exceptionnel) n'est pas resignalée plus bas. */
export const mediane = (a) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const madNorm = (a) => { if (a.length < 2) return 0; const m = mediane(a); return 1.4826 * mediane(a.map((x) => Math.abs(x - m))); }; // écart absolu médian ramené à l'échelle d'un écart-type
const cleTiers = (o) => norm(o.tiers && o.tiers !== "—" ? o.tiers : o.libelle || "");
const SEVERITE_RANG = { "élevée": 0, "moyenne": 1, "faible": 2 };
// Niveau de confiance de l'alerte → sévérité d'affichage. Permet de distinguer
// une anomalie confirmée (ex. vrai double paiement) d'un simple signal à examiner
// ou d'un faux positif probable (reste dû, paiement partiel/tardif, grosse vente légitime).
const CONFIANCE_SEVERITE = { "confirmée": "élevée", "probable": "moyenne", "faible": "faible" };

export function detecterAnomalies(E = [], S = []) {
  const anomalies = [];
  const utilisees = new Set(); // signatures d'opérations déjà signalées, pour ne pas les compter deux fois
  const sig = (o) => `${o.sens}|${o.date}|${o.montant}|${cleTiers(o)}`;
  const libOp = (o) => (o.tiers && o.tiers !== "—" ? o.tiers : o.libelle || "opération");

  for (const [sens, ops] of [["ENTREE", E], ["SORTIE", S]]) {
    const liste = ops.filter((o) => o.montant > 0).slice().sort((a, b) => a.date.localeCompare(b.date));

    // 1) Doublons probables : fenêtre glissante sur des dates proches (liste triée par date)
    for (let i = 0; i < liste.length; i++) {
      for (let j = i + 1; j < liste.length; j++) {
        const a = liste[i], b = liste[j];
        const dj = ecartJours(depuisISO(b.date), depuisISO(a.date)); // ≥ 0 (b postérieur ou égal)
        if (dj > 4) break;
        if (a.ref && b.ref && a.ref === b.ref) continue; // même pièce source (règlement + reste dû) : pas un doublon
        if (!cleTiers(a) || cleTiers(a) !== cleTiers(b)) continue;
        if (Math.abs(a.montant - b.montant) > Math.max(1000, a.montant * 0.005)) continue;
        if (utilisees.has(sig(b))) continue;
        utilisees.add(sig(a)); utilisees.add(sig(b));
        // Confiance : un vrai double paiement = deux SORTIES réglées, même tiers,
        // montant quasi identique, à ≤1 jour, références distinctes. Sinon, à examiner
        // (deux dépenses réglées moins serrées) ou signal faible (implique un impayé/entrée).
        const deuxPayes = a.statut === "Payé" && b.statut === "Payé";
        const dMont = Math.abs(a.montant - b.montant) / Math.max(a.montant, 1);
        const confiance = sens === "SORTIE" && deuxPayes && dj <= 1 && dMont <= 0.001 ? "confirmée"
          : sens === "SORTIE" && deuxPayes ? "probable" : "faible";
        anomalies.push({ type: "doublon", sens, confiance, severite: CONFIANCE_SEVERITE[confiance], date: b.date, montant: b.montant, tiers: libOp(b), ecartJours: dj, ops: [a, b] });
      }
    }

    // 2) Montant inhabituel pour un tiers récurrent (au moins 5 opérations)
    const parTiers = {};
    liste.forEach((o) => { const k = cleTiers(o); if (!k) return; (parTiers[k] = parTiers[k] || []).push(o); });
    for (const grp of Object.values(parTiers)) {
      if (grp.length < 5) continue;
      const montants = grp.map((o) => o.montant), med = mediane(montants), sigma = madNorm(montants);
      const seuil = sigma > 0 ? med + 3 * sigma : med * 2.5;
      for (const o of grp) {
        if (o.montant <= seuil || o.montant < med * 1.5 || utilisees.has(sig(o))) continue;
        utilisees.add(sig(o));
        const confiance = sens === "SORTIE" ? "probable" : "faible"; // grosse dépense à contrôler ; grosse vente = signal faible
        anomalies.push({ type: "inhabituel", sens, confiance, severite: CONFIANCE_SEVERITE[confiance], date: o.date, montant: o.montant, tiers: libOp(o), habituel: Math.round(med), facteur: med > 0 ? o.montant / med : 0, ops: [o] });
      }
    }

    // 3) Grosse opération isolée (tiers sans historique) — surtout pour les dépenses
    const medGlobal = mediane(liste.map((o) => o.montant));
    if (medGlobal > 0) {
      for (const o of liste) {
        const historique = (parTiers[cleTiers(o)] || []).length;
        if (historique >= 5 || o.montant < medGlobal * 6 || utilisees.has(sig(o))) continue;
        utilisees.add(sig(o));
        const confiance = sens === "SORTIE" ? "probable" : "faible";
        anomalies.push({ type: "exceptionnel", sens, confiance, severite: CONFIANCE_SEVERITE[confiance], date: o.date, montant: o.montant, tiers: libOp(o), habituel: Math.round(medGlobal), facteur: o.montant / medGlobal, ops: [o] });
      }
    }
  }

  anomalies.sort((a, b) => (SEVERITE_RANG[a.severite] - SEVERITE_RANG[b.severite]) || (b.montant - a.montant) || a.date.localeCompare(b.date));
  anomalies.forEach((a, i) => (a.id = i + 1));
  const parType = anomalies.reduce((o, a) => ((o[a.type] = (o[a.type] || 0) + 1), o), {});
  const montantARisque = anomalies.filter((a) => a.type === "doublon" && a.sens === "SORTIE" && a.confiance === "confirmée").reduce((x, a) => x + a.montant, 0);
  const parConfiance = anomalies.reduce((o, a) => ((o[a.confiance] = (o[a.confiance] || 0) + 1), o), {});
  return { anomalies, parType, parConfiance, total: anomalies.length, montantARisque, graves: anomalies.filter((a) => a.confiance === "confirmée").length };
}
