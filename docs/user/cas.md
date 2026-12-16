# Utiliser les cas

Un **cas** est un dossier d’étude qui rassemble des passages de tes entretiens autour
d’une personne, d’un établissement, d’un groupe, d’un événement ou d’une autre unité
que tu souhaites analyser.

Les passages restent dans leurs entretiens. Le cas permet de les retrouver ensemble,
de les relire et d’ouvrir leur contexte, sans fabriquer une nouvelle transcription.

> L’export natif QualCoder est accessible depuis
> Organiser et exporter → Exporter le corpus ; il produit un projet `.qda` avec les sources, les cas
> sélectionnés et les attributs disponibles. L’audio reste différé.

## Cas, personne, thème ou recueil ?

| Objet | À quoi sert-il ? | Exemple |
| --- | --- | --- |
| Personne | Relier une même personne entre plusieurs entretiens | Marie intervient dans trois entretiens |
| Cas | Rassembler les matériaux d’une unité étudiée | Le dossier analytique Marie |
| Thème | Identifier un sujet ou un concept dans un passage | Difficultés au travail |
| Variable | Décrire un entretien ou un locuteur | Établissement = A |
| Recueil | Organiser des citations et des textes de liaison | Préparer une synthèse ou un article |

Un passage peut être codé avec un thème, appartenir à plusieurs cas et être utilisé
dans un recueil. Ces usages restent indépendants : retirer le thème ne retire pas
le passage du cas.

## 1. Fonctions présentes

### Ouvrir les cas

Dans **Organiser et exporter**, ouvre l’onglet **Cas**. L’écran a trois colonnes :

- à gauche, la **liste des cas**, avec une recherche sur le nom et le mémo.
  Les cas sans famille viennent d’abord, puis chaque famille, que tu peux replier.
  Le bouton **…** d’un cas permet de le renommer ou de le supprimer ;
- au milieu, les **passages** du cas ouvert, regroupés par entretien ;
- à droite, la **fiche** du cas : ce qui est à vérifier, le mémo, les attributs
  et l’origine des passages.

Depuis un entretien, cet espace masque le texte sans fermer ton travail :
**Importer et traiter** retrouve l’entretien ouvert, avec l’audio en pause.

### Créer un ou plusieurs cas

Clique sur **Nouveau cas**, puis choisis ce que tu veux réunir :

| Choix | Ce que le cas contient |
| --- | --- |
| **Les paroles de personnes** | Ce que disent une ou plusieurs personnes, dans tous leurs entretiens |
| **Des entretiens entiers** | Tout le texte : questions, réponses et passages sans locuteur |
| **Des groupes à comparer** | Un cas pour chaque valeur d’une variable, par exemple chaque établissement |
| **Rien pour l’instant** | Un cas vide, à remplir à la main |

Coche ensuite les personnes ou les entretiens. Les cas à venir s’affichent aussitôt,
avec leur nombre de passages et un nom que tu peux changer. Deux cas ne peuvent pas
porter le même nom. Le formulaire indique aussi si un autre cas réunit déjà la même chose.
Rien n’est enregistré avant **Créer le cas**. Le mémo s’écrit ensuite, dans la fiche.

Avec plusieurs éléments cochés, choisis **Un cas chacun** ou **Un seul cas pour tous** :
sélectionner 30 personnes crée 30 cas en une opération, ou un seul qui les réunit.

