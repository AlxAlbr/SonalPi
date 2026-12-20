# Pseudonymisation au niveau corpus

Le niveau corpus partage des définitions, inventorie leurs usages et coordonne
les opérations qui peuvent toucher plusieurs entretiens.

## Règles partagées

Une règle vit dans `corpus.crp.reglesAnon` :

```ts
interface RegleAnon {
  id: string
  entite: string[]
  pseudos: string[]
  categorie?: string
}
```

L’identifiant est l’autorité qui rattache une annotation à la règle. Les alias et
pseudonymes servent à la détection et à l’affichage, mais ne remplacent pas cette
identité.

Une règle ne possède pas d’état « actif ». Une définition remise en chantier
devient un brouillon local dans un entretien ; elle ne reste pas une règle corpus
mise en veille.

## Scan du corpus

`scannerCorpus` lit les règles et les entretiens pour produire, par règle et par
entretien, les compteurs suivants :

| Compteur | Sens |
|---|---|
| `anon` | Correspondances couvertes par une décision visible d’anonymisation. |
| `exc` | Correspondances couvertes par une exception visible. |
| `non` | Correspondances sans décision, affichées « À anonymiser ». |
| `incl` | Décisions présentes mais masquées par une décision englobante. |

Le scan est une requête. Il ne pose aucune annotation et n’écrit aucun compteur
dans les fichiers. Le détail porte une empreinte du texte, des annotations et de
la définition afin de refuser l’application d’un choix devenu périmé.

Après une synchronisation sans changement, le panneau conserve les compteurs
à jour et les choix en cours. Un changement du miroir invalide le scan ; le
bouton **Actualiser** force aussi sa lecture. Ce mécanisme ne remplace pas
le bilan sur les données publiées avant une modification de règle.

L’application en lot depuis le corpus écrit chaque entretien séparément. Les
poses, retraits, ajouts d’exception et retraits d’exception sont explicites ; une
liste vide ne signifie jamais « appliquer partout ».

Pour une règle à deux variantes, une pose peut préciser sa variante
(`plages[].pseudo`) et `variantes[]` change celle d’un passage déjà pseudonymisé
par la règle. Sans précision, la première variante est posée. Le moteur refuse
une variante qui n’appartient plus à la règle.

## Bilans, confirmations et suivi

`messagesPseudonymisation.ts` formule les effectifs et les états à partir des données de l’opération, pas des compteurs du tableau. `BilanRegleAnon.vue` présente les obstacles, les conséquences communes et les passages. Les commandes et les conditions du consentement restent propres à chaque opération. Les erreurs techniques ne sont pas recopiées dans la fenêtre.

La fenêtre prépare le bilan à l’ouverture quand la demande est complète et autorisée. Un changement de nom annule le bilan et l’accord ; **Voir les changements** demande une nouvelle lecture. Une préparation n’applique rien. La confirmation consomme le jeton et le service revalide les données. Un refus local `bilan-perime` du renommage est distinct d’une interruption après envoi.

#### Lectures des bilans partagés

La suppression, la dissociation, le renommage, les retraits de variante ou d’alias et l’aperçu d’import partagent en mémoire les textes d’un inventaire complet. À froid, une copie du miroir n’est utilisée qu’après [vérification de ses octets et de la version publiée](../locuteurs/fournisseurs.md). Dans le doute, le texte est téléchargé sans écraser la copie de travail. Chaque demande recalcule son bilan et son accord reste indépendant.

- GitLab (`gitlab/bilanGitLab.ts`) : résoudre la branche. Au même commit, reprendre les textes du contexte. Sinon, relire `corpus.crp` et comparer les identifiants de contenu des entretiens dans l’arbre de ce commit. Une version absente impose de relire le fichier.
- Nextcloud (`distant/bilanAnonWebDAV.ts`) : conserver les deux lectures de `corpus.crp` encadrant le bilan. Entre les deux, interroger le dossier `entretiens` une fois. Réutiliser un texte de la connexion uniquement si le serveur confirme le droit de lecture et le même ETag fort, sans ambiguïté ni taille contradictoire.

