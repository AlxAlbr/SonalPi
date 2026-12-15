import type { Locuteur, ReferenceParticipation } from '../locuteurs'
import type { Variable } from '../format'
import type { InventaireIdentitesLocuteurs } from './inventaireLocuteurs'
import type { LigneRepertoireLocuteurs } from './repertoireLocuteurs'
import { nomAfficheLocuteur } from './nomsLocuteurs'
import type { CommandeCorrectionLocuteurs } from './contratsLocuteurs'

export interface ApercuCorrectionLocuteurs {
  type: Extract<CommandeCorrectionLocuteurs, { type: 'renommerGlobal' | 'regrouperSelection' | 'dissocierSelection' | 'individualiserSelection' }>['type']
  attendu: string
  locuteurs: Locuteur[]
  participations: Array<ReferenceParticipation & { nom: string; entretienTitre: string }>
  conflits: Array<{ entretienId: string; titre: string }>
  differences: { pseudos: string[]; variables: string[] }
}

export const cleParticipationCorrection = (p: ReferenceParticipation): string => JSON.stringify([p.entretienId, p.participationId])

/** Vérifie la sélection contre un inventaire frais, sans préparer d'écriture. */
export function preparerApercuCorrectionLocuteurs(
  type: ApercuCorrectionLocuteurs['type'],
  selection: readonly LigneRepertoireLocuteurs[],
  inventaire: InventaireIdentitesLocuteurs,
  variables: readonly Variable[] = [],
): ApercuCorrectionLocuteurs {
  if (inventaire.indisponibles.length) throw new Error('Certains entretiens sont indisponibles. Rétablissez leur accès avant de corriger les locuteurs.')
  if (!selection.length || (type === 'regrouperSelection' ? selection.length < 2 : type === 'individualiserSelection' ? false : selection.length !== 1)) {
    throw new Error('Vérifiez le nombre de locuteurs sélectionnés.')
  }
  if (type === 'individualiserSelection') {
    for (const l of selection.filter((l) => l.locuteurId)) preparerApercuCorrectionLocuteurs('renommerGlobal', [l], inventaire)
    const lignes = selection.filter((l) => !l.locuteurId)
    if (!lignes.length) throw new Error('Aucune entrée sans identité dans cette sélection.')
    const participations = lignes.map((l) => {
      const r = l.participations[0]
      const p = r && inventaire.participations.find((p) => cleParticipationCorrection(p) === cleParticipationCorrection(r))
      if (l.participations.length !== 1 || !p || (p.locuteurRef && inventaire.locuteurs.some((i) => i.id === p.locuteurRef))
        || p.nom !== r.nom || p.entretienTitre !== r.entretienTitre || (p.nom.trim() || 'Locuteur sans nom') !== l.nom) throw new Error('La sélection a changé. Actualisez la liste.')
      if (!p.nom.trim()) throw new Error('Ouvrez cet entretien pour donner un nom au locuteur avant de le conserver séparément.')
      return { entretienId: p.entretienId, participationId: p.participationId, nom: p.nom, entretienTitre: p.entretienTitre }
    })
    if (new Set(participations.map(cleParticipationCorrection)).size !== participations.length) throw new Error('La sélection contient plusieurs fois la même voix.')
    return { type, attendu: JSON.stringify(inventaire), locuteurs: [], participations, conflits: [], differences: { pseudos: [], variables: [] } }
  }
  const ids = selection.map((ligne) => ligne.locuteurId)
  if (ids.some((id) => !id)) throw new Error('Conservez d’abord séparément les entrées sans identité avant de les corriger ensemble.')
  if (new Set(ids).size !== ids.length) throw new Error('La sélection contient plusieurs fois le même locuteur. Actualisez la liste.')
  const locuteurs = selection.map((ligne) => {
    const locuteur = inventaire.locuteurs.find((l) => l.id === ligne.locuteurId)
    const membres = inventaire.participations.filter((p) => p.locuteurRef === ligne.locuteurId)
    const signature = (participations: readonly (ReferenceParticipation & { nom: string; entretienTitre: string })[]) =>
      participations.map((p) => JSON.stringify([cleParticipationCorrection(p), p.nom, p.entretienTitre])).sort().join('\n')
    const nom = locuteur && nomAfficheLocuteur(locuteur.nom, membres)
    if (!locuteur || nom !== ligne.nom || signature(membres) !== signature(ligne.participations)) {
      throw new Error('Les locuteurs ou leurs entretiens ont changé. Actualisez la liste puis vérifiez votre sélection.')
    }
    return { ...locuteur, nom: nom! }
  })
  const membres = inventaire.participations.filter((p) => ids.includes(p.locuteurRef))
  const participations = membres.map((p) => ({ entretienId: p.entretienId, participationId: p.participationId, nom: p.nom, entretienTitre: p.entretienTitre }))
  if (type === 'dissocierSelection' && participations.length < 2) throw new Error('Ce locuteur intervient dans un seul entretien.')
  const conflits = type === 'regrouperSelection'
    ? [...new Set(participations.map((p) => p.entretienId))].flatMap((entretienId) => {
      const membres = participations.filter((p) => p.entretienId === entretienId)
      return membres.length > 1 ? [{ entretienId, titre: membres[0].entretienTitre }] : []
    }) : []
  // Les champs non renseignés ne sont pas des valeurs contradictoires.
  const pseudos = [...new Set(membres.filter((p) => p.pseudoEtat !== 'refuse').map((p) => p.pseudo?.trim()).filter((p): p is string => !!p))]
  const variablesDifferentes = variables.filter((v) => v.portee === 'participation'
    && new Set(membres.map((p) => p.valeursLoc[v.id]?.trim()).filter(Boolean)).size > 1).map((v) => v.lib)
  return { type, attendu: JSON.stringify(inventaire), locuteurs, participations, conflits,
    differences: { pseudos: pseudos.length > 1 ? pseudos : [], variables: variablesDifferentes } }
}
