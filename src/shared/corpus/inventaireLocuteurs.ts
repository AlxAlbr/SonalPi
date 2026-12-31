import type { CorpusFichier, ParticipationLocuteur, Locuteur, Note } from '../format'
import type { EntreeMatrice } from './requetes'
import type { ReferenceParticipation } from '../locuteurs'
import type { CommandeCorrectionLocuteurs, OperationNommageLocuteurs } from './contratsLocuteurs'

export interface VueParticipationLocuteur extends Omit<ParticipationLocuteur, 'id' | 'couleur'> {
  entretienId: string
  entretienTitre: string
  participationId: string
}

export interface VueNoteParticipation extends Pick<Note, 'id' | 'categorieId' | 'titre' | 'date' | 'statut' | 'corps' | 'rang'> {
  entretienId: string
  entretienTitre: string
  participationIds: string[]
}

export interface InventaireIdentitesLocuteurs {
  locuteurs: Locuteur[]
  participations: VueParticipationLocuteur[]
  notes: VueNoteParticipation[]
  indisponibles: { id: string; titre: string; raison: string }[]
}

/** Une copie de valeurs peut être demandée depuis le corpus ou au nommage d’une voix. */
export function repriseVariablesLocuteurs(commande: CommandeCorrectionLocuteurs | OperationNommageLocuteurs) {
  if (commande.type === 'reprendreInformations' && commande.choix.variables.length) {
    return { source: commande.source, cible: commande.reference, choix: commande.choix }
  }
  if (commande.type === 'rapprocherAuNommage' && commande.demande.reprise?.variables.length) {
    return { source: commande.demande.source, cible: commande.demande, choix: commande.demande.reprise }
  }
}

type RepriseVariables = ReturnType<typeof repriseVariablesLocuteurs>
const memeVoix = (p: VueParticipationLocuteur, r: ReferenceParticipation) =>
  p.entretienId === r.entretienId && p.participationId === r.participationId

/** Les notes sont seulement affichées. Pour une copie, contrôler les cellules choisies des deux voix.
 *  Sans remplacement, une valeur déjà renseignée ne dépend plus de celle de la source. */
function bilanWebDAV(inventaire: InventaireIdentitesLocuteurs, reprise?: RepriseVariables) {
  const cible = reprise && inventaire.participations.find(p => memeVoix(p, reprise.cible))
  const participations = inventaire.participations.map(p => {
    const valeurs = reprise && cible && (p === cible || memeVoix(p, reprise.source))
      ? reprise.choix.variables.filter(id => p === cible || reprise.choix.remplacer || !cible.valeursLoc[id])
        .map(id => [id, p.valeursLoc[id]])
      : []
    return { ...p, valeursLoc: valeurs }
  })
  return JSON.stringify({ ...inventaire, notes: [], participations })
}

export function inventaireLocuteursConforme(inventaire: InventaireIdentitesLocuteurs, attendu: string, webdav = false, reprise?: RepriseVariables): boolean {
  const identique = JSON.stringify(inventaire) === attendu
  if (!webdav || identique) return identique
  try {
    const precedent: InventaireIdentitesLocuteurs = JSON.parse(attendu)
    return Array.isArray(precedent.notes) && bilanWebDAV(precedent, reprise) === bilanWebDAV(inventaire, reprise)
  } catch { return false }
}

/** Projette les identités et leurs données locales, sans transporter les transcriptions. */
export function inventorierLocuteurs(corpus: CorpusFichier, entretiens: EntreeMatrice[]): InventaireIdentitesLocuteurs {
  return {
    locuteurs: Object.values(corpus.locuteurs).sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id)),
    participations: entretiens.flatMap((e) => e.data.participations.map((p) => ({
      entretienId: e.id, entretienTitre: e.titre, participationId: p.id,
      index: p.index, nom: p.nom, locuteurRef: p.locuteurRef,
      ...(p.interviewer === undefined ? {} : { interviewer: p.interviewer }),
      ...(p.associationRetiree === undefined ? {} : { associationRetiree: p.associationRetiree }),
      valeursLoc: { ...p.valeursLoc }, pseudo: p.pseudo, pseudoEtat: p.pseudoEtat,
      rapprochementsRefuses: structuredClone(p.rapprochementsRefuses ?? []),
    }))),
    notes: entretiens.flatMap((e) => (e.data.notes ?? []).filter((note) => note.participationIds?.length).map((note) => ({
      entretienId: e.id, entretienTitre: e.titre, id: note.id, categorieId: note.categorieId,
      titre: note.titre, date: note.date, statut: note.statut, corps: note.corps,
      participationIds: [...(note.participationIds ?? [])], rang: note.rang,
    }))),
    indisponibles: [],
  }
}
