import { Schema, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { CorpusFichier, EntretienFichier } from '../../shared/format'
import type { ParticipationLocuteur } from '../../shared/locuteurs'
import { projeterPortionsAnon } from '../../shared/entretien/anon/projectionTexte'

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'inline*', attrs: { loc: { default: null } } },
    text: { group: 'inline' },
    hardBreak: { group: 'inline', inline: true },
  },
})

const texteEntre = (doc: ProseMirrorNode, from: number, to: number): string =>
  doc.textBetween(from, to, ' ', '\n')

export type ModeTextePassage = 'pseudonymise' | 'original'

export type EtatResolutionPassage =
  | 'disponible'
  | 'repere-orphelin'
  | 'repere-introuvable'
  | 'entretien-hors-corpus'
  | 'source-indisponible'
  | 'source-invalide'

export type SourcePassageChargee<T = EntretienFichier> =
  | { ok: true; data: T }
  | { ok: false; raison: string; invalide?: boolean }

export type SourcePassagePreparee<T = EntretienFichier> =
  | { ok: true; data: T; doc: ProseMirrorNode }
  | { ok: false; raison: string; invalide?: boolean }

export interface SourcePassageReference {
  entretienId: string
  repereId: string
}

export interface PassageReferenceResolu {
  etat: EtatResolutionPassage
  titreEntretien: string
  texte: string | null
  locuteurs: string[]
  from: number | null
  to: number | null
  diagnostic: string | null
}

export function diagnosticPassage(
  etat: Exclude<EtatResolutionPassage, 'disponible'>,
): string {
  if (etat === 'repere-orphelin') return "Le texte couvert par ce passage n'est plus disponible."
  if (etat === 'repere-introuvable') return "Le repère de ce passage n'existe plus dans l'entretien."
  if (etat === 'entretien-hors-corpus') return "L'entretien ne fait plus partie du corpus."
  if (etat === 'source-indisponible') return 'La source est momentanément indisponible.'
  return 'La source ou la plage du passage est invalide.'
}

/** Extrait un passage selon les mêmes décisions visibles que les exports. */
export function textePassage(
  doc: ProseMirrorNode,
  data: Pick<EntretienFichier, 'annotations'>,
  from: number,
  to: number,
  mode: ModeTextePassage,
): string {
  if (mode === 'original') return texteEntre(doc, from, to)
  const portions = projeterPortionsAnon(data.annotations, { from, to })
  const emises = new Set<object>()
  const morceaux: string[] = []
  let pseudoPrecedent = false
  for (const portion of portions) {
    const annotation = portion.annotation
    const pseudo = annotation?.etat === 'exception' ? '' : annotation?.pseudo?.trim() ?? ''
    if (!annotation || !pseudo) {
      const texte = texteEntre(doc, portion.from, portion.to)
      morceaux.push(texte)
      if (texte) pseudoPrecedent = false
      continue
    }
    if (emises.has(annotation)) continue
    if (pseudoPrecedent) morceaux.push(' / ')
    morceaux.push(pseudo)
    emises.add(annotation)
    pseudoPrecedent = true
  }
  return morceaux.join('')
}

type ParticipationLibelle = Pick<ParticipationLocuteur, 'index' | 'nom' | 'pseudo' | 'pseudoEtat'>

/** Liste les locuteurs d'une plage selon le même mode de confidentialité que son texte. */
export function locuteursPassage(
  doc: ProseMirrorNode,
  participations: readonly ParticipationLibelle[],
  from: number,
  to: number,
  mode: ModeTextePassage,
): string[] {
  const indexes = new Set<number>()
  doc.nodesBetween(from, to, (node) => {
    if (node.type.name === 'paragraph' && typeof node.attrs.loc === 'number') {
      indexes.add(node.attrs.loc)
    }
  })
  return [...indexes].map((index) => {
    const locuteur = participations.find((candidat) => candidat.index === index)
    if (!locuteur) return `loc ${index}`
    if (mode === 'pseudonymise' && locuteur.pseudoEtat !== 'refuse' && locuteur.pseudo?.trim()) {
      return locuteur.pseudo.trim()
    }
    return locuteur.nom
  })
}

/** Montre un passage pas encore enregistré comme il apparaîtra une fois ajouté. */
export function apercevoirPassage(
  source: EntretienFichier | null,
  { from, to }: { from: number; to: number },
  mode: ModeTextePassage,
): { texte: string; locuteurs: string[] } | null {
  const preparee = source && preparerSourcesPassages(new Map([['', { ok: true as const, data: source }]])).get('')
  if (!preparee?.ok || to > preparee.doc.content.size) return null
  return {
    texte: textePassage(preparee.doc, preparee.data, from, to, mode),
    locuteurs: locuteursPassage(preparee.doc, preparee.data.participations, from, to, mode),
  }
}

/** Parse chaque transcription chargée une seule fois pour toutes ses références. */
export function preparerSourcesPassages<T extends { corpsTexte: unknown }>(
  sources: Map<string, SourcePassageChargee<T>>,
): Map<string, SourcePassagePreparee<T>> {
  const resultat = new Map<string, SourcePassagePreparee<T>>()
  for (const [id, source] of sources) {
    if (!source.ok) {
      resultat.set(id, source)
      continue
    }
    try {
      resultat.set(id, { ok: true, data: source.data, doc: schema.nodeFromJSON(source.data.corpsTexte) })
    } catch {
      resultat.set(id, { ok: false, raison: 'Transcription invalide.', invalide: true })
    }
  }
  return resultat
}

/** Résout une référence de passage sans modifier sa source ni son repère. */
export function resoudrePassageReference<T extends Pick<EntretienFichier, 'annotations' | 'reperesPassages'>>(
  corpus: Pick<CorpusFichier, 'membership'>,
  reference: SourcePassageReference,
  sources: Map<string, SourcePassagePreparee<T>>,
  mode: ModeTextePassage,
  participationsPour: (data: T) => readonly ParticipationLibelle[],
): PassageReferenceResolu {
  const titreEntretien = corpus.membership[reference.entretienId]?.titre ?? reference.entretienId
  const echec = (
    etat: Exclude<EtatResolutionPassage, 'disponible'>,
  ): PassageReferenceResolu => ({
    etat,
    titreEntretien,
    texte: null,
    locuteurs: [],
    from: null,
    to: null,
    diagnostic: diagnosticPassage(etat),
  })
  if (!corpus.membership[reference.entretienId]) return echec('entretien-hors-corpus')
  const source = sources.get(reference.entretienId)
  if (!source?.ok) return echec(source?.invalide ? 'source-invalide' : 'source-indisponible')
  const repere = (source.data.reperesPassages ?? [])
    .find((candidat) => candidat.id === reference.repereId)
  if (!repere) return echec('repere-introuvable')
  if (repere.from >= repere.to) return echec('repere-orphelin')
  if (repere.from < 0 || repere.to > source.doc.content.size) return echec('source-invalide')
  return {
    etat: 'disponible',
    titreEntretien,
    texte: textePassage(source.doc, source.data, repere.from, repere.to, mode),
    locuteurs: locuteursPassage(source.doc, participationsPour(source.data), repere.from, repere.to, mode),
    from: repere.from,
    to: repere.to,
    diagnostic: null,
  }
}
