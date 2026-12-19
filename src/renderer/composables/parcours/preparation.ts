import { cibleOutilVolet, consigneOutilVolet, type OutilVolet } from '../entretien/ongletsEntretien'
import type { Ref } from 'vue'
import type { EntretienRef, Note } from '../../../shared/format'
import type { TableauBord } from '../../../shared/corpus/tableaubord'
import type { ResumeDocumentCadre } from '../../../shared/docsCadre'
import {
  entretienPreparationPresent,
  guideDemoPresent,
  notePreparationPresente,
  problematiqueRenseignee,
} from './predicatsPreparation'
import type { DefinitionParcours, EtapePasAPas } from './types'
import type { VueApplication } from '../espaces'

export interface DepsParcoursPreparation {
  vue: Ref<VueApplication>
  outilDroitVisible: Readonly<Ref<OutilVolet | null>>
  ouvertId: Ref<string | null>
  membership: Ref<Record<string, EntretienRef>>
  notes: Ref<Note[]>
  tableaubord: Ref<TableauBord | null>
  tableauBordOuverts: Readonly<Ref<boolean>>
  docsCadreOuverts: Readonly<Ref<boolean>>
  documentsProjet: Ref<ResumeDocumentCadre[]>
  idEntretien: () => string | null
}

/** Définit les gestes de préparation du suivi et des documents du projet. */
export function creerParcoursPreparation(deps: DepsParcoursPreparation): DefinitionParcours {
  const etapes: EtapePasAPas[] = [
    {
      id: 'organiser-suivi',
      titre: 'Organiser le suivi',
      cible: () => {
        if (!deps.tableauBordOuverts.value) {
          return deps.vue.value === 'preparer'
            ? '[data-tour="ouvrir-tableau-bord"]'
            : '[data-tour="ouvrir-preparer"]'
        }
        if (!document.querySelector('[data-tour="formulaire-cellule-tableau"]')) {
          return '[data-tour="cellule-problematique"]'
        }
        return '[data-tour="note-cellule-tableau"]'
      },
      panneau: true,
      panneauAvecTrou: true,
      panneauSur: ['tableau-bord'],
      fait: () => problematiqueRenseignee(deps.tableaubord.value),
      texte: () => {
        if (!deps.tableauBordOuverts.value) {
          return deps.vue.value === 'preparer'
            ? 'Ouvrez l’onglet « Tableau de bord ».'
            : 'Ouvrez « Préparer et suivre » depuis la barre de navigation.'
        }
        if (!document.querySelector('[data-tour="formulaire-cellule-tableau"]')) {
          return 'Ouvrez la cellule traversante « Problématique ».'
        }
        return 'Saisissez une courte problématique, puis cliquez sur « Appliquer ».'
      },
      fini: () => 'La problématique est maintenant visible dans le suivi du projet.',
    },
    {
      id: 'documents-cadre',
      titre: 'Ajouter les documents du projet',
      cible: () => {
        if (deps.docsCadreOuverts.value) return '[data-tour="ajouter-document-cadre"]'
        return deps.vue.value === 'preparer'
          ? '[data-tour="ouvrir-docs-cadre"]'
          : '[data-tour="ouvrir-preparer"]'
      },
      panneau: true,
      panneauAvecTrou: true,
      panneauSur: ['docs-cadre'],
      fait: () => guideDemoPresent(deps.documentsProjet.value),
      texte: () => {
        if (deps.docsCadreOuverts.value) {
          return 'Ajoutez docs/Guide-entretien-demo.txt depuis les sources de démonstration et vérifiez sa présence dans « Documents du projet ».'
        }
        return deps.vue.value === 'preparer'
          ? 'Ouvrez l’onglet « Documents du projet ».'
          : 'Ouvrez « Préparer et suivre », puis l’onglet « Documents du projet ».'
      },
      explication: () => 'Ce document devient un document du projet ; les documents exemples restent une catégorie distincte.',
      fichiersExercice: () => deps.docsCadreOuverts.value
        ? { dossier: 'documents', libelle: 'Ouvrir le dossier du guide d’entretien' }
        : null,
      fini: () => 'Le guide d’entretien fait maintenant partie des documents du projet.',
    },
    {
      id: 'entretien-preparatoire',
      titre: 'Créer l’entretien préparatoire',
      cible: () => {
        if (!document.querySelector('.modale-ajout')) return '[data-tour="ajouter-entretien"]'
        if (!document.querySelector('[data-tour="titre-entretien-vide"]')) return '[data-tour="valider"]'
        return '[data-tour="titre-entretien-vide"]'
      },
      fait: () => entretienPreparationPresent(deps.idEntretien(), deps.membership.value),
      texte: () => document.querySelector('.modale-ajout')
        ? 'Laissez les deux zones de fichiers vides, nommez l’entretien « Entretien préparatoire », puis validez.'
        : 'Cliquez sur « + Ajouter un entretien » pour préparer un entretien sans audio ni transcription.',
      explication: () => 'L’audio et la transcription pourront être assignés plus tard depuis les métadonnées.',
      fini: () => 'L’entretien est prêt à recevoir vos questions et hypothèses avant la collecte.',
    },
    {
      id: 'note-preparation',
      titre: 'Écrire une note de préparation',
      requiere: 'entretien-preparatoire',
      cible: () => {
        const id = deps.idEntretien()
        if (deps.vue.value !== 'entretien') return id ? `[data-entretien-id="${id}"] .crayon` : null
        const modale = document.querySelector('.modale-note')
        if (!modale) return deps.outilDroitVisible.value === 'notes'
          ? '.ouvrir-nouvelle-note'
          : cibleOutilVolet('notes')
        const titre = (modale.querySelector('.champ-titre-note input') as HTMLInputElement | null)?.value.trim()
        if (titre !== 'Avant l’entretien') return '.modale-note .champ-titre-note input'
        const corps = modale.querySelector('.zone-corps-note')?.textContent?.trim()
        return corps ? '.modale-note-pied .principal' : '.modale-note .zone-corps-note'
      },
      panneau: true,
      panneauAvecTrou: true,
      panneauSur: ['entretien'],
      fait: () => deps.ouvertId.value === deps.idEntretien() && notePreparationPresente(deps.notes.value),
      texte: () => {
        if (deps.vue.value !== 'entretien') return 'Ouvrez l’entretien préparatoire avec le crayon de sa carte.'
        if (deps.outilDroitVisible.value !== 'notes') return `${consigneOutilVolet('notes')}.`
        if (!document.querySelector('.modale-note')) return 'Cliquez sur « + Créer une note ».'
        return 'Intitulez-la « Avant l’entretien », ajoutez une question ou une hypothèse, puis validez.'
      },
      vueFin: 'entretien',
      fini: () => 'Votre préparation est consignée. Vous pourrez assigner l’audio et le SRT après la collecte.',
    },
  ]

  return {
    id: 'preparation',
    titre: 'Préparer et suivre',
    resume: 'Organiser le terrain et les documents du projet.',
    disponible: () => true,
    etapes,
  }
}
