<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, toRaw, watch } from 'vue'
import { entretiens, incertitude, interruption, lectureImpossible, nombre, suiviAbsent } from '../../../messagesPseudonymisation'
import { vDialogueAnon } from '../dialoguesAnon'
import { OPTIONS_TABLE_DEFAUT, aplatirTableV1, type ApercuExportCorrespondance } from '../../../../shared/corpus/tablesCorrespondance'
import type { CibleImportCorrespondance, ChoixCibleCorrespondance, EtatPseudoImporte } from '../../../../shared/corpus/importCorrespondancesEntretiens'
import type { ApercuImportCorrespondance, ChoixImportCorrespondance, CorrectionCorrespondance, DocumentCorrespondance, BilanImportCorrespondance, SuiviImportCorrespondances } from '../../../../shared/corpus/importCorrespondances'
const props = defineProps<{ mode: 'import' | 'export'; importDisponible: boolean; repriseDisponible: boolean }>()
const emit = defineEmits<{ fermer: []; importe: [message: string]; repris: []; activite: [enCours: boolean] }>()
const options = reactive({ ...OPTIONS_TABLE_DEFAUT })
const exportApercu = ref<ApercuExportCorrespondance | null>(null)
const importApercu = ref<ApercuImportCorrespondance | null>(null)
const suivi = ref<SuiviImportCorrespondances | null>(null)
const suiviIndisponible = ref(true)
const repriseConfirmee = ref(false)
const etatsReprise = { 'a-faire': 'À reprendre', envoi: 'À vérifier', confirme: 'Enregistré', garde: 'Inchangé' }
const documents = ref<DocumentCorrespondance[]>([])
const choix = ref<Record<string, ChoixImportCorrespondance>>({})
const decisionsCibles = ref<Record<string, { selection: boolean; action: ChoixCibleCorrespondance['action']; etat?: EtatPseudoImporte }>>({})
const ciblesConfirmees = ref(false)
const lignesParId = computed(() => new Map(importApercu.value?.lignes.map((l) => [l.id, l]) ?? []))
const ciblesParId = computed(() => new Map(importApercu.value?.cibles?.map((c) => [c.id, c]) ?? []))
const choixCibles = computed<ChoixCibleCorrespondance[]>(() => Object.entries(decisionsCibles.value).filter(([, c]) => c.selection).map(([cibleId, c]) => ({ cibleId, action: c.action, ...(c.etat ? { etat: c.etat } : {}) })))
const editions = ref<Record<string, { entite: string; pseudos: string; categorie: string }>>({})
const corrections = ref<Record<string, CorrectionCorrespondance>>({})
const correctionsValidees = ref<Record<string, CorrectionCorrespondance>>({})
const confidentiel = ref(false)
const limites = ref(false)
const v1 = ref(false)
const enCours = ref(false)
const erreur = ref<string | null>(null)
const message = ref<string | null>(null)
const boite = ref<HTMLDivElement | null>(null)
let generation = 0
let vivant = true
const nonConvertibles = computed(() => exportApercu.value?.table.correspondances.filter(r => r.nature === 'texte' && !r.pseudos.length && !r.usages.some(u => u.pseudos.length)) ?? [])
const resume = computed(() => {
  const lignes = importApercu.value?.lignes ?? []
  const ajouts = lignes.filter(l => choix.value[l.id] === 'ajouter').length
  const conflits = lignes.filter(l => l.etat === 'divergence').length
  const ignores = lignes.filter(l => choix.value[l.id] === 'ignorer' && l.etat !== 'hors-perimetre').length
  return [ajouts && nombre(ajouts, 'ajout'), conflits && nombre(conflits, 'conflit'), ignores && nombre(ignores, 'ligne ignorée', 'lignes ignorées')].filter(Boolean).join(' · ')
})
const ciblesRetenues = computed(() => choixCibles.value.flatMap(c => ciblesParId.value.get(c.cibleId) ?? []))
const nbEntretiens = computed(() => new Set(ciblesRetenues.value.map(c => c.entretienId)).size)
const limiteDepassee = computed(() => nbEntretiens.value > (importApercu.value?.limiteEntretiens ?? Infinity))
const selection = computed(() => {
  const lignes = ciblesRetenues.value
  const locuteurs = lignes.filter(c => c.nature === 'locuteur').length
  const regles = lignes.length - locuteurs
  return [entretiens(nbEntretiens.value), regles && nombre(regles, 'règle'), locuteurs && nombre(locuteurs, 'pseudonyme de locuteur', 'pseudonymes de locuteurs')].filter(Boolean).join(' · ')
})
const motifs: Record<string, string> = {
  'plage-invalide': 'Passage illisible', 'entite-vide': 'Nom manquant', 'pseudo-inexploitable': 'Pseudonyme inutilisable',
  'definition-corpus-invalide': 'Règle du corpus invalide', 'definition-locale-invalide': 'Règle d’entretien invalide',
  'libelle-locuteur-invalide': 'Nom de locuteur invalide', 'reference-corpus-non-resolue': 'Règle introuvable',
  'variante-hors-definition': 'Variante inconnue', 'entite-hors-regle': 'Nom absent de la règle',
  'brouillon-definition-divergente': 'Brouillon différent de la règle', 'declarations-locales-ambigues': 'Plusieurs règles possibles',
}
const exportPartiel = computed(() => !!exportApercu.value && (exportApercu.value.indisponibles.length > 0 || exportApercu.value.table.diagnostics.length > 0))
const exportPossible = computed(() => !enCours.value && !!exportApercu.value?.table.correspondances.length && confidentiel.value && (!exportPartiel.value || limites.value))
const importPossible = computed(() => !enCours.value && !limiteDepassee.value && !suivi.value && !suiviIndisponible.value && props.importDisponible && !Object.keys(corrections.value).length && !!importApercu.value &&
  (importApercu.value.lignes.some((l) => choix.value[l.id] !== 'ignorer') || choixCibles.value.length > 0) &&
  (!choixCibles.value.length || (ciblesConfirmees.value && choixCibles.value.every((c) => ciblesParId.value.get(c.cibleId)?.nature !== 'locuteur' || !!c.etat))))
