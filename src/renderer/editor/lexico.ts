import { Schema } from '@tiptap/pm/model'
import type { EntretienRef } from '../../shared/format'
import type { EntretienFichier } from "../../shared/format"
import type { ParticipationLocuteur } from '../../shared/locuteurs'
import type { Annotation } from '../../shared/entretien/annotation'
import { projeterPortionsAnon } from '../../shared/entretien/anon/projectionTexte'
import type { OccurrenceLexico } from '../../shared/lexico/types'

const schemaLexico = new Schema({
  nodes: {
    doc: { content: 'block*' },
    paragraph: { group: 'block', content: 'inline*', attrs: { loc: { default: null } } },
    text: { group: 'inline' },
    hardBreak: { group: 'inline', inline: true },
  },
})

const MOT = /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu

type ParticipationLexico = Pick<ParticipationLocuteur, 'index' | 'locuteurRef' | 'interviewer' | 'valeursLoc'>
export type SourceEntretienLexico = Pick<EntretienFichier, 'corpsTexte' | 'annotations' | 'meta'> & {
  participations: readonly ParticipationLexico[]
}

interface FragmentTexte {
  from: number
  to: number
  texte: string
  participationIndex: number | null
}

interface PlageAnon {
  from: number
  to: number
  pseudo: string
  annotation: Annotation
}

interface PlageBloc {
  from: number
  to: number
  participationIndex: number | null
}

function plagesAnon(data: SourceEntretienLexico, from: number, to: number): PlageAnon[] {
  // Une décision visible reste une seule occurrence lexicale.
  const parAnnotation = new Map<Annotation, PlageAnon>()
  for (const portion of projeterPortionsAnon(data.annotations, { from, to })) {
    const annotation = portion.annotation
    const pseudo = annotation?.etat === 'exception' ? '' : annotation?.pseudo?.trim() ?? ''
    if (!annotation || !pseudo) continue
    const existante = parAnnotation.get(annotation)
    if (existante) {
      existante.from = Math.min(existante.from, portion.from)
      existante.to = Math.max(existante.to, portion.to)
    } else {
      parAnnotation.set(annotation, { ...portion, annotation, pseudo })
    }
  }
  return [...parAnnotation.values()].sort((a, b) =>
    a.from - b.from || a.to - b.to || a.annotation.id.localeCompare(b.annotation.id))
}

/** Segment du texte sur lequel les mêmes thèmes s'appliquent. */
interface SegmentThemes {
  from: number
  to: number
  themeIds: string[]
}

/**
 *  Découpe le texte en segments de thèmes constants, une seule fois par entretien :
 *  retrouver les thèmes d'un mot ne demande plus de parcourir tous les codages.
 */
function segmentsThemes(data: SourceEntretienLexico): SegmentThemes[] {
  const evenements: Array<{ pos: number; code: string; delta: 1 | -1 }> = []
  for (const annotation of data.annotations) {
    if (annotation.type !== 'codage' || !annotation.code || annotation.from >= annotation.to) continue
    evenements.push({ pos: annotation.from, code: annotation.code, delta: 1 }, { pos: annotation.to, code: annotation.code, delta: -1 })
  }
  evenements.sort((a, b) => a.pos - b.pos)
  // Nombre de codages ouverts par thème au point courant du balayage.
  const ouverts = new Map<string, number>()
  const segments: SegmentThemes[] = []
  for (let index = 0; index < evenements.length; index++) {
    const { pos, code, delta } = evenements[index]
    const total = (ouverts.get(code) ?? 0) + delta
    if (total > 0) ouverts.set(code, total)
    else ouverts.delete(code)
    const suivante = evenements[index + 1]?.pos
    if (suivante !== undefined && suivante > pos && ouverts.size) segments.push({ from: pos, to: suivante, themeIds: [...ouverts.keys()] })
  }
  return segments
}

function themesEntre(segments: SegmentThemes[], from: number, to: number): string[] {
  let bas = 0
  let haut = segments.length
  while (bas < haut) {
    const milieu = (bas + haut) >> 1
    if (segments[milieu].to <= from) bas = milieu + 1
    else haut = milieu
  }
  const trouves: SegmentThemes[] = []
  for (let index = bas; index < segments.length && segments[index].from < to; index++) trouves.push(segments[index])
  if (trouves.length <= 1) return trouves[0]?.themeIds ?? []
  return [...new Set(trouves.flatMap((segment) => segment.themeIds))]
}

/** Valeurs et locuteur partagés par toutes les occurrences d'un même tour de parole. */
interface ContexteParticipation {
  locuteurId: string | null
  interviewer: boolean
  valeursParticipation: Record<string, string> | null
}

