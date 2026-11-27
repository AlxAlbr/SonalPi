<script setup lang="ts">
/**
 *  Bilan et confirmation du retrait d'un alias d'une règle du corpus.
 *  L'utilisateur choisit le sort des passages déjà pseudonymisés sous cet alias :
 *  les garder (propres à chaque entretien) ou les enlever (texte de nouveau visible).
 */
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { RegleAnon } from '../../../../shared/format'
import type { ApercuRetraitAliasAnon, BilanRetraitAliasAnon, DemandeRetraitAliasAnon, MotifRefusRetraitAlias } from '../../../../shared/corpus/retraitAliasAnon'
import { nettoyerMessage } from '../../../erreurs'
import { suspendreTirageAutomatique } from '../../../tirageAutomatique'

const props = defineProps<{ regle: RegleAnon; alias: string; disponible: boolean; contexte: number }>()
const emit = defineEmits<{ fermer: []; termine: [bilan: BilanRetraitAliasAnon, alias: string]; activite: [occupe: boolean] }>()
const mode = ref<DemandeRetraitAliasAnon['mode']>('conserver')
const apercu = ref<ApercuRetraitAliasAnon | null>(null), confirme = ref(false), enCours = ref(false), incertain = ref(false)
const erreur = ref<string | null>(null), diagnostic = ref<string | null>(null), boite = ref<HTMLDivElement | null>(null)
let vivant = true, generation = 0, focusAvant: HTMLElement | null = null, reprendreTirage: (() => void) | null = null
const motifs: Record<MotifRefusRetraitAlias, string> = {
  'source-indisponible': 'Cet entretien ne peut pas être lu. Vérifiez qu’il est accessible',
  'annotations-ambigues': 'Des passages marqués se contredisent dans cet entretien. Vérifiez-les avant de continuer',
  'memoire-locale-invalide': 'Les noms et pseudonymes enregistrés dans cet entretien doivent être vérifiés',
  'definition-locale-differente': 'Cet entretien a déjà son propre pseudonyme pour ce nom. Choisissez plutôt d’enlever les pseudonymisations, ou harmonisez d’abord cet entretien',
  'brouillon-present': 'Ce nom est en cours de saisie dans le panneau Pseudonymisation de cet entretien. Terminez ou retirez cette saisie',
}
function activite(v: boolean) {
  if (v && !reprendreTirage) reprendreTirage = suspendreTirageAutomatique()
  if (!v) { reprendreTirage?.(); reprendreTirage = null }
  enCours.value = v; emit('activite', v)
  if (v) void nextTick(() => { if (vivant && enCours.value) boite.value?.focus() })
}
function fermer() { if (!enCours.value) emit('fermer') }
async function preparer() {
  if (!props.disponible || enCours.value || incertain.value) return
  const g = ++generation
  apercu.value = null; confirme.value = false; erreur.value = null; diagnostic.value = null; activite(true)
  try {
    const a = await window.sonal.corpus.apercuRetraitAliasAnon({ regleAvant: JSON.parse(JSON.stringify(props.regle)), alias: props.alias, mode: mode.value })
    if (vivant && g === generation) apercu.value = a
  } catch (e) {
    if (vivant && g === generation) {
      erreur.value = 'Impossible de calculer le bilan. Fermez cette fenêtre, actualisez le corpus puis réessayez.'
      diagnostic.value = nettoyerMessage(e)
    }
  } finally { if (vivant) activite(false) }
}
async function appliquer() {
  const a = apercu.value
  if (!a || !props.disponible || !a.applicationDisponible || !a.faisable || !confirme.value || enCours.value || incertain.value) return
  const g = ++generation
  apercu.value = null; confirme.value = false; erreur.value = null; diagnostic.value = null; activite(true)
  try {
    const bilan = await window.sonal.corpus.retirerAliasAnon(a.token, true)
    if (vivant && g === generation) emit('termine', bilan, props.alias)
  } catch (e) {
    if (vivant && g === generation) {
      incertain.value = true
      erreur.value = 'Le retrait n’a pas pu être terminé. Fermez cette fenêtre puis rouvrez le corpus pour vérifier ce qui a été enregistré, avant de recommencer.'
      diagnostic.value = nettoyerMessage(e)
    }
  } finally { if (vivant) activite(false) }
}
// Le choix change le bilan (et ses obstacles) : on le recalcule.
watch(mode, () => { void preparer() })
watch(() => [props.regle.id, props.alias, props.disponible, props.contexte], () => { generation++; apercu.value = null; confirme.value = false })
function clavier(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer() }
  if (e.key !== 'Tab' || !boite.value) return
  const controles = [...boite.value.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary')]
    .filter((c) => !c.closest('details:not([open])') || (c.matches('summary') && c.parentElement?.closest('details:not([open])') === c.parentElement))
  const premier = controles[0], dernier = controles.at(-1)
  if (!controles.includes(document.activeElement as HTMLElement)) { e.preventDefault(); (e.shiftKey ? dernier : premier)?.focus(); return }
  if (e.shiftKey && document.activeElement === premier) { e.preventDefault(); dernier?.focus() }
  else if (!e.shiftKey && document.activeElement === dernier) { e.preventDefault(); premier?.focus() }
}
onMounted(async () => {
  focusAvant = document.activeElement as HTMLElement
  await nextTick()
  if (!vivant) return
  boite.value?.focus()
  void preparer()
})
onUnmounted(() => { vivant = false; generation++; reprendreTirage?.(); reprendreTirage = null; emit('activite', false); if (focusAvant?.isConnected) focusAvant.focus() })
</script>

