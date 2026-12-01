import { squeletteCorpus } from '../../src/shared/corpus/squelette'
import { FORMAT_VERSION, type EntretienFichier } from '../../src/shared/format'
import type { PropositionModele } from '../../src/shared/predetection/types'

/** Transcription et candidats entièrement synthétiques, sans accès à un service IA. */
export function fixturePredetection() {
  const texte = 'Jean est le seul vétérinaire du canton. Le mardi, il évoque l’incendie du théâtre.'
  const data: EntretienFichier = {
    formatVersion: FORMAT_VERSION, lastModified: '2026-10-10T00:00:00.000Z',
    corpsTexte: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: texte }] }] },
    annotations: [], ancres: [], participations: [], meta: { valeursGen: {}, audioRef: null },
  }
  const corpus = squeletteCorpus('Prédétection synthétique')
  corpus.membership.e1 = { titre: 'Récit synthétique', date: null, lastModified: data.lastModified }
  corpus.ordreEntretiens = ['e1']
  const propositions: PropositionModele[] = [
    { type: 'regle', classement: 'a-remplacer', extraits: ['Jean'], remplacement: 'Paul', categorie: 'personne', raison: 'Prénom explicitement cité.' },
    { type: 'regle', classement: 'a-examiner', extraits: ['seul vétérinaire du canton'], remplacement: 'professionnel de santé animale de la région', categorie: 'fonction rare', raison: 'Une fonction unique peut identifier son titulaire.' },
    { type: 'ecarte', classement: 'non-retenu', extraits: ['mardi'], categorie: 'date', raison: 'Un jour de semaine sans date ne distingue pas la personne dans ce récit.' },
  ]
  return { corpus, data, propositions }
}
