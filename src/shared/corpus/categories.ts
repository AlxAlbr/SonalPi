import type { Categorie, CorpusFichier, PatchCategorie } from '../format'

/**
 *  Codebook (thèmes) de l'agrégat Corpus. Fonctions PURES (aucune I/O, aucun
 *  electron), séparées de leur STOCKAGE (`main/corpusStore.ts`).
 *  Les transforms mutent le `CorpusFichier` qu'on leur passe (objet fraîchement
 *  lu, possédé par l'appelant) et renvoient l'id créé.
 */

// ── Codebook (thèmes) ───────────────────────────────────────────────────────

/** Lit la convention SonalPi1 `nom//description`. */
export function scinderNomDescriptionTheme(valeur: string): { nom: string; description?: string } {
  const position = valeur.indexOf('//')
  if (position < 0) return { nom: valeur.trim() }
  const nom = valeur.slice(0, position).trim()
  const description = valeur.slice(position + 2).trim()
  return { nom, ...(description ? { description } : {}) }
}

/** Recompose le libellé attendu par SonalPi1. */
export function nomThemePourSonal(categorie: Pick<Categorie, 'nom' | 'description'>): string {
  const ancien = scinderNomDescriptionTheme(categorie.nom)
  const description = categorie.description?.trim() || ancien.description
  return description ? `${ancien.nom}//${description}` : ancien.nom
}

/** Normalise en mémoire les corpus créés avant le champ `description`. */
export function normaliserDescriptionsThemes(codebook: Record<string, Categorie> | null | undefined): void {
  if (!codebook) return
  for (const categorie of Object.values(codebook)) {
    const ancien = scinderNomDescriptionTheme(categorie.nom)
    categorie.nom = ancien.nom
    const description = categorie.description?.trim() || ancien.description
    if (description) categorie.description = description
    else delete categorie.description
  }
}

/** Prochain code d'EXPORT libre `cat_NNN` ;
 *  simple attribut de lisibilité à l'export (PAS l'identité — c'est un id
 *  opaque injecté), jamais réutilisé (un code retiré n'est pas repris tant que
 *  le max est au-dessus). Un compteur suffit ici : une collision de codeExport
 *  à la fusion est bénigne (affichage seul), contrairement à une collision
 *  d'id. */