<template>
  <div class="voile" @click.self="fermer">
    <div ref="boite" class="dialogue" role="dialog" aria-modal="true" aria-labelledby="titre-retrait-alias" tabindex="-1" :aria-busy="enCours" @keydown="clavier">
      <header><h2 id="titre-retrait-alias">Retirer un alias</h2><button :disabled="enCours" @click="fermer">Annuler</button></header>
      <p>« <strong>{{ alias }}</strong> » ne fera plus partie de la règle <strong>{{ regle.entite.join(' / ') }}</strong> → {{ regle.pseudos.join(' / ') }}.</p>
      <fieldset :disabled="enCours || incertain">
        <legend>Que faire des passages déjà pseudonymisés sous « {{ alias }} » ?</legend>
        <label><input v-model="mode" type="radio" value="conserver" /> Les garder pseudonymisés. Ils restent tels quels, mais ne dépendent plus de la règle du corpus : chaque entretien les gère lui-même.</label>
        <label><input v-model="mode" type="radio" value="retirer" /> Enlever ces pseudonymisations. Le texte d’origine redevient visible à ces endroits.</label>
      </fieldset>
      <p v-if="enCours" role="status">Veuillez patienter…</p>
      <template v-if="apercu">
        <p v-if="!apercu.bilan.decisions">Aucun passage n’est pseudonymisé sous « {{ alias }} ». Seule la règle sera modifiée.</p>
        <p v-else><strong>{{ apercu.bilan.decisions }} passage(s) concerné(s) dans {{ apercu.bilan.entretiens }} entretien(s)</strong>, dont {{ apercu.bilan.exceptions }} laissé(s) en clair.
          {{ mode === 'conserver' ? 'Ils resteront tels quels.' : 'Leur texte d’origine redeviendra visible.' }}</p>
        <p v-if="!apercu.applicationDisponible" role="alert">Un entretien est encore ouvert en modification, ou une autre opération reste à terminer. Fermez-le, puis fermez et rouvrez cette fenêtre.</p>
        <ul v-if="apercu.obstacles.length" role="alert"><li v-for="(o, i) in apercu.obstacles" :key="i">{{ o.titre }} : {{ motifs[o.code] }}.</li></ul>
        <details v-if="apercu.bilan.decisions"><summary>Voir les passages concernés</summary>
          <details v-for="e in apercu.entretiens" :key="e.id"><summary>{{ e.titre }} — {{ e.anonymisees + e.exceptions }} passage(s)</summary>
            <ul><li v-for="u in e.passages" :key="u.annotationId">{{ u.extrait }} : {{ u.etat === 'exception' ? 'laissé en clair' : 'pseudonymisé' }}<template v-if="u.pseudo"> → {{ u.pseudo }}</template></li></ul>
          </details>
        </details>
        <label class="confirmation"><input v-model="confirme" type="checkbox" :disabled="enCours || !apercu.faisable || !apercu.applicationDisponible" /> Je souhaite retirer « {{ alias }} » de cette règle.</label>
        <button :disabled="enCours || !disponible || !apercu.faisable || !apercu.applicationDisponible || !confirme" @click="appliquer">Retirer l’alias</button>
      </template>
      <button v-else-if="!enCours" :disabled="!disponible || incertain" @click="preparer">Actualiser le bilan</button>
      <p v-if="erreur" role="alert" class="erreur">{{ erreur }}</p>
      <details v-if="diagnostic"><summary>Informations pour l’assistance</summary><p>{{ diagnostic }}</p></details>
      <p v-if="!disponible">Le retrait d’un alias n’est pas encore disponible pour ce corpus.</p>
    </div>
  </div>
</template>

<style scoped>
.voile { position: fixed; inset: 0; z-index: 1100; background: #0006; display: flex; align-items: center; justify-content: center; padding: 1rem; }
.dialogue { background: white; width: 46rem; max-width: 100%; max-height: calc(100vh - 2rem); overflow: auto; padding: 1.2rem; border-radius: .4rem; }
header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; } h2 { margin: 0; font-size: 1.2rem; }
fieldset { border: 1px solid #dde3ea; border-radius: 6px; margin: .8rem 0; padding: .6rem .8rem; }
legend { font-weight: 600; padding: 0 .3rem; }
fieldset label { display: block; margin: .45rem 0; line-height: 1.4; }
p, li { overflow-wrap: anywhere; } .confirmation { display: block; margin: 1rem 0; } button { padding: .45rem .7rem; } details { margin: .6rem 0; } .erreur { color: #b00020; }
</style>