function creerOccurrence(params: {
  texte: string
  from: number
  to: number
  participationIndex: number | null
  pseudonyme: boolean
  ordre: number
  entretienId: string
  titreEntretien: string
  valeursEntretien: Record<string, string>
  participation: ContexteParticipation
  themeIds: string[]
}): OccurrenceLexico {
  return {
    id: `${params.entretienId}:${params.from}:${params.to}:${params.ordre}`,
    forme: params.texte.toLocaleLowerCase('fr'),
    texte: params.texte,
    entretienId: params.entretienId,
    titreEntretien: params.titreEntretien,
    from: params.from,
    to: params.to,
    participationIndex: params.participationIndex,
    locuteurId: params.participation.locuteurId,
    interviewer: params.participation.interviewer,
    valeursEntretien: params.valeursEntretien,
    valeursParticipation: params.participation.valeursParticipation,
    themeIds: params.themeIds,
    pseudonyme: params.pseudonyme,
  }
}

/** Extrait les formes pseudonymisées tout en gardant leurs positions source. */
export function extraireOccurrencesLexico(
  entretienId: string,
  reference: EntretienRef,
  data: SourceEntretienLexico,
): OccurrenceLexico[] {
  const doc = schemaLexico.nodeFromJSON(data.corpsTexte)
  let bloc: PlageBloc | null = null
  const fragments: FragmentTexte[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'paragraph') {
      // Les textes d'un paragraphe sont visités juste après lui : le dernier paragraphe vu est le bon.
      bloc = {
        from: pos + 1,
        to: pos + 1 + node.content.size,
        participationIndex: typeof node.attrs.loc === 'number' ? node.attrs.loc as number : null,
      }
      return true
    }
    if (!node.isText || !node.text) return true
    const courant = bloc as PlageBloc | null
    const dansBloc = courant && pos >= courant.from && pos <= courant.to ? courant : null
    fragments.push({
      from: pos,
      to: pos + node.text.length,
      texte: node.text,
      participationIndex: dansBloc?.participationIndex ?? null,
    })
    return false
  })

  const segments = segmentsThemes(data)
  const valeursEntretien = { ...(data.meta?.valeursGen ?? {}) }
  const participations = new Map<number | null, ContexteParticipation>()
  const participation = (index: number | null): ContexteParticipation => {
    let contexte = participations.get(index)
    if (!contexte) {
      const trouvee = index === null ? null : data.participations.find((item) => item.index === index) ?? null
      contexte = {
        locuteurId: trouvee?.locuteurRef ?? null,
        interviewer: trouvee?.interviewer === true,
        valeursParticipation: trouvee ? { ...(trouvee.valeursLoc ?? {}) } : null,
      }
      participations.set(index, contexte)
    }
    return contexte
  }
  const commun = { entretienId, titreEntretien: reference.titre, valeursEntretien }

  const debutTexte = fragments.length ? Math.min(...fragments.map((fragment) => fragment.from)) : 0
  const finTexte = fragments.length ? Math.max(...fragments.map((fragment) => fragment.to)) : 0
  const anonymisations = plagesAnon(data, debutTexte, finTexte)
  const occurrences: OccurrenceLexico[] = []
  let ordre = 0
  // Fragments et pseudonymes sont triés : un curseur commun évite de tout reparcourir pour chaque fragment.
  let premiereAnon = 0
  for (const fragment of fragments) {
    while (premiereAnon < anonymisations.length && anonymisations[premiereAnon].to <= fragment.from) premiereAnon++
    const coupures: PlageAnon[] = []
    for (let index = premiereAnon; index < anonymisations.length && anonymisations[index].from < fragment.to; index++) {
      if (anonymisations[index].to > fragment.from) coupures.push(anonymisations[index])
    }
    let curseur = fragment.from
    const ajouterTexte = (from: number, to: number) => {
      if (from >= to) return
      const texte = fragment.texte.slice(from - fragment.from, to - fragment.from)
      MOT.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = MOT.exec(texte))) {
        const debut = from + match.index
        const fin = debut + match[0].length
        occurrences.push(creerOccurrence({
          ...commun,
          texte: match[0],
          from: debut,
          to: fin,
          participationIndex: fragment.participationIndex,
          participation: participation(fragment.participationIndex),
          themeIds: themesEntre(segments, debut, fin),
          pseudonyme: false,
          ordre: ordre++,
        }))
      }
    }
    for (const coupure of coupures) {
      ajouterTexte(curseur, Math.max(curseur, Math.min(fragment.to, coupure.from)))
      curseur = Math.max(curseur, Math.min(fragment.to, coupure.to))
    }
    ajouterTexte(curseur, fragment.to)
  }

  for (const plage of anonymisations) {
    const fragmentsCouverts = fragments.filter((fragment) => fragment.from < plage.to && fragment.to > plage.from)
    if (!fragmentsCouverts.length) continue
    const indexes = new Set(fragmentsCouverts.map((fragment) => fragment.participationIndex))
    const participationIndex = indexes.size === 1 ? [...indexes][0] : null
    occurrences.push(creerOccurrence({
      ...commun,
      texte: plage.pseudo,
      from: plage.from,
      to: plage.to,
      participationIndex,
      participation: participation(participationIndex),
      themeIds: themesEntre(segments, plage.from, plage.to),
      pseudonyme: true,
      ordre: ordre++,
    }))
  }

  occurrences.sort((a, b) => a.from - b.from || a.to - b.to || a.id.localeCompare(b.id))
  return occurrences
}
