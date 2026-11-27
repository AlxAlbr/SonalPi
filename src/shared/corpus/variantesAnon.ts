import type { CorpusFichier, RegleAnon } from '../format'
import { aliasesCommuns, validerDefinitionAnon } from './definitionsAnon'
import { exigerAbsenceSuppressionAnon } from './barriereSuppressionAnon'

/** Ajout d'une valeur à une règle : soit une variante de pseudonyme, soit un alias de l'entité. */
export type DemandeAjoutVarianteAnon =
  | { regleAvant: RegleAnon; pseudo: string; alias?: undefined }
  | { regleAvant: RegleAnon; alias: string; pseudo?: undefined }
export interface ResultatAjoutVarianteAnon { regle: RegleAnon; ajoute: boolean }

const cle = (s: string) => s.normalize('NFC').toLocaleLowerCase('fr')
const empreinteDefinition = (r: RegleAnon) => JSON.stringify([r.id, r.entite, r.pseudos, r.categorie])

/** Ajoute une variante ou un alias à la définition fraîche, sans toucher aux choix des entretiens.
 *  Les occurrences d'un nouvel alias apparaissent ensuite « à anonymiser ». */
export function ajouterVarianteAnon(corpus: CorpusFichier, demande: DemandeAjoutVarianteAnon): ResultatAjoutVarianteAnon {
  exigerAbsenceSuppressionAnon(corpus)
  const nature = demande && typeof demande.alias === 'string' ? 'alias' : 'variante'
  if (corpus.dissociationAnon !== undefined) throw new Error(`Une dissociation reste à terminer. Aucun ajout ${nature === 'alias' ? 'd’alias' : 'de variante'} autorisé.`)
  const valeurDemandee = nature === 'alias' ? demande?.alias : demande?.pseudo
  if (!demande || !demande.regleAvant || typeof demande.regleAvant.id !== 'string' || typeof valeurDemandee !== 'string'
    || (typeof demande.alias === 'string' && typeof demande.pseudo === 'string')) {
    throw new Error(`La demande d’ajout ${nature === 'alias' ? 'd’alias' : 'de variante'} est invalide.`)
  }
  const id = demande.regleAvant.id
  if (!Object.hasOwn(corpus.reglesAnon, id)) throw new Error('La règle n’existe plus. Actualisez le corpus avant de recommencer.')
  const regle = corpus.reglesAnon[id]
  const definition = validerDefinitionAnon(regle.entite, regle.pseudos, regle.categorie)
  if (regle.id !== id || JSON.stringify(regle.entite) !== JSON.stringify(definition.entite)
    || JSON.stringify(regle.pseudos) !== JSON.stringify(definition.pseudos) || regle.categorie !== definition.categorie) {
    throw new Error(`La définition doit être normalisée avant d’ajouter ${nature === 'alias' ? 'un alias' : 'une variante'}.`)
  }
  if (empreinteDefinition(regle) !== empreinteDefinition(demande.regleAvant)) {
    throw new Error('La règle a changé. Actualisez le corpus puis rouvrez cette fenêtre.')
  }
  const valeur = valeurDemandee.trim().normalize('NFC')
  if (nature === 'alias') {
    if (!valeur) throw new Error('Saisissez un alias non vide.')
    if (valeur.includes('/')) throw new Error('Un alias ne peut pas contenir « / ». Utilisez un champ par alias.')
    if (regle.entite.some((e) => cle(e) === cle(valeur))) return { regle: structuredClone(regle), ajoute: false }
    const autre = Object.values(corpus.reglesAnon).find((r) => r.id !== id && aliasesCommuns(r.entite, [valeur]))
    if (autre) throw new Error(`« ${valeur} » est déjà un alias de la règle « ${autre.entite.join(' / ')} ».`)
    const apres = validerDefinitionAnon([...regle.entite, valeur], regle.pseudos, regle.categorie)
    regle.entite = apres.entite
    return { regle: structuredClone(regle), ajoute: true }
  }
  if (!valeur) throw new Error('Saisissez un pseudonyme non vide.')
  if (regle.pseudos.some((p) => cle(p) === cle(valeur))) return { regle: structuredClone(regle), ajoute: false }
  const apres = validerDefinitionAnon(regle.entite, [...regle.pseudos, valeur], regle.categorie)
  regle.pseudos = apres.pseudos
  return { regle: structuredClone(regle), ajoute: true }
}