export function prochainCodeCategorie(codebook: Record<string, Categorie>): string {
  let max = 0
  for (const c of Object.values(codebook)) {
    const m = c.codeExport.match(/cat_(\d+)/)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return 'cat_' + String(max + 1).padStart(3, '0')
}

/** Ajoute une catégorie ; id OPAQUE injecté (`genId('cat')` côté store,
 *  unique par construction, donc sûr en création offline divergente), codeExport
 *  séquentiel pour la lisibilité à l'export, ordre en fin. `parent` = racine
 *  par défaut, ou l'id d'un thème pour un sous-thème. Renvoie l'id. */
export function ajouterCategorie(
  corpus: CorpusFichier,
  nom: string,
  parent: string | null = null,
  genId: () => string,
): string {
  const id = genId()
  const codeExport = prochainCodeCategorie(corpus.codebook)
  const ordre = Object.values(corpus.codebook).reduce((m, c) => Math.max(m, c.ordre), -1) + 1
  const libelle = scinderNomDescriptionTheme(nom)
  corpus.codebook[id] = { id, ...libelle, ordre, parent, actif: true, codeExport }
  return id
}

/** Renommer / recolorer / (dés)activer : édite la DÉFINITION.
 *  Les entretiens référencent par id → aucun n'est touché (le cœur de l'archi
 *  par-référence). */
export function modifierCategorie(corpus: CorpusFichier, id: string, patch: PatchCategorie): void {
  if (!corpus.codebook[id]) return
  const normalise: PatchCategorie = { ...patch }
  if (typeof patch.nom === 'string') {
    const libelle = scinderNomDescriptionTheme(patch.nom)
    normalise.nom = libelle.nom
    if (libelle.description !== undefined && patch.description === undefined) {
      normalise.description = libelle.description
    }
  }
  if (typeof normalise.description === 'string') {
    normalise.description = normalise.description.trim() || undefined
  }
  corpus.codebook[id] = { ...corpus.codebook[id], ...normalise }
}

/** Réordonne DANS LA FRATRIE (mêmes `parent`).
 *  Échange l'`ordre` avec le voisin frère (sens = -1 haut / +1 bas ; borné aux
 *  extrémités de la fratrie). */
export function deplacerCategorie(corpus: CorpusFichier, id: string, sens: -1 | 1): void {
  const cat = corpus.codebook[id]
  if (!cat) return
  const fratrie = Object.values(corpus.codebook)
    .filter((c) => c.parent === cat.parent)
    .sort((a, b) => a.ordre - b.ordre)
  const i = fratrie.findIndex((c) => c.id === id)
  const j = i + sens
  if (i >= 0 && j >= 0 && j < fratrie.length) {
    const o = fratrie[i].ordre
    fratrie[i].ordre = fratrie[j].ordre
    fratrie[j].ordre = o
  }
}

/** Change le PARENT d'une catégorie dans l'arbre du codebook (`null` = racine).
 *  Refus silencieux si la cible est la catégorie elle-même ou un de ses
 *  descendants : une branche ne peut pas devenir son propre ancêtre. La catégorie
 *  arrive en fin de sa nouvelle fratrie ; ses enfants restent accrochés à elle,
 *  et les codages suivent sans bouger (référence par id). */
export function migrerCategorie(
  corpus: CorpusFichier,
  id: string,
  nouveauParent: string | null,
): void {
  const cat = corpus.codebook[id]
  if (!cat) return
  if (nouveauParent != null) {
    const cible = corpus.codebook[nouveauParent]
    if (!cible || nouveauParent === id) return
    let p = cible.parent
    while (p != null) {
      if (p === id) return // descendant de la catégorie migrée
      p = corpus.codebook[p]?.parent ?? null
    }
  }
  cat.parent = nouveauParent
  cat.ordre = Object.values(corpus.codebook).reduce((m, c) => Math.max(m, c.ordre), -1) + 1
}

/** Parmi ces thèmes, ceux qui n'ont aucun ancêtre dans la liste :
 *  déplacer ceux-là suffit, leurs sous-thèmes les suivent. */
export function sommetsThemes(themes: readonly ThemeArbre[], ids: readonly string[]): string[] {
  const parents = new Map(themes.map((theme) => [theme.id, theme.parent]))
  const choisis = new Set(ids)
  return ids.filter((id) => {
    for (let p = parents.get(id); p != null; p = parents.get(p)) if (choisis.has(p)) return false
    return true
  })
}

/** Retire une catégorie du codebook, et PROMEUT ses enfants au parent du supprimé ;
 *  pas d'orphelins. La POLITIQUE refus-si-utilisée est décidée par
 *  l'orchestration. */
export function retirerCategorie(corpus: CorpusFichier, id: string): void {
  const parent = corpus.codebook[id]?.parent ?? null
  for (const c of Object.values(corpus.codebook)) if (c.parent === id) c.parent = parent
  delete corpus.codebook[id]
}

// ── Hiérarchie des thèmes (`parent` = modèle ; `rang` SonalPi1 = profondeur dérivée à l'export, reconstruite à l'import) ──

/** Reconstruit `parent` depuis la séquence de profondeurs `rang`.
 *  À l'import, SonalPi1 ne stocke que la profondeur : le parent d'un nœud à la
 *  profondeur d = le dernier nœud rencontré à d-1 ; Gère N niveaux ; profondeur
 *  sans parent → racine. */
export function parentsDepuisRangs(sequence: { id: string; rang: number }[]): Record<string, string | null> {
  const parent: Record<string, string | null> = {}
  const dernierParProfondeur: string[] = [] // index = profondeur → id du dernier vu
  for (const { id, rang } of sequence) {
    parent[id] = rang > 0 ? (dernierParProfondeur[rang - 1] ?? null) : null
    dernierParProfondeur[rang] = id
    dernierParProfondeur.length = rang + 1 // une nouvelle branche oublie les profondeurs plus bas
  }
  return parent
}

/** Un nœud du codebook en pré-ordre, avec sa profondeur et sa position de fratrie. */
export interface NoeudTheme {
  cat: Categorie
  profondeur: number
  premier: boolean // 1er de sa fratrie (▲ désactivé)
  dernier: boolean // dernier de sa fratrie (▼ désactivé)
  /** A-t-il au moins un enfant direct ? (affiche/masque l'icône de repli.) */
  aEnfants: boolean
}

/** Aplatit le codebook en **pré-ordre** (parent puis ses enfants, récursif ;
 *  fratrie triée par `ordre`). Sert à l'affichage indenté ET à l'export : chaque
 *  enfant suit son parent → la séquence des `rang`=profondeur se relit sans perte.
 *  Un parent inexistant (donnée importée partielle) → traité comme racine. */
export function ordreThemes(codebook: Record<string, Categorie>): NoeudTheme[] {
  const parentEffectif = (c: Categorie): string | null =>
    c.parent != null && codebook[c.parent] != null ? c.parent : null
  const enfants = (parent: string | null) =>
    Object.values(codebook)
      .filter((c) => parentEffectif(c) === parent)
      .sort((a, b) => a.ordre - b.ordre)
  const out: NoeudTheme[] = []
  const visiter = (parent: string | null, profondeur: number) => {
    const fratrie = enfants(parent)
    fratrie.forEach((cat, i) => {
      out.push({
        cat,
        profondeur,
        premier: i === 0,
        dernier: i === fratrie.length - 1,
        aEnfants: enfants(cat.id).length > 0,
      })
      visiter(cat.id, profondeur + 1)
    })
  }
  visiter(null, 0)
  return out
}

/** Filtrage d'AFFICHAGE pour le repli des sous-thèmes (état de Vue) ;
 *  jamais persisté : à partir du pré-ordre complet, retire les DESCENDANTS des
 *  catégories repliées (la catégorie repliée elle-même reste visible). La pile
 *  `profondeurReplie` suffit dans un pré-ordre : tant qu'un nœud est plus profond
 *  que la dernière catégorie repliée rencontrée, il est masqué ; à la sortie du
 *  sous-arbre (profondeur ≤), on re-évalue. Ne touche pas au modèle. */
export function visiblesThemes(arbre: NoeudTheme[], replies: ReadonlySet<string>): NoeudTheme[] {
  const out: NoeudTheme[] = []
  let profondeurReplie = -1
  for (const n of arbre) {
    if (profondeurReplie >= 0 && n.profondeur > profondeurReplie) continue
    profondeurReplie = -1
    out.push(n)
    if (n.aEnfants && replies.has(n.cat.id)) profondeurReplie = n.profondeur
  }
  return out
}

// ── Cases à cocher d'une liste de thèmes ────────────────────────────────────

type ThemeArbre = Pick<Categorie, 'id' | 'parent'>

/** Le thème et tous ses sous-thèmes, à toute profondeur. */
export function brancheTheme(themes: readonly ThemeArbre[], id: string): string[] {
  const ids = [id]
  for (let i = 0; i < ids.length; i++) {
    for (const theme of themes) {
      if (theme.parent === ids[i] && !ids.includes(theme.id)) ids.push(theme.id)
    }
  }
  return ids
}

/** État de la case d'un thème : une branche cochée en partie s'affiche avec un tiret. */
export function etatCocheTheme(themes: readonly ThemeArbre[], choisis: readonly string[], id: string): 'coche' | 'partiel' | 'vide' {
  const ids = brancheTheme(themes, id)
  const cochees = ids.filter((item) => choisis.includes(item)).length
  return cochees === 0 ? 'vide' : cochees === ids.length ? 'coche' : 'partiel'
}

/**
 *  Clic sur la case d'un thème : cocher coche aussi ses sous-thèmes, décocher les décoche aussi.
 *  Une branche cochée en partie se coche entièrement.
 */
export function basculerBrancheTheme(themes: readonly ThemeArbre[], choisis: readonly string[], id: string): string[] {
  const ids = brancheTheme(themes, id)
  return etatCocheTheme(themes, choisis, id) === 'coche'
    ? choisis.filter((item) => !ids.includes(item))
    : [...choisis, ...ids.filter((item) => !choisis.includes(item))]
}
