import { FORMAT_VERSION, type CorpusFichier, type EntretienFichier, type RegleAnon } from '../format'
import { validerDefinitionAnon } from './definitionsAnon'
import { exigerAbsenceSuppressionAnon } from './barriereSuppressionAnon'
import { exigerAbsenceRetraitVarianteAnon } from './barriereRetraitVarianteAnon'
import { aplatir } from '../entretien/anon/anonymisation'
import { textePlage } from '../entretien/anon/classification'
import { validerMemoireLocale, type DefinitionAnonLocale } from '../entretien/anon/definitionsLocales'
import { cleEntite } from '../entretien/anon/brouillonsAnon'

/** Retrait d'un alias d'une règle du corpus.
 *  `conserver` : les passages déjà pseudonymisés sous cet alias le restent,
 *  comme décisions propres à chaque entretien ;
 *  `retirer` : ces décisions sont enlevées et le texte redevient visible. */
export interface DemandeRetraitAliasAnon { regleAvant: RegleAnon; alias: string; mode: 'conserver' | 'retirer' }
export type MotifRefusRetraitAlias = 'source-indisponible' | 'annotations-ambigues' | 'memoire-locale-invalide' | 'definition-locale-differente' | 'brouillon-present'
export interface InventaireRetraitAliasEntretien {
  id: string; titre: string; anonymisees: number; exceptions: number
  /** Extraits des passages concernés, pour le bilan. */
  passages: Array<{ annotationId: string; extrait: string; etat: 'anonymise' | 'exception'; pseudo?: string }>
}
export interface BilanRetraitAliasAnon { decisions: number; anonymisees: number; exceptions: number; entretiens: number; mode: DemandeRetraitAliasAnon['mode'] }
export interface InventaireRetraitAliasAnon {
  demande: DemandeRetraitAliasAnon; regle: RegleAnon; entretiens: InventaireRetraitAliasEntretien[]
  obstacles: Array<{ code: MotifRefusRetraitAlias; entretienId: string; titre: string }>
  bilan: BilanRetraitAliasAnon; faisable: boolean
}
export interface ApercuRetraitAliasAnon extends InventaireRetraitAliasAnon { token: string; applicationDisponible: boolean }
export interface SourceRetraitAliasAnon { id: string; titre: string; data?: EntretienFichier }

const empreinteDefinition = (r: RegleAnon) => JSON.stringify([r.id, r.entite, r.pseudos, r.categorie])

/** Vérifie la demande contre la définition fraîche et renvoie la règle concernée. */
function regleDemandee(corpus: CorpusFichier, demande: DemandeRetraitAliasAnon): RegleAnon {
  if (!demande || !demande.regleAvant || typeof demande.regleAvant.id !== 'string' || typeof demande.alias !== 'string'
    || !['conserver', 'retirer'].includes(demande.mode)) throw new Error('La demande de retrait d’alias est invalide.')
  if (corpus.formatVersion !== FORMAT_VERSION) throw new Error('Cette opération nécessite un corpus V2 compatible.')
  if (corpus.dissociationAnon !== undefined) throw new Error('Une dissociation est engagée. Aucun retrait d’alias autorisé.')
  exigerAbsenceSuppressionAnon(corpus)
  exigerAbsenceRetraitVarianteAnon(corpus)
  const id = demande.regleAvant.id
  if (!Object.hasOwn(corpus.reglesAnon ?? {}, id)) throw new Error('La règle n’existe plus. Actualisez le corpus avant de recommencer.')
  const regle = corpus.reglesAnon[id]
  const definition = validerDefinitionAnon(regle.entite, regle.pseudos, regle.categorie)
  if (JSON.stringify(regle.entite) !== JSON.stringify(definition.entite) || JSON.stringify(regle.pseudos) !== JSON.stringify(definition.pseudos)) {
    throw new Error('La définition doit être normalisée avant de retirer un alias.')
  }
  if (empreinteDefinition(regle) !== empreinteDefinition(demande.regleAvant)) throw new Error('La règle a changé. Actualisez le corpus puis rouvrez cette fenêtre.')
  if (!regle.entite.some((e) => cleEntite(e) === cleEntite(demande.alias))) throw new Error('Cet alias n’appartient plus à la règle.')
  if (regle.entite.length < 2) throw new Error('Une règle garde au moins un alias. Pour la retirer entièrement, utilisez « Supprimer partout » ou « Dissocier ».')
  return regle
}

/** Décisions de la règle posées sur le texte de cet alias : seul le lien explicite et le texte exact comptent. */
function decisionsDeAlias(data: EntretienFichier, regle: RegleAnon, alias: string) {
  const plat = aplatir(data.corpsTexte)
  return data.annotations
    .filter((a) => a.type === 'anon' && a.regle === regle.id && cleEntite(textePlage(plat, a.from, a.to)) === cleEntite(alias))
    .map((a) => ({ annotation: a, extrait: textePlage(plat, a.from, a.to) }))
}