const effectifs = computed(() => {
  const lignes = exportApercu.value?.table.correspondances ?? []
  return { corpus: lignes.filter((r) => r.nature === 'texte' && r.portee === 'corpus').length, locaux: lignes.filter((r) => r.nature === 'texte' && r.portee === 'texte-local').length, locuteurs: lignes.filter((r) => r.nature === 'locuteur').length }
})
const libellesChoix = { ignorer: 'Ignorer', ajouter: 'Ajouter la règle', variante: 'Variante compatible', remplacer: 'Remplacer la règle' }
const afficher = (v: unknown): string => typeof v === 'string' ? v : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v.join(' / ') : JSON.stringify(v) ?? ''
function nomCible(c: CibleImportCorrespondance): string {
  const ligne = lignesParId.value.get(c.ligneId)
  return `${c.titre} — ${c.nature === 'locuteur' ? `${c.nom}, locuteur ${c.locuteurIndex}` : afficher(ligne?.entite)} → ${afficher(ligne?.pseudos)} · ${ligne?.fichier ?? ''}`
}
function activite(valeur: boolean) { if (!vivant) return; enCours.value = valeur; emit('activite', valeur) }
async function actualiserExport() {
  if (props.mode !== 'export') return
  if (options.nature !== 'texte') options.perimetre = 'corpus-entretiens'
  const capture = ++generation
  exportApercu.value = null; limites.value = false; confidentiel.value = false; v1.value = false; erreur.value = null; message.value = null
  activite(true)
  try {
    const resultat = await window.sonal.corpus.apercuExportCorrespondances({ ...toRaw(options) })
    if (vivant && capture === generation) exportApercu.value = resultat
  } catch (e) { if (vivant && capture === generation) erreur.value = 'Lecture impossible. Vérifiez l’accès aux fichiers.' }
  finally { if (capture === generation) activite(false) }
}
async function exporter(format: 'v2' | 'v1') {
  if (!exportPossible.value || !exportApercu.value || (format === 'v1' && !v1.value)) return
  activite(true); erreur.value = null; message.value = null
  try {
    const resultat = await window.sonal.corpus.exporterCorrespondances(exportApercu.value.token, format, confidentiel.value, limites.value, v1.value)
    if (vivant && !resultat.annule) message.value = 'Fichier exporté.'
  } catch (e) { if (vivant) erreur.value = 'Export non confirmé. Vérifiez le fichier de destination.' }
  finally { activite(false) }
}
async function choisirFichiers(e: Event) {
  if (suivi.value || suiviIndisponible.value) return
  const fichiers = [...((e.target as HTMLInputElement).files ?? [])]
  if (!fichiers.length || enCours.value) return
  importApercu.value = null; documents.value = []; message.value = null
  if (fichiers.length > 20 || fichiers.reduce((n, f) => n + f.size, 0) > 8 * 1024 * 1024) { erreur.value = '20 fichiers et 8 Mio maximum.'; return }
  activite(true); erreur.value = null
  try {
    documents.value = await Promise.all(fichiers.map(async (f) => ({ nom: f.name, texte: await f.text() })))
    corrections.value = {}
    correctionsValidees.value = {}
    await analyserImport()
  } catch (e) { if (vivant) erreur.value = 'Lecture impossible. Vérifiez l’accès aux fichiers.' }
  finally { activite(false) }
}
async function analyserImport() {
  if (!documents.value.length || suivi.value || suiviIndisponible.value) return
  activite(true); erreur.value = null; message.value = null
  importApercu.value = null
  try {
    const toutes = { ...correctionsValidees.value }
    for (const [id, correction] of Object.entries(corrections.value)) toutes[id] = { ...toutes[id], ...correction }
    const resultat = await window.sonal.corpus.apercuImportCorrespondances(JSON.parse(JSON.stringify(documents.value)), JSON.parse(JSON.stringify(Object.values(toutes))))
    if (!vivant) return
    if (Object.keys(corrections.value).length) message.value = 'Corrections vérifiées. Refaites vos choix.'
    importApercu.value = resultat
    decisionsCibles.value = Object.fromEntries((resultat.cibles ?? []).map((c) => [c.id, { selection: false, action: c.actionsPossibles[0] ?? 'ajouter', etat: c.etatPropose }]))
    ciblesConfirmees.value = false
    correctionsValidees.value = toutes
    choix.value = Object.fromEntries(resultat.lignes.map((l) => [l.id, l.defaut]))
    editions.value = Object.fromEntries(resultat.lignes.map((l) => [l.id, { entite: afficher(l.entite), pseudos: afficher(l.pseudos), categorie: typeof l.categorie === 'string' ? l.categorie : '' }]))
    corrections.value = {}
  } catch (e) { if (vivant) erreur.value = 'Aperçu impossible. Vérifiez le format des fichiers et l’accès au corpus.' }
  finally { activite(false) }
}
function corriger(id: string, champ: 'entite' | 'pseudos' | 'categorie') {
  const valeur = editions.value[id][champ]
  corrections.value[id] = { ...corrections.value[id], id, [champ]: champ === 'pseudos' ? valeur.split('/').map((v) => v.trim()) : valeur }
}
async function importer() {
  if (!importPossible.value || !importApercu.value) return
  activite(true); erreur.value = null
  const token = importApercu.value.token
  importApercu.value = null
  try {
    const bilan = await window.sonal.corpus.importerCorrespondances(token, { ...toRaw(choix.value) }, JSON.parse(JSON.stringify(choixCibles.value)), ciblesConfirmees.value)
    annoncerImport(bilan)
  } catch (e) {
    if (vivant) { erreur.value = 'Import non confirmé. Vérifiez les règles et les entretiens avant de continuer.'; await chargerSuivi() }
  } finally { activite(false) }
}
function annoncerImport(bilan: BilanImportCorrespondance) {
  if (!vivant) return
  const e = bilan.entretiens
  const effectifs = [bilan.ajouts && nombre(bilan.ajouts, 'ajout'), bilan.variantes && nombre(bilan.variantes, 'variante ajoutée', 'variantes ajoutées'),
    bilan.remplacements && nombre(bilan.remplacements, 'règle remplacée', 'règles remplacées'), bilan.ignores && nombre(bilan.ignores, 'ligne ignorée', 'lignes ignorées'),
    e?.definitionsLocales && nombre(e.definitionsLocales, 'règle d’entretien', 'règles d’entretien'), e?.locuteurs && nombre(e.locuteurs, 'pseudonyme de locuteur', 'pseudonymes de locuteurs'),
    e?.entretiens ? entretiens(e.entretiens) + ' mis à jour' : 'aucun entretien modifié']
  emit('importe', 'Import terminé : ' + effectifs.filter(Boolean).join(' · ') + '.')
}
async function chargerSuivi() {
  repriseConfirmee.value = false
  suiviIndisponible.value = true
  const capture = ++generation
  try {
    const resultat = await window.sonal.corpus.suiviImportCorrespondances()
    if (!vivant || capture !== generation) return
    if (suivi.value && resultat?.operationId !== suivi.value.operationId) { erreur.value = suiviAbsent; return }
    suivi.value = resultat
    suiviIndisponible.value = false
    if (resultat) { importApercu.value = null; message.value = null }
  } catch { if (vivant && capture === generation) erreur.value = lectureImpossible }
}
async function actualiserSuivi() {
  if (enCours.value) return
  activite(true); erreur.value = null
  try { await chargerSuivi() } finally { activite(false) }
}
async function reprendre() {
  if (enCours.value || !props.repriseDisponible || !suivi.value || suiviIndisponible.value || !repriseConfirmee.value) return
  const operationId = suivi.value.operationId
  repriseConfirmee.value = false
  activite(true); erreur.value = null
  try {
    const bilan = await window.sonal.corpus.reprendreImportCorrespondances(operationId, true)
    if (vivant) emit('repris')
    annoncerImport(bilan)
  }
  catch (e) {
    if (vivant) { erreur.value = 'Reprise interrompue. Vérifiez les entretiens avant de continuer.'; await chargerSuivi() }
  } finally { activite(false) }
}
watch([choix, decisionsCibles, () => props.importDisponible], () => { ciblesConfirmees.value = false }, { deep: true, flush: 'sync' })
watch(() => props.repriseDisponible, () => { repriseConfirmee.value = false }, { flush: 'sync' })
watch(enCours, async (occupe) => { await nextTick(); if (vivant && occupe) boite.value?.focus() })
watch(options, () => { void actualiserExport() }, { deep: true })
onMounted(() => { if (props.mode === 'export') void actualiserExport(); else void actualiserSuivi() })
onUnmounted(() => { generation++; vivant = false; emit('activite', false) })
</script>

