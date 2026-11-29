# VIGIE

Plateforme de trésorerie PME et d'évaluation du risque de crédit.

## Structure
- `/` (`#/`) — site vitrine : `src/site/` (sections dans `sections/`, briques communes dans `components/`, palette dans `theme.js`, chiffres des aperçus dans `demo.js`).
- `#/app` — l'application : `src/App.jsx`, chargée à la demande.
- `src/Root.jsx` aiguille entre les deux (routage par ancre, aucun réglage serveur nécessaire).
- Lecture et analyse mois par mois de n'importe quel fichier Excel/CSV : `src/analyse.js` (fonctions pures).
- **Mode réel uniquement (plus de démonstration)** : l'application exige une authentification Supabase (cf. `supabase/DEPLOIEMENT.md`). Sans les variables `VITE_SUPABASE_*`, l'écran affiche « service non configuré » au lieu d'ouvrir une démo.
- Rapprochement par **import de relevé** : le PME dépose le relevé exporté (CSV/Excel) de son Wave / Orange Money / MTN / banque dans l'onglet *Rapprochement* ; VIGIE en extrait les encaissements et les rapproche de la comptabilité du mois. Le connecteur automatique **CinetPay** reste câblé (`api/`, `src/banque.js`) mais **désactivé** tant que ses variables ne sont pas posées — à brancher plus tard.
- Recommandations (alerte précoce → conseil envoyé à la PME) : section `RECOMMANDATIONS` de `src/App.jsx`, modèles par défaut dans `MODELES_DEFAUT`. Démo en mémoire, sans serveur.
- Devises d'affichage : constante `DEVISES` dans `src/App.jsx` (taux indicatifs datés, à actualiser au besoin ; les données restent en FCFA).
- Rapprochement bancaire : connexion **réelle** via le backend (`api/`), client front dans `src/banque.js`. Intégration **CinetPay** (Orange Money, Wave, MTN, Moov…) : les encaissements arrivent par webhook (`/api/banque/notify`), sont vérifiés auprès de CinetPay puis stockés (Vercel KV) et lus par mois. Aucun secret n'est saisi ni stocké dans le navigateur. Configuration et mise en service : [`api/README.md`](api/README.md). Tant que l'agrégateur n'est pas configuré, l'écran affiche « connexion non activée » (aucune donnée inventée).

## Sécurité
- En-têtes de sécurité (CSP, HSTS, anti-clickjacking, anti-sniffing, Permissions-Policy) dans `vercel.json`.
- Secrets uniquement côté serveur (variables d'environnement, cf. `.env.example`) — jamais dans le front ni dans Git.
- Session bancaire par cookie `httpOnly`/`Secure`/`SameSite=Lax` signé ; contrôle d'origine (anti-CSRF) et redirections confinées à `APP_ORIGIN` (anti open-redirect).
- Import de fichier borné (type + taille max 15 Mo).

## Lancer en local
```bash
npm install
npm run dev
```
Ouvrir l'URL affichée (http://localhost:5173).

## Construire pour la production
```bash
npm run build
```
Le dossier `dist/` contient l'application prête à héberger. Pour la tester sans serveur :
```bash
npm run preview
```

## En ligne
- Production : https://vigie-app-snowy.vercel.app (application : `#/app`)
- Dépôt : https://github.com/awaafendii/VIGIE_Prod
- Vercel (projet `vigie-app`, équipe DIGI_GN) est relié au dépôt : chaque `git push` sur `main` redéploie la production automatiquement (Build : `npm run build`, Output : `dist`).

Déployer plusieurs jours avant toute présentation, ouvrir l'URL une fois pour la mettre en cache, et garder le dossier `dist/` en secours hors-ligne.
