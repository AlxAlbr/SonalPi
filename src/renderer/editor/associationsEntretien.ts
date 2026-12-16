import type { EntretienFichier, Variable } from '../../shared/format'
import type { Cas } from '../../shared/corpus/cas'
import type { ItemRecueil, Recueil } from '../../shared/corpus/recueils'
import { projeterCasDepuisSourcesPreparees } from './cas'
import { preparerSourcesPassages, resoudrePassageReference, type ModeTextePassage, type SourcePassagePreparee } from './passages'

/** Passage ajouté à la main dans un cas. */
export interface PassageAssocie {
  id: string
  repereId: string
  texte: string
  locuteurs: string[]
}

/** Cas qui contient tout ou partie de l'entretien. */
export interface CasAssocie {
  id: string
  nom: string
  /** Ce que le cas réunit de lui-même dans l'entretien, sans passage choisi à la main. */
  automatique: string
  passages: PassageAssocie[]
  /** Nombre de passages dont le texte a disparu de l'entretien. */
  introuvables: number
}

/** Élément d'un recueil, prêt à être lu à côté de l'entretien. */
export type ElementRecueilAssocie =
  | Extract<ItemRecueil, { type: 'titre' | 'texte' }>
  | {
      id: string
      type: 'passage'
      repereId: string
      /** Vrai quand le passage vient de l'entretien ouvert. */
      ici: boolean
      titreEntretien: string
      /** Vide tant que le passage ne peut pas être lu : `probleme` dit alors pourquoi. */
      texte: string
      locuteurs: string[]
      commentaire: string
      probleme: string
    }

/** Recueil qui cite l'entretien, avec tout son contenu. */
export interface RecueilAssocie {
  id: string
  nom: string
  elements: ElementRecueilAssocie[]
}

/** Passages qu'un cas réunit dans un autre entretien. */
export interface AutreEntretienCas {
  id: string
  titre: string
  passages: Array<{ cle: string; texte: string; locuteurs: string[] }>
}

type Membres = Parameters<typeof resoudrePassageReference>[0]['membership']
type Sources = Map<string, SourcePassagePreparee>

interface ParametresAssociations {
  entretienId: string
  titre: string
  source: EntretienFichier
}

const enumerer = new Intl.ListFormat('fr', { type: 'conjunction' })

const parNom = (a: { id: string; nom: string }, b: { id: string; nom: string }) =>
  a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id)

function preparer({ entretienId, titre, source }: ParametresAssociations) {
  return {
    membership: { [entretienId]: { titre } } as Membres,
    sources: preparerSourcesPassages(new Map([[entretienId, { ok: true as const, data: source }]])),
  }
}

/** Passages d'un cas, quand seules les personnes présentes dans les sources comptent. */
function projeter(membership: Membres, cas: Cas, variables: Variable[], sources: Sources, mode: ModeTextePassage) {
  const participations = [...sources.values()].flatMap((source) => source.ok ? source.data.participations : [])
  const locuteurs = Object.fromEntries(participations.filter((p) => p.locuteurRef)
    .map((p) => [p.locuteurRef, { id: p.locuteurRef, nom: p.nom }])) as unknown as Parameters<typeof projeterCasDepuisSourcesPreparees>[0]['locuteurs']
  return projeterCasDepuisSourcesPreparees(
    { membership, locuteurs, variables: Object.fromEntries(variables.map((variable) => [variable.id, variable])) },
    cas, sources, mode,
  ).passages
}

/** Cas qui contiennent tout ou partie de l'entretien, avec les passages ajoutés à la main. */
export function casDeLEntretien(
  params: ParametresAssociations & { cas: Record<string, Cas>; variables: Variable[] },
): CasAssocie[] {
  const { membership, sources } = preparer(params)
  const { participations } = params.source

  return Object.values(params.cas).flatMap((cas): CasAssocie[] => {
    const passages = projeter(membership, {
      ...cas, rattachements: cas.rattachements.filter((r) => r.source.entretienId === params.entretienId),
    }, params.variables, sources, 'original')
    if (!passages.length) return []

    const indexes = new Set<number>()
    let entier = false
    const ajouts: PassageAssocie[] = []
    let introuvables = 0
    for (const { origine, etat, texte, locuteurs: noms } of passages) {
      if (origine.type === 'manuel') {
        if (etat !== 'disponible') introuvables++
        else ajouts.push({
          id: origine.rattachementId, repereId: origine.source.repereId, texte: texte ?? '', locuteurs: noms,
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

/** Entretiens à lire pour connaître tout le contenu des cas. */
export function entretiensDesCas(cas: Cas[], membership: Membres): string[] {
  return [...new Set(cas.flatMap(({ regles, rattachements }) => [
    ...regles.flatMap((regle) => regle.type === 'entretiens' ? regle.entretienIds : Object.keys(membership)),
    ...rattachements.map(({ source }) => source.entretienId),
  ]))]
}

/** Ce qu'un cas réunit hors de l'entretien ouvert, entretien par entretien. */
export function casDansLesAutresEntretiens(
  { entretienId, cas, variables, membership, sources }: {
    entretienId: string; cas: Cas; variables: Variable[]; membership: Membres; sources: Sources
  },
): AutreEntretienCas[] {
  const autres = new Map<string, AutreEntretienCas>()
  projeter(membership, cas, variables, sources, 'pseudonymise').forEach(({ origine, etat, texte, locuteurs, titreEntretien }, rang) => {
    const id = origine.type === 'manuel' ? origine.source.entretienId : origine.entretienId
    if (id === entretienId || etat !== 'disponible') return
    if (!autres.has(id)) autres.set(id, { id, titre: titreEntretien, passages: [] })
    autres.get(id)!.passages.push({ cle: `${id}:${rang}`, texte: texte ?? '', locuteurs })
  })
  return [...autres.values()].sort((a, b) => a.titre.localeCompare(b.titre, 'fr'))
}

/** Recueils qui citent l'entretien, avec leurs éléments dans l'ordre du document. */
export function recueilsDeLEntretien(
  params: ParametresAssociations & {
    recueils: Record<string, Recueil>
    membership: Membres
    /** Autres entretiens cités ; absents tant qu'ils sont en cours de lecture. */
    autres: Sources | null
  },
): RecueilAssocie[] {
  const ouvert = preparer(params)
  const autres: Sources = params.autres ?? new Map()
  return Object.values(params.recueils).flatMap((recueil): RecueilAssocie[] => {
    if (!recueil.items.some((item) => item.type === 'passage' && item.source.entretienId === params.entretienId)) return []
    return [{
      id: recueil.id,
      nom: recueil.nom,
      elements: recueil.items.map((item): ElementRecueilAssocie => {
        if (item.type !== 'passage') return item
        const ici = item.source.entretienId === params.entretienId
        // L'entretien ouvert se lit tel qu'il est à l'écran, les autres selon le réglage du recueil.
        const passage = resoudrePassageReference(
          { membership: ici ? ouvert.membership : params.membership }, item.source,
          ici ? ouvert.sources : autres,
          ici ? 'original' : recueil.modeTexte, (data) => data.participations,
        )
        return {
          id: item.id, type: 'passage', repereId: item.source.repereId, ici,
          titreEntretien: passage.titreEntretien, texte: passage.texte ?? '', locuteurs: passage.locuteurs,
          commentaire: item.commentaireEditorial.trim(),
          probleme: passage.etat === 'disponible' ? ''
            : ici ? 'Ce passage n’existe plus dans le texte.'
              : params.autres ? passage.diagnostic ?? '' : 'Lecture…',
        }
      }),
    }]
  }).sort(parNom)
}
