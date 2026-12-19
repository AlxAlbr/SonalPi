# Plan — Affichage du texte en haut de l’édition et onglets du panneau de droite

**Statut : réalisé ; contrôles détaillés en fin de document.** Point de départ : branche `correction-baseV2-Max`, commit `e2effa5`.

## 1. Résultat attendu

- L’écran d’entretien a deux colonnes d’onglets symétriques autour du texte. À gauche, les outils qui travaillent sur le texte restent inchangés. À droite, un panneau **toujours visible** dont les onglets portent le contexte de l’entretien : **Notes, Données, Recueils, Journal, Cas**. On change d’onglet d’un clic, sans ouvrir ni fermer de volet.
- Le panneau droit reste redimensionnable par sa poignée : 360 px par défaut, 240 px minimum, largeur mémorisée par poste, double-clic sur la poignée pour revenir à la largeur par défaut. Le texte n’est jamais écrasé sous sa largeur minimale utile.
- Taille du texte et interligne quittent le panneau droit. Un bouton **Aa** dans la barre au-dessus du texte ouvre un popover qui les règle en direct, sans masquer le transcript. Les entrées du menu Entretiens restent disponibles et synchronisées.
- « Réglages de l’affichage » présente deux sections symétriques, « Onglets à gauche du texte » et « Onglets à droite du texte » (afficher/masquer, ordre), plus le tour de parole. La limite de trois boutons disparaît.
- À 1280 px (13″ à 100 %), le transcript garde environ 520 à 620 px, une mesure de lecture confortable. Aucun défilement horizontal à 1100 px non plus.

### Choix explicites

- Le panneau droit n’a plus d’état « fermé » ni de croix ✕. Seule exception, comme à gauche : si l’utilisateur masque tous les onglets dans les réglages, la colonne droite disparaît et le texte prend la place ; les réglages indiquent comment la retrouver.
- Pas de rail d’icônes permanent, pas de plafond de largeur du texte, pas de changement des contenus Notes, Données, Recueils, Journal ou Cas, ni des actions du menu natif.
- Chaque entretien retrouve son dernier onglet droit sur ce poste, même après relance. La liste et l’ordre des onglets restent communs à tous les entretiens.
- La recherche (Ctrl+F) reste transitoire : Échap ou sa croix rétablit l’affichage précédent, y compris l’absence de panneau si tous les onglets étaient masqués.

## 2. Décisions de mise en page

### 2.1. Affichage du texte (taille et interligne)

- Nouveau composant `ReglageAffichageTexte.vue` (popover), reprenant le contenu de `PanneauAffichageTexte.vue` : groupes Taille et Interligne, `aria-pressed`, sortie en pourcentage, « Revenir à l’affichage normal ».
- Bouton déclencheur dans `.outils-editeur`, entre la recherche et l’engrenage : libellé « Aa », `aria-haspopup="dialog"`, `aria-expanded`, `aria-label` et `title` « Affichage du texte ».
- Popover ancré au bouton dans l’en-tête collant (`.entete-editeur`), sans fond modal. Échap ou un second clic le ferme et rend le focus à Aa. Un clic extérieur le ferme sans reprendre le focus à la cible du clic, notamment dans le texte. Les clics sur A−, A+ et les interlignes ne ferment pas le popover, pour permettre plusieurs ajustements.
- Contraintes : le popover ne recouvre pas le début du texte au-delà de quelques lignes ; à 1100 et 1280 px, il reste dans la fenêtre sans défilement horizontal.
- La barre ne garde que recherche, Aa et engrenage. Les boutons Journal, Notes et Données quittent `.outils-editeur`.
- `PanneauAffichageTexte.vue` est supprimé. `affichageTexte.ts` et `shared/affichageTexte.ts` restent la source unique des valeurs, bornes et préférences.
- Le menu natif reste inchangé : mêmes actions, même état `affichageTexte`.

### 2.2. Panneau de droite permanent à onglets

