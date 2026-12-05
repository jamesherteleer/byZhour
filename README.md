# By the hour

Journal heure par heure : un site statique (GitHub Pages) dont les données vivent dans un **dépôt privé séparé**.

- **Journée** : touche une heure pour choisir l'activité (en tête : la plus courante ce jour de la semaine à cette heure). Plusieurs heures : appui long puis glisser, ou « Durée » dans la liste. Choisir « Repas » propose de noter le déjeuner ou le dîner.
- **Tableau** : un mois à la fois, chaque case modifiable.
- **Stats** : année en cours ou depuis toujours.
- **Réglages** : connexion GitHub, activités/résolutions/types de repas/champs par année, nettoyage des tags, export CSV/JSON.

## Installation (une fois)

1. **Dépôt du site** (public) : crée `by-the-hour`, envoie tous les fichiers de ce dossier à la racine (il n'y a aucun sous-dossier).
   Settings → Pages → *Deploy from a branch* → `main` / `/ (root)`. Le site sera sur `https://<compte>.github.io/by-the-hour/`.
2. **Dépôt des données** (privé) : crée `by-the-hour-data` (Private) en cochant « Add a README file ». N'y envoie rien : l'app écrit elle-même dans `data/`.
3. **Token** : GitHub → Settings → Developer settings → Personal access tokens → *Fine-grained tokens* → Generate.
   - Repository access : *Only select repositories* → `by-the-hour-data`
   - Permissions → Repository → **Contents : Read and write** (rien d'autre)
4. Ouvre le site → Réglages → compte, `by-the-hour-data`, `main`, colle le token → *Connecter et synchroniser*.
   À refaire une fois sur chaque appareil (sur iPhone : Partager → *Sur l'écran d'accueil*).
5. Première fois seulement : Réglages → *Importer une sauvegarde* → choisis `by-the-hour-sauvegarde-2026.json`. L'app envoie les 12 mois dans le dépôt privé.

## Synchronisation

- Tout est d'abord enregistré dans le navigateur (IndexedDB), puis envoyé ~1,5 s après la dernière modification.
- Récupération des changements des autres appareils : au lancement, au retour sur l'onglet, et toutes les 60 s.
- Fichiers : `data/<année>/config.json` et `data/<année>/<MM>.json`.
- Conflits : chaque champ d'une journée porte sa date de modification (les heures une par une). Deux appareils qui modifient des champs différents du même jour gardent tous les deux leur modification ; sur le même champ, la dernière écriture gagne.
- Hors ligne : les modifications attendent et partent au retour du réseau.

## Sécurité

- Le token est stocké dans le navigateur de chaque appareil. Il ne donne accès qu'au dépôt de données.
- Toutes tes pages `<compte>.github.io/*` partagent la même origine : n'héberge pas sur ce compte de page avec du JavaScript tiers en qui tu n'as pas confiance.
- Si le token expire ou est révoqué, la pastille affiche « Erreur » : génère-en un nouveau et recolle-le dans Réglages.
