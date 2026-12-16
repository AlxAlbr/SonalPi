import type { EntretienFichier, Variable } from '../../shared/format'
import type { Cas } from '../../shared/corpus/cas'
import type { Recueil } from '../../shared/corpus/recueils'
import { projeterCasDepuisSourcesPreparees } from './cas'
import { preparerSourcesPassages, resoudrePassageReference } from './passages'

export interface PassageAssocie {
  /** Ajout dans le cas, ou élément du recueil. */
  id: string
  repereId: string
  texte: string
  locuteurs: string[]
  /** Commentaire écrit dans le recueil ; toujours vide pour un cas. */
  commentaire: string
  from: number
}

/** Cas ou recueil qui reprend au moins un passage de l'entretien. */
export interface AssociationEntretien {
  id: string
  nom: string
  /** Ce qu'un cas réunit de lui-même dans l'entretien, sans passage choisi à la main. */
  automatique: string
  passages: PassageAssocie[]
  /** Passages dont le texte a disparu de l'entretien. */
  introuvables: string[]
}

interface ParametresAssociations {
  entretienId: string
  titre: string
  source: EntretienFichier
}

const enumerer = new Intl.ListFormat('fr', { type: 'conjunction' })

const parNom = (a: AssociationEntretien, b: AssociationEntretien) =>
  a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id)

function preparer({ entretienId, titre, source }: ParametresAssociations) {
  return {
    membership: { [entretienId]: { titre } } as Parameters<typeof resoudrePassageReference>[0]['membership'],
    sources: preparerSourcesPassages(new Map([[entretienId, { ok: true as const, data: source }]])),
  }
}

/** Cas qui contiennent tout ou partie de l'entretien, avec les passages ajoutés à la main. */
export function casDeLEntretien(
  params: ParametresAssociations & { cas: Record<string, Cas>; variables: Variable[] },
): AssociationEntretien[] {
  const { membership, sources } = preparer(params)
  const { participations } = params.source
  // Seules les personnes présentes dans l'entretien peuvent y réunir des paroles.
  const locuteurs = Object.fromEntries(participations.filter((p) => p.locuteurRef)
    .map((p) => [p.locuteurRef, { id: p.locuteurRef, nom: p.nom }])) as unknown as Parameters<typeof projeterCasDepuisSourcesPreparees>[0]['locuteurs']
  const variables = Object.fromEntries(params.variables.map((variable) => [variable.id, variable]))

  return Object.values(params.cas).flatMap((cas): AssociationEntretien[] => {
    const { passages } = projeterCasDepuisSourcesPreparees({ membership, locuteurs, variables }, {
      ...cas, rattachements: cas.rattachements.filter((r) => r.source.entretienId === params.entretienId),
    }, sources, 'original')
    if (!passages.length) return []

    const indexes = new Set<number>()
    let entier = false
    const ajouts: PassageAssocie[] = []
    const introuvables: string[] = []
    for (const { origine, etat, texte, locuteurs: noms, from } of passages) {
      if (origine.type === 'manuel') {
        if (etat !== 'disponible' || from === null) introuvables.push(origine.rattachementId)
        else ajouts.push({
          id: origine.rattachementId, repereId: origine.source.repereId,
          texte: texte ?? '', locuteurs: noms, commentaire: '', from,
        })
      } else if (origine.type === 'regle-entretien' || origine.participationIndex === null) entier = true
      else indexes.add(origine.participationIndex)
    }
    const noms = participations.filter((p) => indexes.has(p.index)).map((p) => p.nom)
    return [{
      id: cas.id, nom: cas.nom,
      automatique: entier ? 'Tout l’entretien' : noms.length ? `Toutes les paroles de ${enumerer.format(noms)}` : '',
      passages: ajouts, introuvables,
    }]
  }).sort(parNom)
}

/** Recueils qui citent l'entretien, avec leurs passages dans l'ordre du texte. */
export function recueilsDeLEntretien(
  params: ParametresAssociations & { recueils: Record<string, Recueil> },
): AssociationEntretien[] {
  const { membership, sources } = preparer(params)
  return Object.values(params.recueils).flatMap((recueil): AssociationEntretien[] => {
    const passages: PassageAssocie[] = []
    const introuvables: string[] = []
    for (const item of recueil.items) {
      if (item.type !== 'passage' || item.source.entretienId !== params.entretienId) continue
      const passage = resoudrePassageReference({ membership }, item.source, sources, 'original', (data) => data.participations)
      if (passage.etat !== 'disponible' || passage.from === null) introuvables.push(item.id)
      else passages.push({
        id: item.id, repereId: item.source.repereId, texte: passage.texte ?? '',
        locuteurs: passage.locuteurs, commentaire: item.commentaireEditorial.trim(), from: passage.from,
      })
    }
    if (!passages.length && !introuvables.length) return []
    passages.sort((a, b) => a.from - b.from)
    return [{ id: recueil.id, nom: recueil.nom, automatique: '', passages, introuvables }]
  }).sort(parNom)
}