- `voletNotesOuvert` et `libellesFermeture` disparaissent. Séparer l’état des deux colonnes : `ongletDroite` désigne aujourd’hui indifféremment un outil de gauche ou de droite. Changer d’outil à gauche ne doit ni modifier l’onglet droit ni faire croire au guide qu’il est fermé. Conserver le fonctionnement des deux zones de gauche.
- `rechercheOuverte` reste distinct de l’onglet droit actif. La recherche masque le contenu sans remplacer la sélection. Choisir un onglet pendant la recherche la ferme avec ses surlignages et affiche l’onglet demandé. La recherche conserve sa propre croix.
- Bande d’onglets en haut du panneau, même vocabulaire visuel que la colonne gauche : icône, libellé, état actif (`aria-pressed`), boutons utilisables au clavier. Libellés courts (`Notes`, `Données`, `Cas`, `Recueils`, `Journal`) et repli sur deux lignes si la largeur manque ; aucune troncature ni débordement à 240 px.
- Les cinq outils du catalogue restent montés en `v-show` sur l’onglet actif : les brouillons et saisies survivent au changement d’onglet.
- Le journal perd son ouverture et sa fermeture dédiées (`journalOuvert`, focus forcé, Échap qui ferme) : il devient un onglet. Le focus reste sur l’onglet cliqué.
- Conserver la poignée et le réglage au clavier. Mémoriser la largeur souhaitée dans une clé nouvelle. Un double-clic efface cette préférence et rétablit la largeur par défaut adaptée à la fenêtre.
- Distinguer largeur souhaitée et largeur effective des deux panneaux. À l’ouverture, au redimensionnement de la fenêtre et au retour d’une colonne masquée, borner les largeurs ensemble sans écraser les préférences. À droite : minimum 240 px, maximum 85 % de la fenêtre dans la limite de la place disponible. À gauche : conserver le minimum de 280 px.
- `mesurerMinimumTranscript()` mesure aujourd’hui les boutons seuls. Retenir le plus grand de cette mesure et d’un minimum de lecture (400 px à confirmer visuellement). Appliquer la même borne à la grille et aux deux poignées via `margeTranscript()`. Vérifier les marges et les espaces entre colonnes.
- La règle `@media (max-width: 1100px)` qui repliait la colonne droite quand rien n’était ouvert est retirée. Sous 1200 px, la largeur par défaut est réduite (`min(320px, 30vw)`) pour laisser respirer le transcript.
- Grille : la colonne droite garde `--volet-notes-largeur-ajustee` ; si aucun onglet droit n’est affiché et qu’aucune ouverture temporaire n’est en cours, elle passe à `0px` et `.volet-notes` est masqué (même règle que `colonneGaucheVisible`). La largeur s’ajuste sans animation pour ne pas déplacer le texte pendant la saisie.

### 2.3. Choix des onglets de droite

- `ongletsEntretien.ts` : `DescriptionOutilVolet` gagne `libelleLong` et `libelleCourt`. Suppression de `OUTILS_VOLET_MAX`, `outilsVoletComplets` et `afficherOutilVolet`.
- Nouvelle préférence ordonnée `outilsVoletAffiches`, défaut `['notes', 'donnees', 'recueils', 'journal']` (Cas masqué, comme Balises à gauche). Elle se modifie par `basculerOutilVolet`, `deplacerOutilVolet` et `reinitialiserOutilsVolet`, et se persiste dans une clé nouvelle. Migration par ordre de priorité : nouvelle clé, `sonalpi.entretien.outilsVolet` (sous-ensemble ordonné), `sonalpi.entretien.outilsVoletMasques` (retirer les outils masqués de l’ancien jeu Journal, Notes, Données), puis nouveaux défauts. Ne jamais compléter silencieusement un choix enregistré, même vide.
- `ModaleReglagesEntretien.vue` : la section « Boutons au-dessus du texte » devient « Onglets à droite du texte », avec la même liste que la gauche (cases, flèches ↑↓, masqués, « Onglets par défaut »). Factoriser la liste si cela reste lisible plutôt que dupliquer le gabarit.
- Messages d’indication adaptés quand plus aucun onglet n’est affiché, à gauche comme à droite.

### 2.4. Reprise du travail et raccourcis