export function inventorierRetraitAliasAnon(corpus: CorpusFichier, sources: SourceRetraitAliasAnon[], demande: DemandeRetraitAliasAnon): InventaireRetraitAliasAnon {
  const regle = structuredClone(regleDemandee(corpus, demande))
  const alias = regle.entite.find((e) => cleEntite(e) === cleEntite(demande.alias))!
  const obstacles: InventaireRetraitAliasAnon['obstacles'] = []
  const entretiens: InventaireRetraitAliasEntretien[] = []
  for (const s of sources) {
    const d = s.data
    if (!d || !Array.isArray(d.annotations)) {
      obstacles.push({ code: 'source-indisponible', entretienId: s.id, titre: s.titre })
      continue
    }
    let decisions: ReturnType<typeof decisionsDeAlias>
    try { decisions = decisionsDeAlias(d, regle, alias) }
    catch { obstacles.push({ code: 'source-indisponible', entretienId: s.id, titre: s.titre }); continue }
    if (!decisions.length) continue
    if (new Set(d.annotations.map((a) => a.id)).size !== d.annotations.length || d.annotations.some((a) => typeof a.id !== 'string' || !a.id.trim())) {
      obstacles.push({ code: 'annotations-ambigues', entretienId: s.id, titre: s.titre })
    }
    if (demande.mode === 'conserver') {
      // La définition locale créée ne doit ni écraser ni fusionner une mémoire existante.
      let memoire: DefinitionAnonLocale[] = []
      try { memoire = validerMemoireLocale(d.definitionsAnonLocales ?? []) }
      catch { obstacles.push({ code: 'memoire-locale-invalide', entretienId: s.id, titre: s.titre }) }
      const existante = memoire.find((m) => m.entite.some((e) => cleEntite(e) === cleEntite(alias)))
      if (existante && (existante.entite.length !== 1 || JSON.stringify(existante.pseudos) !== JSON.stringify(regle.pseudos))) {
        obstacles.push({ code: 'definition-locale-differente', entretienId: s.id, titre: s.titre })
      }
      if ((d.brouillonsAnon ?? []).some((b) => cleEntite(b.entite) === cleEntite(alias))) {
        obstacles.push({ code: 'brouillon-present', entretienId: s.id, titre: s.titre })
      }
    }
    entretiens.push({
      id: s.id, titre: s.titre,
      anonymisees: decisions.filter((x) => x.annotation.etat !== 'exception').length,
      exceptions: decisions.filter((x) => x.annotation.etat === 'exception').length,
      passages: decisions.slice(0, 50).map((x) => ({ annotationId: x.annotation.id, extrait: x.extrait.slice(0, 200),
        etat: x.annotation.etat === 'exception' ? 'exception' : 'anonymise', ...(x.annotation.pseudo ? { pseudo: x.annotation.pseudo } : {}) })),
    })
  }
  const bilan: BilanRetraitAliasAnon = { decisions: 0, anonymisees: 0, exceptions: 0, entretiens: entretiens.length, mode: demande.mode }
  for (const e of entretiens) { bilan.anonymisees += e.anonymisees; bilan.exceptions += e.exceptions }
  bilan.decisions = bilan.anonymisees + bilan.exceptions
  return { demande: { regleAvant: structuredClone(demande.regleAvant), alias, mode: demande.mode }, regle, entretiens, obstacles, bilan, faisable: obstacles.length === 0 }
}

/** Prépare les écritures : entretiens concernés puis règle sans l'alias. */
export function preparerRetraitAliasAnon(corpus: CorpusFichier, sources: SourceRetraitAliasAnon[], demande: DemandeRetraitAliasAnon) {
  const inventaire = inventorierRetraitAliasAnon(corpus, sources, demande)
  if (!inventaire.faisable) throw new Error('Résolvez les obstacles du bilan avant de retirer l’alias. Aucune modification préparée.')
  const { regle } = inventaire
  const alias = inventaire.demande.alias
  const entretiens: Array<{ id: string; avant: EntretienFichier; apres: EntretienFichier }> = []
  for (const e of inventaire.entretiens) {
    const avant = sources.find((s) => s.id === e.id)!.data!
    const apres = structuredClone(avant)
    const cibles = new Set(decisionsDeAlias(apres, regle, alias).map((x) => x.annotation.id))
    if (demande.mode === 'retirer') {
      apres.annotations = apres.annotations.filter((a) => !cibles.has(a.id))
    } else {
      for (const a of apres.annotations) if (cibles.has(a.id)) delete a.regle
      const memoire = apres.definitionsAnonLocales ?? []
      if (!memoire.some((m) => m.entite.some((x) => cleEntite(x) === cleEntite(alias)))) {
        memoire.push({ entite: [alias], pseudos: [...regle.pseudos], ...(regle.categorie ? { categorie: regle.categorie } : {}), etat: 'declaration' })
      }
      apres.definitionsAnonLocales = validerMemoireLocale(memoire)
    }
    entretiens.push({ id: e.id, avant: structuredClone(avant), apres })
  }
  const corpusApres = structuredClone(corpus)
  const regleApres = corpusApres.reglesAnon[regle.id]
  regleApres.entite = validerDefinitionAnon(regleApres.entite.filter((x) => cleEntite(x) !== cleEntite(alias)), regleApres.pseudos, regleApres.categorie).entite
  return { inventaire, corpusApres, entretiens, bilan: inventaire.bilan }
}