<template>
  <div class="echanges-fond" role="dialog" aria-modal="true" aria-labelledby="echanges-titre" @keydown.esc.stop.prevent="!enCours && emit('fermer')">
    <div ref="boite" v-dialogue-anon class="echanges-boite" tabindex="-1" :aria-busy="enCours">
      <header><h3 id="echanges-titre">{{ mode === 'export' ? 'Exporter les correspondances' : 'Importer les correspondances' }}</h3><button :disabled="enCours" aria-label="Fermer les échanges" @click="emit('fermer')">Fermer</button></header>
      <p class="attention">Ce fichier contient les noms d’origine. Gardez-le confidentiel.</p>
      <template v-if="mode === 'export'">
        <div class="options">
          <label>Règles<select v-model="options.regles" :disabled="enCours"><option value="utilisees">Seulement utilisées</option><option value="toutes">Toutes, même inutilisées</option></select></label>
          <label>Nature<select v-model="options.nature" :disabled="enCours"><option value="texte-locuteurs">Texte et locuteurs</option><option value="texte">Texte uniquement</option><option value="locuteurs">Locuteurs uniquement</option></select></label>
          <label>Périmètre<select v-model="options.perimetre" :disabled="enCours || options.nature !== 'texte'"><option value="corpus-entretiens">Corpus et entretiens</option><option value="corpus">Corpus uniquement</option></select></label>
          <label><input v-model="options.categories" type="checkbox" :disabled="enCours" /> Inclure les catégories disponibles</label>
        </div>
        <p v-if="options.nature !== 'texte'">Les locuteurs imposent la lecture des entretiens, même sans tour de parole.</p>
        <p v-if="exportApercu?.lecture === 'miroir'" class="attention">La copie de cet ordinateur peut différer de la version en ligne. Les modifications non enregistrées sont exclues.</p>
        <template v-if="exportApercu">
          <p>{{ [effectifs.corpus && nombre(effectifs.corpus, 'règle du corpus', 'règles du corpus'), effectifs.locaux && nombre(effectifs.locaux, 'règle d’entretien', 'règles d’entretien'), effectifs.locuteurs && nombre(effectifs.locuteurs, 'locuteur')].filter(Boolean).join(' · ') || 'Aucune correspondance à exporter.' }}</p>
          <div class="liste"><table><thead><tr><th>Provenance</th><th>Original</th><th>Pseudonymes</th><th>Entretiens / catégorie</th></tr></thead><tbody>
            <tr v-for="(r, i) in exportApercu.table.correspondances" :key="i"><td>{{ r.nature === 'locuteur' ? 'Locuteur' : r.portee === 'corpus' ? 'Corpus' : 'Entretien' }}</td><td>{{ r.nature === 'locuteur' ? r.nom : r.entite.join(' / ') }}</td><td>{{ r.nature === 'locuteur' ? r.pseudo : r.pseudos.join(' / ') }}<small v-if="r.nature === 'texte' && r.usages.length">Choisis : {{ r.usages.flatMap(u => u.pseudos).join(' / ') }}</small></td><td>{{ r.nature === 'locuteur' ? r.origines.length : r.usages.length }}<small v-if="r.nature === 'texte'">{{ r.categorie }}</small></td></tr>
          </tbody></table></div>
          <details v-if="exportApercu.table.divergencesLocuteurs.length"><summary>{{ nombre(exportApercu.table.divergencesLocuteurs.length, 'locuteur avec plusieurs pseudonymes', 'locuteurs avec plusieurs pseudonymes') }}</summary><p v-for="(d, i) in exportApercu.table.divergencesLocuteurs" :key="i">{{ d.nature === 'locuteur' ? 'Même personne' : 'Même nom' }} : {{ d.pseudos.join(' / ') }} — {{ entretiens(d.entretiens.length) }}.</p></details>
          <details v-if="exportPartiel"><summary>Export incomplet : {{ [exportApercu.indisponibles.length && nombre(exportApercu.indisponibles.length, 'entretien manquant', 'entretiens manquants'), exportApercu.table.diagnostics.length && nombre(exportApercu.table.diagnostics.length, 'élément à vérifier', 'éléments à vérifier')].filter(Boolean).join(' · ') }}</summary>
            <p v-for="e in exportApercu.indisponibles" :key="e.id">{{ e.titre }} : non lu.</p>
            <p v-for="(d, i) in exportApercu.table.diagnostics" :key="i">{{ motifs[d.code] || 'Correspondance à vérifier' }}</p>
          </details>
          <label v-if="exportPartiel"><input v-model="limites" type="checkbox" /> J’accepte cet export incomplet.</label>
          <label><input v-model="confidentiel" type="checkbox" /> Je comprends que le fichier contient les identités originales.</label>
          <details><summary>Export compatible V1 — limites</summary><p>La V1 ne distingue pas les locuteurs des règles de texte. La portée, les décisions et la provenance sont perdues. Certaines catégories peuvent manquer. {{ nombre(aplatirTableV1(exportApercu.table).length, 'ligne convertie', 'lignes converties') }}.</p>
            <p v-for="(r, i) in nonConvertibles" :key="i">{{ r.nature === 'texte' ? r.entite.join(' / ') : r.nom }} : non convertible sans pseudonyme.</p>
            <label><input v-model="v1" type="checkbox" /> J’accepte les pertes et ambiguïtés du format V1.</label></details>
        </template>
        <div class="actions"><button :disabled="enCours" @click="actualiserExport">Recalculer l’aperçu</button><button :disabled="!exportPossible" @click="exporter('v2')">Exporter V2</button><button :disabled="!exportPossible || !v1" @click="exporter('v1')">Export compatible V1</button></div>
      </template>
      <template v-else>
        <section v-if="suivi" aria-labelledby="reprise-titre">
          <h4 id="reprise-titre">Import à terminer</h4>
          <p role="status">{{ suiviIndisponible ? 'Dernier état connu : ' : '' }}{{ nombre(suivi.confirmes, 'fichier enregistré', 'fichiers enregistrés') }}, {{ suivi.restants }} à vérifier. <strong v-if="suivi.indeterminee">{{ incertitude }}</strong></p>
          <p>Les changements déjà enregistrés sont conservés. Terminez cet import pour pouvoir modifier à nouveau le corpus.</p>
          <details><summary>Voir le détail</summary>
            <p v-if="suivi.definitionsCorpus">Les règles du corpus sont aussi concernées.</p>
            <p v-if="suivi.bilanPrevu.entretiens">{{ nombre(suivi.bilanPrevu.entretiens.definitionsLocales, 'règle d’entretien', 'règles d’entretien') }} · {{ nombre(suivi.bilanPrevu.entretiens.locuteurs, 'locuteur') }}</p>
            <ul><li v-for="c in suivi.cibles" :key="c.entretienId">{{ c.titre }} — {{ etatsReprise[c.etat] }}</li></ul>
          </details>
          <details><summary>Informations pour l’assistance</summary>
          <p class="attention">Après un arrêt brutal, des verrous peuvent rester tenus. Vérifiez les autres postes et faites libérer les verrous par leur détenteur ou l’administrateur. Le même compte Nextcloud peut être actif ailleurs : aucun verrou natif n’est forcé ni libéré automatiquement.</p>
          <p>La reprise relit tout le lot et refuse un contenu modifié, même déjà confirmé. En cas de refus concurrent, conservez ce suivi et faites examiner le conflit ; n’écrasez pas le fichier pour contourner le contrôle.</p>
          </details>
          <p v-if="!importDisponible && repriseDisponible">Vérifiez votre connexion avant de terminer l’import.</p>
          <label><input v-model="repriseConfirmee" type="checkbox" :disabled="enCours || suiviIndisponible || !repriseDisponible" /> Je souhaite terminer l’import. Les fichiers déjà enregistrés ne seront pas renvoyés.</label>
          <button :disabled="enCours || suiviIndisponible || !repriseDisponible || !repriseConfirmee" @click="reprendre">Reprendre l’import</button>
        </section>
        <button v-if="suivi || suiviIndisponible" :disabled="enCours" @click="actualiserSuivi">Vérifier l’état</button>
        <template v-if="!suivi && !suiviIndisponible">
        <p>L’import ajoute des règles sans modifier les passages du texte. Choisissez séparément les entretiens et les locuteurs.</p>
        <label>Fichiers JSON<input type="file" accept=".json,application/json" multiple :disabled="enCours" @change="choisirFichiers" /></label>
        <p v-if="importApercu?.lecture === 'miroir'">La copie de cet ordinateur peut différer de la version en ligne. Seules les règles du corpus peuvent être importées.</p>
        <p v-if="importApercu?.lecture === 'gitlab'">Fermez les entretiens sélectionnés. Si les données ont changé, il faudra revoir vos choix.</p>
        <p v-if="importApercu?.lecture === 'webdav'">Fermez tous les entretiens sur ce poste, y compris ceux à récupérer. {{ interruption }}</p>
        <p v-if="!importDisponible">Vous pouvez consulter le fichier, mais pas l’importer.</p>
        <p v-if="resume" role="status">{{ resume }}</p>
        <div v-if="importApercu" class="liste"><table><thead><tr><th>État / source</th><th>Définition</th><th>Décision</th></tr></thead><tbody><tr v-for="l in importApercu.lignes" :key="l.id">
          <td>{{ l.etat === 'hors-perimetre' ? 'Par entretien' : l.etat === 'divergence' ? 'Conflit' : l.etat }}<small>{{ l.fichier }} · {{ l.nature === 'locuteur' ? 'Locuteur' : l.portee === 'texte-local' ? 'Entretien' : 'Corpus' }}</small></td>
          <td><template v-if="l.nature === 'texte' && !l.erreur"><label>Alias<input v-model="editions[l.id].entite" :disabled="enCours" @input="corriger(l.id, 'entite')" /></label><label>Pseudos (séparés par /)<input v-model="editions[l.id].pseudos" :disabled="enCours" @input="corriger(l.id, 'pseudos')" /></label><label>Catégorie<input v-model="editions[l.id].categorie" :disabled="enCours" @input="corriger(l.id, 'categorie')" /></label></template><template v-else>{{ afficher(l.entite) }} → {{ afficher(l.pseudos) }}</template><small v-if="l.entretiensOrigine?.length">Entretiens d’origine : {{ l.entretiensOrigine.length }}</small><small>{{ l.motif }}</small></td>
          <td><small v-if="l.etat === 'hors-perimetre'">{{ importApercu.lecture !== 'miroir' ? 'Choisissez les entretiens ci-dessous.' : 'Choix par entretien indisponible.' }}</small><select v-else v-model="choix[l.id]" :disabled="enCours || !importDisponible || l.choix.length === 1" aria-label="Résolution de la ligne"><option v-for="c in l.choix" :key="c" :value="c">{{ libellesChoix[c] }}</option></select></td>
        </tr></tbody></table></div>
        <p v-if="importApercu?.indisponibles?.length" role="status">Entretiens indisponibles : {{ importApercu.indisponibles.map((e) => e.titre).join(', ') }}.</p>
        <template v-if="importApercu?.cibles?.length">
          <h4>Entretiens et locuteurs à modifier</h4>
          <p>Vérifiez les homonymes dans chaque entretien. Aucun locuteur n’est créé ni rattaché à une autre personne.</p>
          <div class="liste"><table><thead><tr><th>Sélection / destination</th><th>Source et état actuel</th><th>Action ciblée</th></tr></thead><tbody><tr v-for="c in importApercu.cibles" :key="c.id">
            <td><label><input v-model="decisionsCibles[c.id].selection" type="checkbox" :aria-label="nomCible(c)" :disabled="enCours || !importDisponible || !c.actionsPossibles.length" /> {{ c.titre }}<template v-if="c.nature === 'locuteur'"> — {{ c.nom }}, locuteur {{ c.locuteurIndex }}</template></label></td>
            <td>{{ afficher(lignesParId.get(c.ligneId)?.entite) }} → {{ afficher(lignesParId.get(c.ligneId)?.pseudos) }}<small>{{ lignesParId.get(c.ligneId)?.fichier }}<template v-if="c.nature === 'texte'"> · catégorie proposée : {{ lignesParId.get(c.ligneId)?.categorie || 'aucune' }}</template></small><small>Actuellement : {{ c.pseudosAvant.join(' / ') || 'aucun pseudo déclaré' }} {{ c.categorieAvant ? `· ${c.categorieAvant}` : '' }} {{ c.etatAvant ? `· ${c.etatAvant}` : '' }}</small><small v-if="!c.actionsPossibles.length">{{ c.motif }}</small></td>
            <td><label v-if="c.nature === 'texte'">Définition locale<select v-model="decisionsCibles[c.id].action" :aria-label="`Définition locale — ${nomCible(c)}`" :disabled="enCours || !importDisponible"><option v-for="action in c.actionsPossibles" :key="action" :value="action">{{ libellesChoix[action] }}</option></select></label><label v-else>Décision du locuteur<select v-model="decisionsCibles[c.id].etat" :aria-label="`Décision du locuteur — ${nomCible(c)}`" :disabled="enCours || !importDisponible"><option :value="undefined">Choisir explicitement</option><option value="confirme">Pseudo confirmé</option><option value="refuse">Pseudo refusé</option><option value="non-precise">Décision non précisée</option></select></label></td>
          </tr></tbody></table></div>
          <p v-if="choixCibles.length">{{ selection }}</p>
          <p v-if="limiteDepassee" role="alert">Sélectionnez au maximum {{ entretiens(importApercu.limiteEntretiens!) }} pour cet import.</p>
          <label><input v-model="ciblesConfirmees" type="checkbox" :disabled="enCours || !importDisponible || limiteDepassee || !choixCibles.length" /> Je confirme ces seuls entretiens et décisions.</label>
        </template>
        <p v-if="Object.keys(corrections).length">Recalculez l’aperçu après correction. Vous devrez refaire vos choix.</p>
        <div class="actions"><button :disabled="enCours || !documents.length" @click="analyserImport">Recalculer l’aperçu</button><button :disabled="!importPossible" @click="importer">{{ choixCibles.length ? 'Confirmer l’import ciblé' : 'Confirmer l’import des règles' }}</button></div>
        </template>
      </template>
      <p v-if="enCours" role="status">Traitement en cours…</p><p v-if="erreur" class="erreur" role="alert">{{ erreur }}</p><p v-if="message" role="status">{{ message }}</p>
    </div>
  </div>