- Mémoriser localement le dernier onglet droit choisi pour chaque couple **corpus + entretien**, à partir d’identifiants stables, sans titre ni contenu. Ne rien écrire dans le corpus partagé. Restaurer ce choix à la réouverture de l’entretien, y compris après relance de l’application.
- À l’ouverture ordinaire : onglet mémorisé s’il est encore affiché, sinon Notes si disponible, sinon premier onglet affiché dans l’ordre choisi, sinon aucune colonne droite. Même repli si l’onglet actif est masqué. Réordonner la liste ne change pas la sélection.
- Une destination explicite (raccourci du corpus vers Notes ou Données, retour à un contexte de travail) prime sur la reprise automatique. Restaurer les deux colonnes indépendamment lors d’un retour contextuel. Ne pas enregistrer l’état de l’entretien précédent pour celui en cours d’ouverture.
- Si un raccourci demande un outil masqué, l’afficher temporairement, même si la colonne était absente. Permettre de revenir à l’affichage précédent par une commande « Retour » si aucun autre onglet n’est visible. Quitter cet outil ou changer d’entretien met fin à l’exception. Ni la recherche ni un outil temporaire ne modifient la liste ou le dernier onglet mémorisé.
- Conserver les fenêtres d’association de passages aux Cas et Recueils (`afficherCasPourAssociation`, `afficherRecueilsPourAssociation`) : elles ne sont pas des raccourcis vers les onglets de consultation.

### 2.5. Guidage

- `cibleOutilVolet(id)` cible l’onglet de droite (`[data-tour="onglet-notes"]`, etc.) quand il est affiché ; sinon `[data-tour="reglage-onglets"]` comme aujourd’hui.
- `consigneOutilVolet(id)` parle d’onglets et non plus de boutons, y compris pour le passage par « Réglages de l’affichage ».
- `useGuide.ts` et `preparation.ts` : vérifier la visibilité réelle de l’outil dans la bonne colonne, plutôt que `aria-expanded` ou le dernier outil cliqué. Si Notes est déjà visible, guider directement vers l’action suivante.

## 3. Fichiers touchés

- `src/renderer/components/traiter/entretien/Entretien.vue` : barre d’outils, colonne droite, onglets, état, CSS de grille et de volet.
- `src/renderer/components/traiter/entretien/ReglageAffichageTexte.vue` (nouveau) ; suppression de `PanneauAffichageTexte.vue`.
- `src/renderer/components/traiter/entretien/ModaleReglagesEntretien.vue` : section onglets de droite.
- `src/renderer/composables/entretien/ongletsEntretien.ts` : catalogue de droite, préférences, migration, cibles du guide.
- `src/renderer/composables/parcours/useGuide.ts` et `preparation.ts` : état d’onglet.
- `src/renderer/components/traiter/entretien/PanneauJournalEntretien.vue` : vérifier si le focus ou Échap y sont gérés.
- `src/renderer/composables/useEntretien.ts`, `sonal.ts` et `corpus/useOperationsCorpus.ts` : états indépendants, reprise, raccourcis, retours contextuels et rafraîchissement de Données. Vérifier aussi les accès à `ongletDroite` dans `corpus/useCommentairesCorpus.ts` et la reprise dans `corpus/useCycleCorpus.ts`.
- `src/main/menuApplication.ts` : inchangé, à vérifier.
- Documentation utilisateur `docs/user/traiter/corriger.html` (et page pseudonymiser si elle décrit la barre) : remplacer « boutons au-dessus du texte » et l’emplacement de l’affichage du texte.
- Tests : voir section 4.

## 4. Tests et recette

### Unitaires

Compléter `test/ongletsEntretien.test.ts` : normalisation, ordre, masquage illimité des onglets de droite, jeu par défaut de quatre onglets, priorité et migration des deux anciennes clés, choix vide valable, reprise par entretien (y compris identifiants identiques dans deux corpus), repli si l’onglet mémorisé est masqué ou inconnu, `cibleOutilVolet` et `consigneOutilVolet` selon que l’onglet est affiché ou masqué. `test/menuApplication.test.ts` doit rester vert.

### e2e à adapter

Les onglets de droite gardent `data-onglet` et `data-tour` sur leurs boutons ; les tests qui visaient `.outils-editeur [data-onglet="notes"]` visent désormais la bande d’onglets du panneau droit, y compris le helper de `e2e/util.ts`.

