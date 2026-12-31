import { isDeepStrictEqual as identique } from 'node:util'
import { validerEntretienNatif } from '../../shared/natif/validation'
import { normaliserPseudosDeclares, validerMemoireLocale } from '../../shared/entretien/anon/definitionsLocales'
import { deplacementsTranscriptionWebDAV } from './deplacementsTranscriptionWebDAV'
import { decisionSimple, decisionsIndependantes } from './occurrencesAnonWebDAV'
import type { EntretienFichier, Note } from '../../shared/format'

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
  type Paragraphe = { type: string; attrs?: { loc: number | null } }
  const paragraphes = (doc: unknown) => (doc as { content?: Paragraphe[] })?.content ?? []
  const suivants = paragraphes(apres.corpsTexte)
  for (const [i, p] of paragraphes(avant.corpsTexte).entries()) {
    if (p.type === 'paragraph' && p.attrs === undefined && identique(suivants[i]?.attrs, { loc: null })) p.attrs = { loc: null }
  }
}

const champsNote = new Set<string>([
  'id', 'categorieId', 'titre', 'date', 'statut', 'corps', 'participationIds', 'rang', 'creeLe', 'modifieLe',
] satisfies (keyof Note)[])

/** Une création ou une suppression peut renuméroter toutes les notes de l’entretien.
 *  Seules les créations et les changements de catégorie introduisent un usage de définition. */
function comparerNotes(avant: Note[], apres: Note[], nouveauxUsages: boolean): boolean | null {
  const publiees = new Map(avant.map(n => [n.id, n]))
  if (publiees.size !== avant.length || new Set(apres.map(n => n.id)).size !== apres.length) return null
  if (identique(avant, apres)) return false
  if ([...avant, ...apres].some(n => Object.keys(n).some(cle => !champsNote.has(cle)))) return null
  for (const note of apres) {
    const ancienne = publiees.get(note.id)
    if (!nouveauxUsages && ancienne?.categorieId !== note.categorieId) return null
    if (ancienne && ancienne.creeLe !== note.creeLe) return null
    if (!Number.isSafeInteger(note.rang) || note.rang < 0) return null
    if (ancienne && ancienne.participationIds === undefined && identique(note.participationIds, [])) ancienne.participationIds = []
  }
  return !identique(avant, apres)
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
function comparerAnnotations(avant: Annotation[], apres: Annotation[], corpsTexte: unknown, premierUsage: boolean, signaler?: Set<string>): boolean | null {
  const publiees = new Map(avant.map(a => [a.id, a]))
  const conservees = new Set(apres.map(a => a.id))
  if (publiees.size !== avant.length || conservees.size !== apres.length) return null
  const themes = premierUsage ? null : new Set(avant.filter(codageSimple).map(a => a.code))
  const admissible = (a: Annotation) => codageSimple(a) && (!themes || themes.has(a.code))
  const restantes = avant.filter(a => conservees.has(a.id))
  const decision = decisionsIndependantes(restantes, corpsTexte, signaler)
  if (avant.some(a => !conservees.has(a.id) && !codageSimple(a) && !decisionSimple(a))) return null
  let changement = restantes.length !== avant.length
  let i = 0
  for (const suite of apres) {
    if (!suite.id.trim()) return null
    const a = publiees.get(suite.id)
    if (!a) {
      if (!admissible(suite) && !decision(suite)) return null
      changement = true
      continue
    }
    if (a !== restantes[i++]) return null
    if (a.type === 'anon' && (a.etat !== suite.etat || a.pseudo !== suite.pseudo || a.regle !== suite.regle)) {
      if (!decision(suite, a)) return null
      changement = true
      continue
    }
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
export function correctionLocaleWebDAV(base: string, candidat: string, nouveauxUsages = false, signaler?: Set<string>): boolean {
  try {
    const avant: unknown = JSON.parse(base), apres: unknown = JSON.parse(candidat)
    validerEntretienNatif(avant)
    validerEntretienNatif(apres)
    if (Object.keys(avant).some(cle => !champsConnus.has(cle))) return false
    // Seules les décisions de pseudonymisation peuvent désigner une règle.
    if (avant.annotations.some(a => !a.id || !['codage', 'commentaire', 'anon'].includes(a.type)
      || (a.regle !== undefined && (a.type !== 'anon' || !a.regle.trim())))) return false
    initialiserChampsVides(avant, apres)
    avant.lastModified = apres.lastModified
    const transcription = !identique(avant.corpsTexte, apres.corpsTexte)
    if (transcription && !deplacementsTranscriptionWebDAV(avant, apres)) return false
    const annotations = comparerAnnotations(avant.annotations, apres.annotations, apres.corpsTexte, nouveauxUsages, nouveauxUsages ? signaler : undefined)
    if (annotations === null) return false
    avant.annotations = apres.annotations
    let changement = transcription || annotations
    if (nouveauxUsages) {
      if (!identique(avant.meta.valeursGen, apres.meta.valeursGen)) {
        avant.meta.valeursGen = apres.meta.valeursGen
        changement = true
      }
      // L’identité et tous les autres champs de la voix restent comparés en fin de contrôle.
      for (const [i, voix] of avant.participations.entries()) {
        const suite = apres.participations[i]
        if (!suite || suite.id !== voix.id) return false
        if (!identique(voix.valeursLoc, suite.valeursLoc)) {
          voix.valeursLoc = suite.valeursLoc
          changement = true
        }
      }
    }
    if (avant.notes && !apres.notes) return false
    const notes = comparerNotes(avant.notes ?? [], apres.notes ?? [], nouveauxUsages)
    if (notes === null) return false
    if (apres.notes) avant.notes = apres.notes
    changement ||= notes
    for (const [i, ancre] of avant.ancres.entries()) {
      const temps = apres.ancres[i]?.t
      if (Number.isFinite(temps) && ancre.t !== temps) {
        ancre.t = temps
        changement = true
      }
    }
    if (apres.definitionsAnonLocales && !identique(avant.definitionsAnonLocales, apres.definitionsAnonLocales)) {
      const anciennes = avant.definitionsAnonLocales ?? [], nouvelles = apres.definitionsAnonLocales
      // Quitter une règle commune n’est pas une simple édition de la liste de l’entretien.
      if (!identique(anciennes.filter(d => d.remplaceRegle), nouvelles.filter(d => d.remplaceRegle))) return false
      if (![anciennes, nouvelles].every(liste => identique(liste, validerMemoireLocale(liste)))) return false
      avant.definitionsAnonLocales = nouvelles
      changement = true
    }
    if (apres.pseudosDeclares && !identique(avant.pseudosDeclares, apres.pseudosDeclares)) {
      for (const liste of [avant.pseudosDeclares ?? {}, apres.pseudosDeclares]) {
        if (!identique(liste, { ...normaliserPseudosDeclares(liste) })) return false
      }
      avant.pseudosDeclares = apres.pseudosDeclares
      changement = true
    }
    if (apres.brouillonsAnon && !identique(avant.brouillonsAnon, apres.brouillonsAnon)) {
      for (const liste of [avant.brouillonsAnon ?? [], apres.brouillonsAnon]) {
        if (!Array.isArray(liste) || !liste.every(b => typeof b.entite === 'string'
          && (b.pseudo === undefined || typeof b.pseudo === 'string') && Object.keys(b).every(k => k === 'entite' || k === 'pseudo'))) return false
      }
      avant.brouillonsAnon = apres.brouillonsAnon
      changement = true
    }
    return changement && identique(avant, apres)
  } catch { return false }
}
