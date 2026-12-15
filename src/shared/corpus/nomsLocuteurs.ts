import type { Locuteur } from '../locuteurs'
import type { InventaireIdentitesLocuteurs, VueParticipationLocuteur } from './inventaireLocuteurs'

type NomParticipation = Pick<VueParticipationLocuteur, 'entretienId' | 'nom'>
type SourceNomParticipation = NomParticipation & Pick<VueParticipationLocuteur, 'locuteurRef' | 'associationRetiree'>

/** Le nom local suffit pour un seul entretien ; une identité partagée garde son nom commun. */
export function nomAfficheLocuteur(nomCommun: string, participations: readonly NomParticipation[], complet = true): string {
  const entretiens = new Set(participations.map((p) => p.entretienId))
  const noms = new Set(participations.map((p) => p.nom.trim()).filter(Boolean))
  const local = complet && entretiens.size === 1 && noms.size === 1
  return (local ? [...noms][0] : nomCommun.trim()) || 'Locuteur sans nom'
}

/** Calcule les libellés sans modifier l’inventaire utilisé pour vérifier les corrections. */
export function projeterNomsLocuteurs(inventaire: Pick<InventaireIdentitesLocuteurs, 'locuteurs' | 'indisponibles'> & {
  participations: readonly SourceNomParticipation[]
}): Locuteur[] {
  const membres = new Map<string, NomParticipation[]>()
  for (const p of inventaire.participations) {
    if (!p.locuteurRef || p.associationRetiree) continue
    if (!membres.has(p.locuteurRef)) membres.set(p.locuteurRef, [])
    membres.get(p.locuteurRef)!.push(p)
  }
  // Une source manquante ne permet pas de conclure qu’un locuteur n’a qu’un entretien.
  const complet = inventaire.indisponibles.length === 0
  return inventaire.locuteurs.map((l) => ({
    ...l, nom: nomAfficheLocuteur(l.nom, membres.get(l.id) ?? [], complet),
  })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id))
}