Sans inventaire exploitable, le bilan revient aux lectures individuelles. Un échec de lecture n’est pas compensé par un ancien texte. La liste des membres, les limites de volume et les contrôles de disponibilité restent applicables. Les reprises continuent à relire les sources. Sur WebDAV, le [renommage, la dissociation, la suppression et le retrait de variante](fournisseurs.md#webdav) peuvent réutiliser les seuls textes publiés hors cible après vérifications supplémentaires, à la préparation et au contrôle final. Un inventaire incomplet n’autorise jamais le retrait d’une règle ou d’une variante.

**Vérifier l’état** ne répète pas l’écriture. **Voir la suite** demande un bilan des changements restants avant un nouvel accord. Une copie incomplète après enregistrement en ligne exige une actualisation ou une réouverture, jamais un deuxième envoi. Un suivi introuvable n’est pas un succès. Pour l’import WebDAV, la commande de reprise avec accord explicite contrôle les versions avant de terminer les fichiers restants.

## Vue d’ensemble des opérations

| Opération | Lit les entretiens | Modifie les décisions | Modifie la règle |
|---|---:|---:|---:|
| Créer ou importer une règle | non | non | oui |
| Appliquer une règle | cibles | oui | non |
| Ajouter une variante ou un alias | non | non | oui |
| Renommer une variante | tous | choix liés à l’ancien pseudo | oui |
| Retirer une variante | tous | replie les choix liés vers la variante conservée | oui |
| Retirer un alias | tous | détache ou retire les choix liés posés sur cet alias | oui |
| Dissocier une règle | tous | retire uniquement les liens `regle` | supprime la règle |
| Supprimer partout | tous | retire les décisions liées | supprime la règle |

Une opération globale commence par un inventaire frais. Les copies utilisées pour
préparer l’écriture restent privées au main ; le renderer reçoit un bilan, jamais
une autorité modifiable.

## Créer ou importer une règle

La création valide la définition, refuse les collisions d’alias et écrit le seul
`corpus.crp`. Elle ne recherche ni ne pose automatiquement les correspondances.

L’import de règles applique la même séparation : il ajoute ou complète les
définitions, mais ne renomme aucun usage existant. Les identifiants étrangers ne
servent pas à réattribuer une annotation locale.

L’import ciblé de correspondances peut créer des définitions et mettre à jour les
locuteurs explicitement sélectionnés. Il ne pose, ne retire et ne réaffecte aucune
décision textuelle. Une collision entre portée locale et portée corpus exige une
résolution explicite avant l’import.

## Ajouter ou retirer une variante

### Ajouter une variante

L’ajout reçoit la définition complète attendue et le nouveau pseudonyme. Il relit
la règle avant écriture et refuse une définition périmée, un doublon ou une
troisième variante.

Seul `corpus.crp` change. Les annotations, exceptions, brouillons, définitions
locales, locuteurs et personnes restent intacts. L’ajout ne choisit jamais cette
nouvelle variante pour des occurrences existantes.

### Retirer une variante

Le retrait n’est pas un simple changement de tableau. Il exige un bilan global et
un remplacement explicite par la variante qui reste déclarée.

Seules les annotations :

- de type `anon` ;
- explicitement liées à la règle ;
- portant la variante retirée ;

voient leur `pseudo` remplacé. Leur état, leur plage et leur identité restent
inchangés. Les exceptions et décisions incluses sont donc repliées elles aussi si
elles mémorisent cette variante.

Les décisions indépendantes, les choix historiques différents et les mémoires
locales ne sont pas rattachés implicitement.

### Ajouter un alias

L’ajout d’alias suit le même chemin que l’ajout de variante
(`DemandeAjoutVarianteAnon` avec `alias` au lieu de `pseudo`), pour les trois
fournisseurs. Il refuse un alias déjà porté par une autre règle et une règle à
deux variantes. Seul `corpus.crp` change : les occurrences du nouvel alias
apparaissent « À anonymiser ».

### Retirer un alias

Le retrait exige un bilan et un choix pour les décisions liées à la règle dont
le texte est exactement cet alias :

- `conserver` : elles perdent leur lien `regle` et une définition locale
  `[alias] → pseudo` est ajoutée à l’entretien. Une définition locale différente
  ou un brouillon sur ce nom est un obstacle ;
- `retirer` : elles sont supprimées et le texte redevient visible.

Une règle garde toujours au moins un alias. Le moteur pur est dans
`src/shared/corpus/retraitAliasAnon.ts` ; le service local dans
`src/main/retraitsAliasAnon.ts`. Sur GitLab et WebDAV,
`src/main/retraitAliasDistant.ts` recalcule le retrait sur les fichiers
publiés et refuse toute modification depuis le bilan ; tous les entretiens
du corpus doivent être disponibles pour l’engager. Sur [WebDAV](fournisseurs.md#webdav),
les versions publiées vérifiées peuvent éviter des téléchargements, sans réduire
ce contrôle. Avant le retrait dans le catalogue, un nouvel inventaire vérifie
qu’aucun passage n’utilise encore cet alias. Après interruption, les entretiens
déjà traités restent acquis ; un nouvel usage ne rejoint pas la sélection initiale.

## Renommer une variante

Le renommage remplace une variante déclarée et les décisions d’anonymisation
liées qui utilisent réellement l’ancien pseudo. Les exceptions conservent leur
état et leur pseudo mémorisé ; elles ne sont pas transformées en décision visible.

Un pseudo identique dans une autre règle produit un avertissement de collision,
mais jamais une fusion. Un changement de casse reste une modification explicite.
Retrait, permutation et renommage sont des intentions distinctes.

Le moteur pur est dans `src/shared/corpus/renommageAnon.ts`.

## Dissocier une règle

La dissociation transforme une portée corpus en portées locales :

1. inventaire de tous les liens explicites vers la règle ;
2. ajout d’une `DefinitionAnonLocale` complète dans chaque entretien concerné ;
3. retrait du champ `regle` des annotations liées ;
4. vérification de l’absence de référence restante ;
5. retrait de la règle du corpus.

Les pseudos choisis, exceptions, décisions incluses, plages et identifiants sont
conservés. Les alias, variantes inutilisées et catégorie de la règle deviennent
la mémoire locale déclarée.

Une définition locale, un brouillon ou une décision indépendante recouvrante est
un obstacle. Le moteur ne fusionne pas ces données et ne choisit pas laquelle
doit gagner.

Une règle sans usage est simplement retirée. Aucun entretien ne reçoit alors une
définition locale arbitraire.

Le moteur pur est dans `src/shared/corpus/dissociationAnon.ts`.

## Supprimer une règle partout

La suppression globale est destructive et distincte de la dissociation :

1. seules les annotations `type:'anon'` dont `regle` correspond sont attribuées à
   la règle ;
2. ces décisions, exceptions et décisions incluses sont retirées ;
3. la règle est retirée après preuve qu’aucun lien ne subsiste.

Le texte original n’est pas modifié : retirer une décision le rend simplement
visible. Une décision indépendante auparavant masquée peut également redevenir
visible ; le bilan le signale.

Les définitions locales, brouillons, locuteurs, personnes et annotations d’autres
règles restent intacts. Un pseudo semblable ne suffit jamais à attribuer une
décision à la règle supprimée.

Le moteur pur est dans `src/shared/corpus/suppressionAnon.ts`.

## Obstacles communs

Les opérations globales refusent notamment :

- une source absente ou dans un format non pris en charge ;
- une plage ou une annotation incohérente ;
- des identifiants d’annotation ambigus ;
- une définition modifiée depuis l’aperçu ;
- une mémoire locale invalide ;
- une collision de portée qui demanderait une fusion implicite ;
- une opération globale incompatible déjà engagée.

Le refus intervient avant la préparation des écritures lorsque la preuve complète
ne peut pas être établie.

## Barrières temporaires

Sur les fournisseurs distants, certaines opérations publient temporairement une
barrière dans `corpus.crp` :

- `dissociationAnon` ;
- `suppressionAnon` ;
- `retraitVarianteAnon`.

La définition reste présente pendant le traitement des entretiens. Les chemins
d’écriture coopérants refusent alors de réintroduire un ancien lien ou un ancien
choix. La barrière et la définition ne sont retirées qu’après le contrôle final.

Ces champs protègent les versions actuelles de l’application ; ils ne fournissent
pas une isolation universelle contre une écriture directe ou un ancien client.

## Carte du code et tests

| Sujet | Code principal | Tests principaux |
|---|---|---|
| Validation des définitions | `definitionsAnon.ts`, `reglesAnon.ts` | `test/definitionsAnon.test.ts`, `test/variantesAnon.test.ts` |
| Scan et application | `scanAnon.ts`, `applicationMasse.ts` | `test/scanAnon.test.ts`, `test/lotAnon.test.ts` |
| Renommage | `renommageAnon.ts` | `test/renommageAnon.test.ts` |
| Retrait de variante | `retraitVarianteAnon.ts` | `test/retraitVarianteAnon.test.ts` |
| Dissociation | `dissociationAnon.ts` | `test/dissociationAnon.test.ts` |
| Suppression globale | `suppressionAnon.ts` | `test/suppressionAnon.test.ts` |
| Correspondances | `tablesCorrespondance.ts`, `importCorrespondancesEntretiens.ts` | `test/importCorrespondancesEntretiens.test.ts` |

Les protocoles de publication et de reprise sont décrits dans
[fournisseurs.md](fournisseurs.md).
