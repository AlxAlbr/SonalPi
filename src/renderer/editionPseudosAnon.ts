import type { RegleAnon } from '../shared/format'
import { validerDefinitionAnon } from '../shared/corpus/definitionsAnon'

/** Saisie de la fenêtre de modification d'une règle : un champ par valeur. */
export interface SaisieEditionRegle {
  /** Pseudonymes existants, dans leur ordre, éventuellement modifiés. */
  pseudos: string[]
  /** Champ « nouvel alias » ouvert (null s'il ne l'est pas). */
  nouvelAlias: string | null
  /** Champ « nouvelle variante » ouvert (null s'il ne l'est pas). */
  nouvelleVariante: string | null
}

export type EditionRegleAnon =
  | { type: 'inchange' }
  | { type: 'ajout-alias'; alias: string }
  | { type: 'ajout'; pseudo: string }
  | { type: 'renommage'; ancienPseudo: string; nouveauPseudo: string }

const cle = (texte: string) => texte.toLocaleLowerCase('fr')
const nettoyer = (texte: string) => texte.trim().normalize('NFC')

function exigerSansSlash(valeur: string, nature: string) {
  if (valeur.includes('/')) throw new Error(`Un ${nature} ne peut pas contenir « / ». Utilisez un champ par valeur.`)
}

/** Déduit l'unique modification demandée.
 *  Les retraits ne passent pas par ici : ils ouvrent directement leur bilan. */
export function preparerEditionRegle(regle: RegleAnon, saisie: SaisieEditionRegle): EditionRegleAnon {
  const pseudos = saisie.pseudos.map(nettoyer)
  const alias = saisie.nouvelAlias === null ? '' : nettoyer(saisie.nouvelAlias)
  const variante = saisie.nouvelleVariante === null ? '' : nettoyer(saisie.nouvelleVariante)
  const renommes = pseudos.flatMap((p, i) => (p !== regle.pseudos[i].trim().normalize('NFC') ? [i] : []))
  const nombre = renommes.length + (alias ? 1 : 0) + (variante ? 1 : 0)
  if (nombre > 1) {
    throw new Error('Une modification à la fois : enregistrez celle-ci, puis rouvrez la fenêtre pour la suivante.')
  }
  if (alias) {
    exigerSansSlash(alias, 'alias')
    if (regle.entite.some((e) => cle(nettoyer(e)) === cle(alias))) throw new Error('Cet alias est déjà déclaré.')
    validerDefinitionAnon([...regle.entite, alias], regle.pseudos, regle.categorie)
    return { type: 'ajout-alias', alias }
  }
  if (variante) {
    exigerSansSlash(variante, 'pseudonyme')
    if (regle.pseudos.some((p) => cle(nettoyer(p)) === cle(variante))) throw new Error('Saisissez deux pseudonymes différents.')
    validerDefinitionAnon(regle.entite, [...regle.pseudos, variante], regle.categorie)
    return { type: 'ajout', pseudo: variante }
  }
  if (renommes.length) {
    const i = renommes[0]
    const nouveau = pseudos[i]
    if (!nouveau) throw new Error('Un pseudonyme ne peut pas être vide. Pour retirer une variante, utilisez sa croix.')
    exigerSansSlash(nouveau, 'pseudonyme')
    if (pseudos.some((p, j) => j !== i && cle(p) === cle(nouveau))) throw new Error('Saisissez deux pseudonymes différents.')
    return { type: 'renommage', ancienPseudo: regle.pseudos[i], nouveauPseudo: nouveau }
  }
  return { type: 'inchange' }
}
