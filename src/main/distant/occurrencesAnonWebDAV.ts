import type { Annotation } from '../../shared/entretien/annotation'
import { aplatir, type Plage } from '../../shared/entretien/anon/anonymisation'
import { cleEntite } from '../../shared/entretien/anon/brouillonsAnon'
import { textePlage } from '../../shared/entretien/anon/classification'

const champs = new Set(['id', 'type', 'from', 'to', 'auteur', 'regle', 'pseudo', 'etat'])

export function decisionSimple(a: Annotation) {
  return a.type === 'anon' && !!a.id.trim() && typeof a.auteur === 'string'
    && Number.isSafeInteger(a.from) && Number.isSafeInteger(a.to) && a.from > 0 && a.from < a.to
    && (a.regle === undefined || !!a.regle.trim())
    && (a.etat === undefined || a.etat === 'anonymise' || a.etat === 'exception')
    && (a.etat === 'exception' && a.pseudo === undefined || !!a.pseudo?.trim())
    && Object.keys(a).every(cle => champs.has(cle))
}

/** Lire le nom sur la plage entière, sans tronquer une borne hors du paragraphe. */
export function lecteurAlias(corpsTexte: unknown) {
  let plat: ReturnType<typeof aplatir> | undefined
  return ({ from, to }: Plage) => {
    plat ??= aplatir(corpsTexte)
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from >= to
      || !plat.blocs.some(b => b.debut <= from && to <= b.debut + b.longueur)) return ''
    return cleEntite(textePlage(plat, from, to))
  }
}

/** Repérer les règles pour lesquelles l’entretien pourrait devenir une nouvelle cible.
 *  Les passages conservés ont déjà été repositionnés en vérifiant leur texte. */
export function decisionsIndependantes(conservees: Annotation[], corpsTexte: unknown, signaler?: Set<string>) {
  let parRegle: Map<string | undefined, Annotation[]> | undefined
  const alias = new Map<string, Set<string>>()
  const extrait = lecteurAlias(corpsTexte)
  function dejaCible(suite: Annotation, avant?: Annotation) {
    if (!suite.regle) return true
    if (avant?.regle && suite.etat === 'exception' && avant.pseudo === suite.pseudo) return true
    parRegle ??= Map.groupBy(conservees.filter(decisionSimple), a => a.regle)
    const usages = parRegle.get(suite.regle)
    if (!usages) return false
    if (!avant?.regle) {
      // Une autre orthographe du même nom peut être retirée séparément.
      if (!alias.has(suite.regle)) alias.set(suite.regle, new Set(usages.map(extrait)))
      const nom = extrait(suite)
      if (!nom || !alias.get(suite.regle)!.has(nom)) return false
    }
    // Le retrait compte les choix mémorisés des exceptions, le renommage seulement les choix actifs.
    if (suite.etat === 'exception' && suite.pseudo === undefined) return true
    return usages.some(a => a.pseudo === suite.pseudo && (suite.etat === 'exception' || a.etat !== 'exception'))
  }
  return (suite: Annotation, avant?: Annotation) => {
    if (!decisionSimple(suite)) return false
    if (avant && (!decisionSimple(avant) || (avant.regle && avant.regle !== suite.regle) || avant.auteur !== suite.auteur
      || avant.from !== suite.from || avant.to !== suite.to || (avant.pseudo && !suite.pseudo))) return false
    if (!suite.regle || dejaCible(suite, avant)) return true
    if (!signaler || !extrait(suite)) return false
    signaler.add(suite.regle)
    return true
  }
}
