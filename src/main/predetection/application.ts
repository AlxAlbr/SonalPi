import type { CorpusFichier, EntretienFichier, RegleAnon, ResultatMutationAnon } from '../../shared/format'
import { aliasesCommuns } from '../../shared/corpus/definitionsAnon'
import { construireTableCorrespondance } from '../../shared/corpus/tablesCorrespondance'
import { scannerRegleDetaille } from '../../shared/corpus/scanAnon'
import { aplatir, chevauche, plageVersPM } from '../../shared/entretien/anon/anonymisation'
import { appliquerRegleAnonEntretienAvecBilan, bilanAnonVide } from '../../shared/entretien/anon/applicationMasse'
import { empreinteAnon } from '../../shared/entretien/anon/classification'
import { estOrpheline } from '../../shared/entretien/annotation'
import type { ResultatPredetection } from '../../shared/predetection/types'
import { ErreurPredetection } from '../../shared/predetection/types'
import type { CorpusStore } from '../corpusStore'
import type { LigneImportCorrespondance } from '../../shared/corpus/importCorrespondances'
import { empreinteDefinitionsCorrespondance } from '../tablesCorrespondance'

export interface CreationPredetection { elementId: string; regle: RegleAnon }
export type MutationPredetection = (data: EntretienFichier, corpus: CorpusFichier) => ResultatMutationAnon
export interface PosePredetection { regle: RegleAnon; debut: number; fin: number }

/** Le rattachement aux règles créées provient de la mutation, pas d’une égalité d’alias. */
export function enregistrerReglesPredetection(store: CorpusStore, lignes: LigneImportCorrespondance[], empreinte: string, verifier: () => void): CreationPredetection[] {
  verifier()
  store.exigerPredetectionDisponible()
  const creations: CreationPredetection[] = []
  store.importerDefinitionsAnon(lignes, Object.fromEntries(lignes.map((l) => [l.id, 'ajouter'])), empreinte,
    (elementId, regle) => creations.push({ elementId, regle }))
  return creations
}

/** Une preuve répétée dans le fragment ne permet pas de choisir automatiquement ses occurrences. */
export function preparerPosesPredetection(resultat: ResultatPredetection, creations: CreationPredetection[], entretienId: string): PosePredetection[] {
  const propositions = resultat.propositions.filter((p) => p.entretienId === entretienId)
  const poses: PosePredetection[] = []
  const cle = (s?: string) => s?.trim().normalize('NFC').toLocaleLowerCase('fr')
  for (const { regle } of creations) {
    if (regle.pseudos.length !== 1) continue
    for (const p of propositions) {
      if (!p.creable || p.classement !== 'a-remplacer' || p.preuves.length !== 1 ||
        p.extraits.length !== 1 || !regle.entite.includes(p.extraits[0].normalize('NFC')) || cle(p.remplacement) !== cle(regle.pseudos[0])) continue
      const preuve = p.preuves[0]
      const incompatible = propositions.some((q) => q.preuves.some((v) =>
        v.debut < preuve.fin && preuve.debut < v.fin) &&
        (q.type !== 'regle' || q.classement !== 'a-remplacer' || !q.creable ||
          q.preuves.length !== 1 || cle(q.remplacement) !== cle(p.remplacement) || q.extraits[0] !== p.extraits[0]))
      if (!incompatible) poses.push({ regle, debut: preuve.debut, fin: preuve.fin })
    }
  }
  const uniques = [...new Map(poses.map((p) => [`${p.regle.id}:${p.debut}:${p.fin}`, p])).values()]
  return uniques.filter((p) => !uniques.some((q) => p !== q && p.debut < q.fin && q.debut < p.fin))
}

/** Toutes les poses d’un entretien sont préparées sur sa copie fraîche avant une seule écriture. */
export function mutationPredetection(source: EntretienFichier, poses: PosePredetection[], verifier: () => void): MutationPredetection {
  return (data, corpus) => {
    verifier()
    if (JSON.stringify(data.corpsTexte) !== JSON.stringify(source.corpsTexte)) throw new ErreurPredetection('texte-modifie')
    const plat = aplatir(data.corpsTexte)
    const copie = structuredClone(data)
    const actions = bilanAnonVide()
    const table = construireTableCorrespondance(Object.values(corpus.reglesAnon), [{ id: 'cible', data }], {
      regles: 'toutes', perimetre: 'corpus-entretiens', nature: 'texte', categories: false,
    })
    const locales = table.correspondances.flatMap((r) => r.nature === 'texte' && r.portee === 'texte-local' ? [r] : [])
    for (const regle of new Map(poses.map((p) => [p.regle.id, p.regle])).values()) {
      const courante = corpus.reglesAnon[regle.id]
      if (!courante || empreinteDefinitionsCorrespondance({ [regle.id]: courante }) !==
        empreinteDefinitionsCorrespondance({ [regle.id]: regle })) throw new ErreurPredetection('regle-modifiee')
      const collisionPseudo = Object.values(corpus.reglesAnon).some((r) => r.id !== regle.id &&
        r.pseudos.some((p) => regle.pseudos.some((q) => p.normalize('NFC').toLocaleLowerCase('fr') === q.normalize('NFC').toLocaleLowerCase('fr'))))
      if (collisionPseudo || locales.some((l) => aliasesCommuns(l.entite, regle.entite)) || table.diagnostics.length) continue
      const plages = poses.filter((p) => p.regle.id === regle.id).flatMap((p) => {
        const pm = plageVersPM(plat, p.debut, p.fin)
        if (!pm || copie.annotations.some((a) => a.type === 'anon' && !estOrpheline(a) && chevauche(a, pm))) return []
        return [{ ...pm, pseudo: regle.pseudos[0] }]
      })
      if (!plages.length) continue
      const resultat = appliquerRegleAnonEntretienAvecBilan(copie, courante, { plages, empreinte: empreinteAnon(copie, courante) })
      actions.poses += resultat.actions.poses
    }
    verifier()
    data.annotations = copie.annotations
    return { nb: actions.poses, actions }
  }
}

/** Compte seulement les correspondances sans décision dans les photographies connues. */
export function compterAVerifier(regles: RegleAnon[], sources: Array<{ id: string; data: EntretienFichier }>): number {
  const plages = new Set<string>()
  for (const source of sources) for (const regle of regles) {
    for (const p of scannerRegleDetaille(regle, source, 0, false)) if (p.etat === 'non') plages.add(`${source.id}:${p.from}:${p.to}`)
  }
  return plages.size
}
