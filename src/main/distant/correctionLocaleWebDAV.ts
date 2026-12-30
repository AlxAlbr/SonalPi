import { isDeepStrictEqual as identique } from 'node:util'
import { validerEntretienNatif } from '../../shared/natif/validation'
import { aplatir } from '../../shared/entretien/anon/anonymisation'
import type { EntretienFichier } from '../../shared/format'

const champsConnus = new Set<string>([
  'formatVersion', 'lastModified', 'corpsTexte', 'annotations', 'ancres', 'participations', 'meta',
  'brouillonsAnon', 'pseudosDeclares', 'definitionsAnonLocales', 'notes', 'reperesPassages', 'legacy',
] satisfies (keyof EntretienFichier)[])

/** Le premier enregistrement peut initialiser des champs absents de l’ancien fichier. */
function initialiserChampsVides(avant: EntretienFichier, apres: EntretienFichier) {
  for (const cle of ['notes', 'reperesPassages', 'brouillonsAnon', 'definitionsAnonLocales'] as const) {
    if (avant[cle] === undefined && identique(apres[cle], [])) avant[cle] = []
  }
  if (avant.pseudosDeclares === undefined && identique(apres.pseudosDeclares, {})) avant.pseudosDeclares = {}
  if (avant.legacy === undefined && identique(apres.legacy, { tabAnon: null, notes: '' })) avant.legacy = apres.legacy
  if (avant.meta.audioDistant === undefined && apres.meta.audioDistant === null) delete apres.meta.audioDistant
  for (const [i, note] of (avant.notes ?? []).entries()) {
    if (note.participationIds === undefined && identique(apres.notes?.[i]?.participationIds, [])) note.participationIds = []
  }
  type Paragraphe = { type: string; attrs?: { loc: number | null } }
  const paragraphes = (doc: unknown) => (doc as { content?: Paragraphe[] })?.content ?? []
  const suivants = paragraphes(apres.corpsTexte)
  for (const [i, p] of paragraphes(avant.corpsTexte).entries()) {
    if (p.type === 'paragraph' && p.attrs === undefined && identique(suivants[i]?.attrs, { loc: null })) p.attrs = { loc: null }
  }
}

/** Seul un ajout à la fin du dernier texte est admis, sans déplacer de passage. */
function dernierTexte(doc: unknown) {
  const d = doc as { type: string; content: { type: string; content?: { type: string; text?: string }[] }[] }
  if (d?.type !== 'doc' || !Array.isArray(d.content)) return
  const dernier = d.content.at(-1)
  if (dernier?.type !== 'paragraph' || !Array.isArray(dernier.content)) return
  const fin = dernier.content.at(-1)
  if (fin?.type === 'text' && typeof fin.text === 'string') return fin
}

type Annotation = EntretienFichier['annotations'][number]
const champsCodage = new Set(['id', 'type', 'code', 'from', 'to', 'auteur'])

function codageSimple(a: Annotation) {
  return a.type === 'codage' && typeof a.code === 'string' && !!a.code.trim() && typeof a.auteur === 'string'
    && Number.isInteger(a.from) && Number.isInteger(a.to) && a.from > 0 && a.from < a.to
    && Object.keys(a).every(cle => champsCodage.has(cle))
}

/** Sans invalidation des anciens envois à la reprise, exiger un usage déjà publié dans cet entretien.
 *  Les deux parcours vérifient ensuite les définitions du catalogue. */
function comparerAnnotations(avant: Annotation[], apres: Annotation[], premierUsage: boolean): boolean | null {
  const publiees = new Map(avant.map(a => [a.id, a]))
  const conservees = new Set(apres.map(a => a.id))
  if (publiees.size !== avant.length || conservees.size !== apres.length) return null
  const themes = premierUsage ? null : new Set(avant.filter(codageSimple).map(a => a.code))
  const admissible = (a: Annotation) => codageSimple(a) && (!themes || themes.has(a.code))
  const restantes = avant.filter(a => conservees.has(a.id))
  if (avant.some(a => !conservees.has(a.id) && !codageSimple(a))) return null
  let changement = restantes.length !== avant.length
  let i = 0
  for (const suite of apres) {
    if (!suite.id.trim()) return null
    const a = publiees.get(suite.id)
    if (!a) {
      if (!admissible(suite)) return null
      changement = true
      continue
    }
    if (a !== restantes[i++]) return null
    if (a.type === 'commentaire' && typeof suite.texte === 'string' && a.texte !== suite.texte) {
      a.texte = suite.texte
      changement = true
    }
    if (a.type === 'codage' && a.code !== suite.code) {
      if (!codageSimple(a) || !admissible(suite)) return null
      a.code = suite.code
      changement = true
    }
    if (!identique(a, suite)) return null
  }
  return changement
}

/** Ne modifier que les copies décodées pour cette comparaison.
 *  Tout écart restant impose la réservation commune, même après une correction de texte. */
export function correctionLocaleWebDAV(base: string, candidat: string, edition: 'native' | 'cooperative' = 'native'): boolean {
  try {
    const avant: unknown = JSON.parse(base), apres: unknown = JSON.parse(candidat)
    validerEntretienNatif(avant)
    validerEntretienNatif(apres)
    if (Object.keys(avant).some(cle => !champsConnus.has(cle))) return false
    // Une décision liée doit rester identique, y compris le choix mémorisé dans une exception.
    if (avant.annotations.some(a => !a.id || !['codage', 'commentaire', 'anon'].includes(a.type)
      || (a.regle !== undefined && (a.type !== 'anon' || !a.regle.trim())))) return false
    if (new Set(avant.notes?.map(n => n.id)).size !== (avant.notes?.length ?? 0)) return false
    initialiserChampsVides(avant, apres)
    avant.lastModified = apres.lastModified
    let changement = comparerAnnotations(avant.annotations, apres.annotations, edition === 'cooperative')
    if (changement === null) return false
    avant.annotations = apres.annotations
    for (const [i, note] of (avant.notes ?? []).entries()) {
      const suite = apres.notes?.[i]
      if (suite && !note.participationIds?.length && note.corps !== suite.corps) {
        note.corps = suite.corps
        note.modifieLe = suite.modifieLe
        changement = true
      }
    }
    for (const [i, ancre] of avant.ancres.entries()) {
      const temps = apres.ancres[i]?.t
      if (Number.isFinite(temps) && ancre.t !== temps) {
        ancre.t = temps
        changement = true
      }
    }
    if (apres.brouillonsAnon && !identique(avant.brouillonsAnon, apres.brouillonsAnon)) {
      for (const liste of [avant.brouillonsAnon ?? [], apres.brouillonsAnon]) {
        if (!Array.isArray(liste) || !liste.every(b => typeof b.entite === 'string'
          && (b.pseudo === undefined || typeof b.pseudo === 'string') && Object.keys(b).every(k => k === 'entite' || k === 'pseudo'))) return false
      }
      avant.brouillonsAnon = apres.brouillonsAnon
      changement = true
    }
    const fin = dernierTexte(avant.corpsTexte), ajout = dernierTexte(apres.corpsTexte)?.text
    if (fin?.text && ajout && ajout.length > fin.text.length && ajout.startsWith(fin.text)) {
      // Un ancien passage dépassant la fin du texte pourrait englober un nouvel alias.
      const dernier = aplatir(avant.corpsTexte).blocs.at(-1)
      if (!dernier || avant.annotations.some(a => a.regle && (!Number.isInteger(a.to) || a.to > dernier.debut + dernier.longueur))) return false
      fin.text = ajout
      changement = true
    }
    return changement && identique(avant, apres)
  } catch { return false }
}
