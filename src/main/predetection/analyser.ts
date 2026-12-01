import { createHash, randomUUID } from 'node:crypto'
import { aplatir } from '../../shared/entretien/anon/anonymisation'
import { decouperPredetection, validerConfigurationPredetection } from '../../shared/predetection/fenetres'
import { dedupliquerPropositionsPredetection, verifierPropositionsPredetection } from '../../shared/predetection/propositions'
import {
  ErreurPredetection, type ConfigurationPredetection,
  type ProgressionPredetection, type PropositionModele, type PropositionVerifiee,
  type ResultatPredetection, type SourcePredetection,
} from '../../shared/predetection/types'

export interface AnalyseurFragmentPredetection {
  analyser(texte: string, signal?: AbortSignal): Promise<PropositionModele[]>
}

function verifierSource(corpsTexte: unknown): void {
  const doc = corpsTexte as { type?: unknown; content?: Array<{ type?: unknown; content?: Array<{ type?: unknown; text?: unknown }> }> } | null
  if (!doc || doc.type !== 'doc' || (doc.content !== undefined && !Array.isArray(doc.content))) {
    throw new ErreurPredetection('source')
  }
  for (const paragraphe of doc.content ?? []) {
    if (!paragraphe || paragraphe.type !== 'paragraph' ||
      (paragraphe.content !== undefined && !Array.isArray(paragraphe.content))) throw new ErreurPredetection('source')
    for (const noeud of paragraphe.content ?? []) {
      if (!noeud || (noeud.type !== 'hardBreak' && (noeud.type !== 'text' || typeof noeud.text !== 'string'))) {
        throw new ErreurPredetection('source')
      }
    }
  }
}

/** Photographie les textes avant le premier envoi ; ne possède aucun chemin d’écriture. */
export async function analyserPredetection(
  configuration: ConfigurationPredetection,
  sources: SourcePredetection[],
  client: AnalyseurFragmentPredetection,
  options: {
    signal?: AbortSignal
    progression?: (etat: ProgressionPredetection) => void
    nouvelId?: () => string
  } = {},
): Promise<ResultatPredetection> {
  const config = validerConfigurationPredetection(configuration)
  if (!Array.isArray(sources) || !sources.length || sources.length > 1000 ||
    sources.some((s) => !s || typeof s.entretienId !== 'string' || !s.entretienId || s.entretienId.length > 256) ||
    new Set(sources.map((s) => s.entretienId)).size !== sources.length) throw new ErreurPredetection('configuration')
  let volume = 0
  let total = 0
  const photographies = sources.map((s) => {
    verifierSource(s.corpsTexte)
    const plat = aplatir(s.corpsTexte)
    volume += plat.texte.length
    if (volume > 40000000) throw new ErreurPredetection('limite')
    const fragments = decouperPredetection(plat.texte, config).map((f) => ({ ...f, profondeur: 0 }))
    total += fragments.length
    if (total > 1000) throw new ErreurPredetection('limite')
    return {
      entretienId: s.entretienId, plat, fragments,
      empreinteSource: createHash('sha256').update(plat.texte).digest('hex'),
    }
  })
  const resultat: ResultatPredetection = {
    etat: 'complete', fragments: [], propositions: [],
    entretiensVides: photographies.filter((s) => !s.fragments.length).map((s) => s.entretienId),
  }
  const propositions: PropositionVerifiee[] = []
  let traites = 0
  let preuves = 0
  let octetsPropositions = 0
  let arreter = false
  let annulee = false
  for (const source of photographies) {
    for (let index = 0; index < source.fragments.length; index++) {
      const fragment = source.fragments[index]
      const base = { entretienId: source.entretienId, debut: fragment.debut, fin: fragment.fin, propositions: 0 }
      if (options.signal?.aborted) { arreter = true; annulee = true }
      if (arreter) {
        resultat.fragments.push({ ...base, etat: 'non-analyse' })
        continue
      }
      try {
        const brutes = await client.analyser(fragment.texte, options.signal)
        if (options.signal?.aborted) throw new ErreurPredetection('annulee')
        const verifiees = verifierPropositionsPredetection(brutes, source, fragment, options.nouvelId ?? randomUUID)
        const nouvellesPreuves = verifiees.reduce((n, p) => n + p.preuves.length, 0)
        const nouveauxOctets = Buffer.byteLength(JSON.stringify(verifiees))
        if (propositions.length + verifiees.length > 10000 || preuves + nouvellesPreuves > 50000 ||
          octetsPropositions + nouveauxOctets > 16 * 1024 * 1024) throw new ErreurPredetection('limite')
        preuves += nouvellesPreuves
        octetsPropositions += nouveauxOctets
        propositions.push(...verifiees)
        resultat.fragments.push({ ...base, etat: 'analyse', propositions: verifiees.length })
      } catch (erreur) {
        const code = options.signal?.aborted ? 'annulee' : erreur instanceof ErreurPredetection ? erreur.code : 'serveur'
        if (code === 'contexte' && fragment.profondeur < 2 && fragment.texte.length >= 256 && total < 1000) {
          let milieu = fragment.debut + Math.floor(fragment.texte.length / 2)
          if (/[\uDC00-\uDFFF]/u.test(source.plat.texte[milieu])) milieu--
          const marge = Math.min(64, Math.floor(fragment.texte.length / 16))
          let debutSecond = milieu - marge
          if (/[\uDC00-\uDFFF]/u.test(source.plat.texte[debutSecond])) debutSecond--
          const enfants = [
            { debut: fragment.debut, fin: milieu },
            { debut: debutSecond, fin: fragment.fin },
          ].map((f) => ({ ...f, texte: source.plat.texte.slice(f.debut, f.fin), profondeur: fragment.profondeur + 1 }))
          source.fragments.splice(index, 1, ...enfants)
          total++; index--
          continue
        }
        annulee ||= code === 'annulee'
        resultat.fragments.push({ ...base, etat: annulee ? 'annule' : 'echec', erreur: code })
        // Une réponse invalide ne condamne pas les autres fragments ; un refus du service arrête les envois.
        arreter = !['reponse', 'tronquee'].includes(code)
        resultat.etat = 'partielle'
      }
      traites++
      options.progression?.({ traites, total, entretienId: source.entretienId })
    }
  }
  resultat.propositions = dedupliquerPropositionsPredetection(propositions)
  resultat.etat = annulee ? 'annulee' : resultat.fragments.some((f) => f.etat !== 'analyse') ? 'partielle' : 'complete'
  return resultat
}

/** La fraîcheur se vérifie sur le texte réellement analysé, pas sur une réponse du modèle. */
export function preuvePredetectionFraiche(proposition: PropositionVerifiee, corpsTexte: unknown): boolean {
  try {
    verifierSource(corpsTexte)
    const plat = aplatir(corpsTexte)
    if (createHash('sha256').update(plat.texte).digest('hex') !== proposition.empreinteSource) return false
    return proposition.preuves.length > 0 && proposition.preuves.every((p) =>
      Number.isSafeInteger(p.debut) && Number.isSafeInteger(p.fin) && p.debut >= 0 &&
      p.fin > p.debut && p.fin <= plat.texte.length && plat.texte.slice(p.debut, p.fin) === p.texte)
  } catch { return false }
}