Pour des personnes, les passages où elles posent les questions sont laissés de côté.
Coche **Garder aussi leurs paroles quand elles posent les questions** pour les inclure.
Si la personne n’existe pas encore, commence par le répertoire
[Locuteurs de la vue Corpus](vue-corpus.md#locuteurs).

Ces passages sont **réunis automatiquement** : le cas suit les corrections du texte,
les ajouts aux entretiens et les changements d’association entre locuteurs et personnes.
Un entretien encore vide peut faire partie d’un cas, sans être signalé comme introuvable.

Si la création n’a pas pu être confirmée, **Réessayer** ne crée pas de doublon.
**Revenir au formulaire** ne supprime pas des cas qui auraient déjà été enregistrés.

### Créer un cas depuis un passage, ou compléter un cas

1. Dans l’éditeur d’un entretien, sélectionne librement un passage.
2. Dans le menu contextuel, choisis **Associer à un cas…**.
3. Coche un ou plusieurs cas existants, ou choisis **Créer un nouveau cas**.
4. Vérifie les destinations et confirme l’association.

Cocher un cas affiche son contenu, avec le passage à l’endroit où il sera ajouté.
Cliquer sur le nom d’un cas permet de le lire sans le cocher. Après l’ajout, tu restes dans l’entretien avec ta sélection.
La confirmation propose **Ouvrir le cas…** pour chaque destination ; ce choix est
facultatif. Après consultation, **Revenir au passage…** retrouve le travail de départ.
Échap annule sans créer de repère si aucun ajout n’a été confirmé.
Après un échec, tu peux fermer puis reprendre la tentative avec le même repère,
ou choisir explicitement **Abandonner la tentative**.

Le passage n’a pas besoin d’être codé ou commenté. Un simple clic sur une annotation
sans sélection libre ne remplace pas cette sélection.

Tu peux compléter tous les cas de cette façon, quel que soit leur contenu de départ.
Un nom de cas déjà utilisé est signalé ; l’interface propose alors d’associer le
passage au cas existant plutôt que de créer un doublon.

Pour garder les cas sous les yeux pendant la lecture, affiche leur panneau à droite du
texte : coche **Cas** dans les réglages de l’affichage (⚙), sous **Boutons au-dessus du
texte**. Il liste les cas qui reprennent l’entretien, avec les passages ajoutés à la main
et ce qui est réuni automatiquement. **Dans les autres entretiens** déplie le reste du cas.
**Modifier** ouvre le cas par-dessus l’entretien : tu peux y retirer un passage ajouté à la
main, écrire le mémo et remplir les attributs.

### Exemple : les paroles de Marie et les passages sur Marie

Le cas Marie peut contenir :

- ses propres interventions, **réunies automatiquement** ;
- un passage où Paul parle de Marie, **ajouté à la main**.

Le second passage appartient au dossier Marie, mais reste une parole de Paul.
Un même cas peut donc mélanger les deux.

### Relire un cas

Un trait bleu signale un passage réuni automatiquement, un trait jaune un passage
**ajouté à la main**. Au survol d’un passage, **Voir dans l’entretien** ouvre son contexte ;
**Revenir au cas…** retrouve ensuite le cas choisi, sa recherche et sa position de lecture.

Au-dessus des passages, tu peux afficher seulement les passages réunis automatiquement
ou ajoutés à la main, passer du **texte pseudonymisé** au **texte original**, ou relire
les entretiens avec **Actualiser**. Ces réglages ne modifient pas le cas.

Les pseudonymes doivent avoir été préparés : un affichage pseudonymisé ne garantit pas
à lui seul l’absence d’informations identifiantes. Le nom du cas et sa fiche
ne sont pas pseudonymisés.

Le nombre de mots ne compte chaque zone de texte qu’une fois, même si elle est réunie
automatiquement et ajoutée à la main.

Dans la fiche, **D’où viennent les passages ?** explique en une phrase ce que le cas réunit.
Ce choix se fait à la création ; il ne peut pas encore être modifié ensuite.

### Retirer un passage ou supprimer un cas

Au survol d’un passage ajouté à la main, **Retirer du cas** le retire sans toucher
au texte de l’entretien. **Annuler** reste proposé quelques secondes.
Si ce passage est aussi réuni automatiquement, il reste présent à ce titre.
Les passages réunis automatiquement ne se retirent pas un par un.

**Supprimer le cas…**, dans le bouton **…** du cas, efface le cas après confirmation,
pas les personnes, entretiens ou codages. Supprimer un entretien avertit aussi des cas
qui le contiennent en entier ; ils signalent ensuite l’entretien retiré.

Une personne utilisée par un cas ne peut pas être supprimée sans traiter ce cas.
Réunir deux personnes met à jour leurs cas. Si l’un d’eux gardait les questions,
ce choix est conservé. Séparer une personne n’ajoute pas la nouvelle à ses anciens cas.

### Comprendre « À vérifier »

La fiche commence par ce bloc quand le contenu du cas est incomplet :

| Situation | Que faire ? |
| --- | --- |
| Un entretien n’a pas pu être lu | Vérifier l’entretien, puis **Actualiser** ; ne pas conclure que le cas est vide |
| Un entretien a été retiré du corpus | Le cas garde ce choix, mais ne peut plus en montrer le texte |
| Un passage ajouté à la main est introuvable | Son texte a disparu de l’entretien ; le retirer, ou l’ajouter à nouveau |
| Une personne, une variable ou une valeur n’existe plus | Vérifier les personnes et les variables du corpus |

Dans un corpus distant, une association nécessite l’enregistrement du passage puis
sa publication et celle du cas. Si l’interface indique que
l’association reste à terminer, utilise **Réessayer l’association**.
Le passage n’est pas confirmé dans le cas tant que l’opération n’a pas abouti.
Les actions d’édition peuvent être désactivées en lecture seule.

### Comparer des groupes

**Nouveau cas → Des groupes à comparer** crée un cas pour chaque valeur d’une variable
et les range dans une **famille**. Choisis la variable, puis décoche les cas inutiles.
Une valeur que personne ne porte n’est pas cochée : coche-la pour créer un cas vide.

```text
Famille Établissement
  ├── Cas A
  ├── Cas B
  └── Cas C (si observé ou choisi explicitement)
```

La famille range les cas : ce n’est pas un quatrième cas contenant tous les textes.
Les personnes ou les entretiens sans valeur ne vont dans aucun cas ; leur nombre est indiqué.

Avec une **variable de locuteur**, chaque cas réunit les paroles des locuteurs qui portent
la valeur. Une même personne peut donc contribuer à A dans un entretien, puis à B dans un autre.
Avec une **variable d’entretien**, chaque cas réunit les entretiens entiers qui portent la valeur.

### Compléter ou dégrouper une famille

Le bouton **…** d’une famille propose :

- **Ajouter les cas manquants** : crée un cas pour une valeur ajoutée depuis à la variable.
  Une nouvelle valeur ne crée jamais de cas toute seule ;
- **Attributs de la famille** : voir la partie suivante ;
- **Dégrouper, garder les cas…** : seul le rangement disparaît. Les cas gardent leur nom,
  leur mémo et leurs passages. Il faut d’abord retirer les attributs calculés de la famille.

Renommer une variable ou une valeur ne renomme pas les cas. Une variable ou une valeur
utilisée par un cas ne peut pas être supprimée, même après avoir dégroupé la famille.

## 2. Attributs : à remplir ou calculés

Un attribut décrit un cas. Il y en a deux sortes :

- ceux que tu **remplis toi-même**, par exemple une étape de suivi ;
- ceux qui sont **calculés** : SonalPi reprend la valeur d’une variable des entretiens
  et la tient à jour.

### Ajouter un attribut à un cas

Dans la fiche, clique sur **Ajouter un attribut** et choisis-le dans la liste.
Les attributs **à remplir vous-même** demandent une valeur ; ceux **repris des entretiens**
affichent la valeur trouvée avant l’ajout. Une valeur se modifie ensuite directement
dans la fiche. Clique sur une valeur calculée pour voir d’où elle vient ou retirer l’attribut.

### Gérer les attributs du corpus

**Gérer les attributs du corpus**, en bas de la liste des cas, ouvre une fenêtre qui
fonctionne comme celle des variables : la liste à gauche, l’attribut choisi à droite.
Chaque changement est enregistré aussitôt.

- **+ Ajouter** crée un attribut, dont tu saisis le nom à droite.
- Sans modalité, l’attribut se remplit en **texte libre**. Ajoute des **modalités** pour
  proposer une liste de choix ; tu peux en coller plusieurs, une par ligne. Si des cas ont
  déjà une valeur écrite librement, vide-la d’abord.
- **Public** ou **Privé** règle sa présence dans les exports.
- **Où est-il utilisé ?** cite les familles et les cas concernés. Clique sur un cas pour l’ouvrir.

Coche plusieurs attributs pour les rendre publics ou privés, ou les supprimer ensemble.
Un attribut ou une modalité encore utilisé ne peut pas être supprimé.

### Calculer un attribut pour toute une famille

Dans le bouton **…** de la famille, choisis **Attributs de la famille**. Sélectionne à gauche
une variable **à reprendre des entretiens** : la valeur trouvée dans chaque cas s’affiche.
Clique ensuite sur **Ajouter à la famille**. Si un attribut porte déjà ce nom, il est réutilisé.

Exemple : les locuteurs portent les variables **Établissement** et
**Taille de l’établissement**. Tu crées les cas A, B et C depuis Établissement,
puis tu reprends Taille comme attribut. Les deux variables doivent décrire la même chose :
des locuteurs, ou des entretiens.

SonalPi vérifie les valeurs dans tous les entretiens concernés :

- aucune valeur : l’attribut reste vide ;
- une seule valeur, même si elle manque à certains endroits : elle est affichée, avec une remarque ;
- plusieurs valeurs différentes dans un même cas, ou un entretien illisible : l’attribut reste
  vide, et avec lui celui de **tous les cas de la famille**, jusqu’à la correction.

Avoir une taille différente pour A et B est normal : le problème est d’avoir plusieurs
tailles pour le même établissement. Après correction, **Actualiser** recalcule les valeurs.

**Les passages ajoutés à la main ne changent pas les attributs calculés.**
Une variable privée propose un attribut privé. Vérifie malgré tout les noms de cas
et de familles : ils peuvent eux-mêmes révéler une information sensible.

## 3. Export vers QualCoder

Depuis **Organiser et exporter → Exporter le corpus**, choisis les entretiens,
**Projet QualCoder (.qda)** et les cas à inclure dans le panneau de gauche.
Vérifie le récapitulatif à droite, puis lance l’export et choisis sa destination.
Le dossier produit s’ouvre comme un projet
QualCoder et contient les transcriptions complètes, les passages des cas et les
attributs disponibles. Les passages ajoutés à la main sont exportés aussi.

Les cas ne se mettent plus à jour dans QualCoder : le projet
reçoit une photographie de leur contenu au moment de l’export. Les familles sont
conservées comme organisation de cas ; les noms et mémos sont visibles. Cette première
version utilise le texte source : la pseudonymisation et le rapport détaillé des pertes
restent à valider avant de partager un projet. L’audio et sa synchronisation sont
différés.

## Pour aller plus loin

- [Vue Corpus : personnes et données](vue-corpus.md)
- [Travail en corpus distant](corpus-distant.md)
- [Documentation technique des cas](../dev/organiser/cas.md)