- `notes-feuille`, `notes-participations`, `donnees`, `journal`, `cas-recueils-entretien`, `audio`, `transcription-auto`, `multi-utilisateur`, `securite`, `valeurs-participations`, `onglets-entretien`, `pas-a-pas`, `preparation-pas-a-pas`, `mise-en-page-tours`.
- `notes-feuille` : retirer l’hypothèse « sans outil ouvert le volet montre l’affichage du texte », le second clic qui referme et la croix ; conserver le brouillon, la largeur et le non-débordement.
- `mise-en-page-tours` : le réglage taille et interligne passe par le bouton Aa et son popover ; l’alignement à droite du volet reste mesuré.
- Ajouter un e2e dédié, ou étendre les tests existants, pour : panneau visible sans clic, changement d’onglet et conservation des saisies, popover Aa (Échap, clic extérieur, retour du focus, effet immédiat), largeur mémorisée après relance et double-clic, masquage de tous les onglets droits, réordonnancement dans les réglages, 1280 et 1100 px sans débordement horizontal, recherche transitoire qui rend l’onglet actif.

- Reprise : choisir Données dans A et Journal dans B, rouvrir A puis relancer l’application et vérifier les deux sélections. Vérifier aussi la priorité d’un raccourci explicite et le repli si l’onglet mémorisé a été masqué.
- Tous les onglets droits masqués : ouvrir puis fermer Ctrl+F, puis accéder à Données depuis le corpus et revenir. Vérifier que la colonne disparaît de nouveau et qu’aucune préférence n’a changé.
- Guidage : Notes reste reconnu comme visible après un clic sur Thématiques à gauche. Un clic dans le texte ferme Aa et permet de saisir immédiatement à l’endroit choisi.
- Largeurs : agrandir les deux panneaux à 1920 px, réduire la fenêtre à 1100 px, puis revenir à 1920 px. Vérifier le minimum de lecture, l’absence de débordement et la récupération des largeurs souhaitées.

### Recette visuelle

- 1280×720 et 1100×800 : transcript suffisamment large, pas d’écrasement ni de défilement horizontal ; bande d’onglets sur une ou deux lignes sans troncature ; popover Aa dans la fenêtre.
- 1920 px : pas de régression de centrage ni de largeur.

### Contrôles finaux

- `npm run typecheck`, `npm run build`, suite vitest, e2e concernés.
- Ne citer ce plan dans aucun commentaire du code.

## 5. Décisions après recette visuelle

- Minimum de lecture retenu : 400 px. Sur l’entretien de démonstration à 100 %, le cadre du texte mesure environ 541 px à 1280 px et 421 px à 1100 px. La largeur initiale des outils de gauche s’adapte à la fenêtre ; les largeurs choisies par l’utilisateur restent prioritaires.
- À 760 px, les trois colonnes côte à côte provoquaient un débordement horizontal. Quand la zone de travail fait moins de 936 px (280 + 400 + 240 + 16 px), les deux groupes d’outils visibles s’empilent à droite du texte au lieu de masquer une colonne. La poignée du volet droit règle alors leur largeur commune.
- À 240 px, les cinq onglets tiennent sur deux lignes et le bouton de création d’une note passe sous les icônes si nécessaire.
- Pour la reprise, utiliser l’identifiant du compte distant ou, en local, une empreinte du chemin du dossier. Déplacer un corpus local change donc son identité pour cette préférence.

## 6. Jalons

- [x] Lot 1 : popover Aa en place, panneau « Affichage du texte » retiré, menu natif intact, tests e2e d’affichage adaptés.
- [x] Lot 2 : panneau droit permanent à onglets, états indépendants, reprise par entretien, raccourcis, préférences et migration, réglages, guidage, barre d’outils allégée.
- [x] Lot 3 : largeur mémorisée et double-clic, règles étroites, documentation utilisateur, recette visuelle et contrôles finaux.

## 7. Contrôles effectués

- `npm run typecheck`, `npm run build` et `git diff --check` : réussis.
- Vitest hors dossiers WebDAV et GitLab : 3 498 tests réussis, 3 ignorés.
- Electron : 100 scénarios locaux réussis, 2 scénarios Transcrimoi ignorés faute des fichiers requis. Les 5 scénarios multi-utilisateurs passent sur Nextcloud A, y compris « Saisir… » sans onglet droit configuré. Chaque scénario utilise désormais un corpus temporaire isolé.
- Recette visuelle : 760, 1100, 1280 et 1920 px, panneau réduit à 240 px, texte agrandi à 200 %.
- Suite Vitest complète : 5 298 tests réussis, 144 ignorés, 8 en échec dans quatre fichiers de `test/webdav/`. Sur chacun des deux bancs Nextcloud, le corpus de référence ou son entretien `entretiens/e1.json` ne respecte pas le format natif 2 attendu. Aucune migration des bancs n’a été effectuée.