</template>

<style scoped>
.echanges-fond { position: fixed; inset: 0; z-index: 210; background: #0006; display: grid; place-items: center; }
.echanges-boite { box-sizing: border-box; background: white; width: min(1000px, 94vw); max-height: 92dvh; overflow: auto; padding: 1.2rem; border-radius: 8px; font-size: .8rem; line-height: 1.4; overflow-wrap: anywhere; }
header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
header button { flex: none; }
h3 { margin: 0; font-size: 1rem; }
.attention { background: #fff3df; padding: .6rem; border-left: 3px solid #ad6800; }
.options { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: .7rem; }
label { display: block; margin: .4rem 0; }
.options select, td input:not([type="checkbox"]), td select { display: block; width: 100%; box-sizing: border-box; }
td input[type="checkbox"] { width: auto; }
.liste { max-height: 42dvh; overflow: auto; margin: .7rem 0; }
table { border-collapse: collapse; width: 100%; table-layout: fixed; }
th:first-child { width: 24%; }
th:last-child { width: 28%; }
th { position: sticky; top: 0; background: #edf1f6; text-align: left; }
td, th { padding: .5rem; border: 1px solid #ddd; vertical-align: top; overflow-wrap: anywhere; }
small { display: block; font-size: .75rem; color: #555; margin-top: .3rem; }
select, input, button { font: inherit; }
button { padding: .4rem .6rem; cursor: pointer; }
button:disabled { cursor: not-allowed; }
.actions { display: flex; flex-wrap: wrap; gap: .6rem; margin-top: .8rem; }
.erreur { color: #a12020; }
</style>
