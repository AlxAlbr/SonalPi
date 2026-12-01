import type { LigneImportCorrespondance } from '../../shared/corpus/importCorrespondances'
import { preparerImportCorrespondances } from '../../shared/corpus/importCorrespondances'
import { construireTableCorrespondance } from '../../shared/corpus/tablesCorrespondance'
import { rapprocherPropositionPredetection } from '../../shared/predetection/propositions'
import type { BilanPredetection, ElementBilanPredetection } from '../../shared/predetection/api'
import type { PropositionVerifiee, ResultatPredetection } from '../../shared/predetection/types'
import type { InstantaneOperationTheme } from '../operationsThemes'
import { preuvePredetectionFraiche } from './analyser'

/** Regroupe des propositions de définition, jamais des identités de personnes. */
export function preparerBilanPredetection(resultat: ResultatPredetection, frais: InstantaneOperationTheme, selection: string[]) {
  const groupes = new Map<string, PropositionVerifiee[]>()
  const cle = (s: string) => s.trim().normalize('NFC').toLocaleLowerCase('fr')
  for (const p of resultat.propositions) {
    const id = JSON.stringify([p.type, p.extraits.map(cle)])
    const groupe = groupes.get(id) ?? []
    groupe.push(p)
    groupes.set(id, groupe)
  }
  const sources = new Map(frais.entretiens.map((e) => [e.id, e]))
  const regles = Object.values(frais.corpus.reglesAnon ?? {})
  const table = construireTableCorrespondance(regles, frais.entretiens.flatMap((e) => e.ok ? [{ id: e.id, data: e.data }] : []), {
    regles: 'toutes', perimetre: 'corpus-entretiens', nature: 'texte', categories: false,
  })
  const inventaireComplet = frais.entretiens.every((e) => e.ok) && !table.diagnostics.some((d) =>
    ['plage-invalide', 'entite-vide', 'definition-locale-invalide', 'definition-corpus-invalide', 'declarations-locales-ambigues'].includes(d.code))
  const locales = table.correspondances.flatMap((r) => r.nature === 'texte' && r.portee === 'texte-local' ? [r] : [])
  const elements: ElementBilanPredetection[] = []
  const lignes: LigneImportCorrespondance[] = []
  for (const groupe of groupes.values()) {
    const p = groupe[0]
    const element: ElementBilanPredetection = {
      id: p.id, classement: groupe.some((q) => q.classement === 'a-examiner') ? 'a-examiner' : p.classement,
      extraits: p.extraits, remplacement: p.remplacement, raison: p.raison,
      origines: groupe.map((q) => ({ entretienId: q.entretienId, preuves: q.preuves })), statut: 'obstacle',
    }
    elements.push(element)
    if (groupe.some((q) => {
      const s = sources.get(q.entretienId)
      return !s?.ok || !preuvePredetectionFraiche(q, s.data.corpsTexte)
    })) { element.motif = 'Le texte a changé ou un extrait n’a pas pu être vérifié.'; continue }
    if (groupe.some((q) => q.avertissements.includes('preuve-absente'))) {
      element.motif = 'Un extrait proposé ne figure pas dans le texte.'; continue
    }
    if (p.type === 'ecarte') { element.statut = 'non-retenu'; continue }
    if (p.type === 'signalement') { element.statut = 'signalement'; continue }
    if (groupe.some((q) => !q.creable)) { element.motif = 'Cette proposition ne peut pas devenir une règle textuelle.'; continue }
    if (new Set(groupe.map((q) => cle(q.remplacement!))).size !== 1) {
      element.classement = 'a-examiner'
      element.motif = 'Plusieurs pseudonymes proposés pour ce nom. Choisissez manuellement les variantes.'
      continue
    }
    const comparaison = rapprocherPropositionPredetection(p, regles, locales)
    if (comparaison.etat === 'existante') { element.statut = 'existante'; continue }
    if (comparaison.etat !== 'nouvelle') {
      element.motif = comparaison.etat === 'conflit-local'
        ? 'Ce nom possède déjà une définition propre à un entretien.' : 'Une règle différente existe déjà pour ce nom.'
      continue
    }
    if (!inventaireComplet) { element.motif = 'Certains entretiens sont indisponibles : les définitions locales ne peuvent pas toutes être vérifiées.'; continue }
    if (resultat.propositions.some((q) => q.type === 'ecarte' && q.extraits.some((e) => cle(e) === cle(p.extraits[0])))) {
      element.classement = 'a-examiner'
      element.raison += ' Ce même texte a été écarté dans un autre contexte : vérifiez chaque occurrence.'
    }
    const [ligne] = preparerImportCorrespondances([{
      id: p.id, fichier: 'Prédétection IA', nature: 'texte', portee: 'corpus',
      entite: p.extraits, pseudos: [p.remplacement], categorie: p.categorie,
    }], regles)
    if (ligne.etat !== 'ajout') { element.motif = 'Cette règle ne peut pas être ajoutée sans modifier une définition existante.'; continue }
    lignes.push(ligne)
    element.motif = 'Enregistrement en attente.'
  }
  const analyses = new Set(resultat.fragments.filter((f) => f.etat === 'analyse' &&
    resultat.fragments.filter((q) => q.entretienId === f.entretienId).every((q) => q.etat === 'analyse')).map((f) => f.entretienId))
  const bilan: BilanPredetection = {
    etat: resultat.etat, reglesCreees: 0, enregistrementNonConfirme: false, entretiensAnalyses: analyses.size,
    entretiensSelectionnes: selection.length, fragmentsAnalyses: resultat.fragments.filter((f) => f.etat === 'analyse').length,
    fragmentsTotal: resultat.fragments.length, entretiensVides: resultat.entretiensVides.length,
    echecsAnalyse: resultat.fragments.filter((f) => f.etat === 'echec').length,
    erreursAnalyse: [...new Set(resultat.fragments.flatMap((f) => f.erreur ? [f.erreur] : []))], elements,
  }
  return { bilan, lignes }
}
