<script setup lang="ts">
/**
 *  Modification d'une règle du corpus : un champ par alias et par variante, comme à la création.
 *  Une seule modification à la fois.
 *  Les ajouts ne touchent que la règle ;
 *  renommer ou retirer passe par un bilan avant confirmation.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { RegleAnon } from '../../../../shared/format'
import type { DemandeAjoutVarianteAnon, ResultatAjoutVarianteAnon } from '../../../../shared/corpus/variantesAnon'
import { preparerEditionRegle } from '../../../editionPseudosAnon'
import { diagnosticAnon } from '../../../messagesPseudonymisation'
import { suspendreTirageAutomatique } from '../../../tirageAutomatique'

const props = withDefaults(defineProps<{
  regle: RegleAnon
  depuisEntretien?: boolean
  volet?: 'alias' | 'pseudo'
  ajoutDisponible: boolean
  renommageDisponible: boolean
  retraitDisponible: boolean
  retraitAliasDisponible?: boolean
  contexte: number
}>(), { retraitAliasDisponible: false })
const emit = defineEmits<{
  fermer: []
  activite: [active: boolean]
  termine: [resultat: ResultatAjoutVarianteAnon, nature: 'alias' | 'variante']
  renommer: [ancien: string, nouveau: string]
  retirer: [retire: string, conserve: string]
  retirerAlias: [alias: string]
}>()
const regleAvant = JSON.parse(JSON.stringify(props.regle)) as RegleAnon
const pseudos = ref<string[]>([...regleAvant.pseudos])
const nouvelAlias = ref<string | null>(null)
const nouvelleVariante = ref<string | null>(null)
const erreur = ref<string | null>(null), enCours = ref(false), tentee = ref(false), perime = ref(false)
const formulaire = ref<HTMLFormElement | null>(null)
let generation = 0, vivant = true
let focusAvant: HTMLElement | null = null
const actif = computed(() => !perime.value && !tentee.value && !enCours.value)
const modification = computed(() => !!nouvelAlias.value?.trim() || !!nouvelleVariante.value?.trim() || pseudos.value.some((p, i) => p.trim() !== regleAvant.pseudos[i]))
const autorise = computed(() => modification.value && (props.ajoutDisponible || props.renommageDisponible || props.retraitDisponible) && actif.value)
// Plusieurs alias avec un seul pseudonyme, ou une seule entité avec deux variantes.
const ajoutAliasPossible = computed(() => props.ajoutDisponible && regleAvant.pseudos.length < 2 && nouvelleVariante.value === null)
const ajoutVariantePossible = computed(() => props.ajoutDisponible && regleAvant.entite.length < 2 && regleAvant.pseudos.length < 2 && nouvelAlias.value === null)
watch(() => [props.contexte, props.ajoutDisponible, props.renommageDisponible, props.retraitDisponible, props.retraitAliasDisponible, JSON.stringify(props.regle)], () => {
  generation++; perime.value = true
}, { flush: 'sync' })
onMounted(() => {
  focusAvant = document.activeElement as HTMLElement
  const cible = props.volet === 'alias' ? '.champs-alias .ajouter:not(:disabled)' : '.champs-pseudo input:not(:disabled)'
  ;(formulaire.value?.querySelector<HTMLElement>(cible) ?? formulaire.value)?.focus()
})
onUnmounted(() => { vivant = false; generation++; emit('activite', false); if (focusAvant?.isConnected) focusAvant.focus() })
function fermer() { if (!enCours.value) emit('fermer') }
function retenirFocus(e: KeyboardEvent) {
  if (e.key !== 'Tab') return
  const controles = [...(formulaire.value?.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled), summary') ?? [])]
    .filter((c) => !c.closest('details:not([open])') || c.tagName === 'SUMMARY')
  const premier = controles[0], dernier = controles.at(-1)
  if (!premier) { e.preventDefault(); formulaire.value?.focus(); return }
  if (e.shiftKey && (document.activeElement === premier || document.activeElement === formulaire.value)) { e.preventDefault(); dernier?.focus() }
  else if (!e.shiftKey && (document.activeElement === dernier || document.activeElement === formulaire.value)) { e.preventDefault(); premier.focus() }
}
async function ouvrirChamp(nature: 'alias' | 'variante') {
  erreur.value = null
  if (nature === 'alias') nouvelAlias.value = ''
  else nouvelleVariante.value = ''
  await nextTick()
  formulaire.value?.querySelector<HTMLInputElement>(nature === 'alias' ? '.nouvel-alias' : '.nouvelle-variante')?.focus()
}
/** Retirer une valeur ouvre directement son bilan, sans autre saisie. */
function retirerAlias(alias: string) {
  if (!actif.value || !props.retraitAliasDisponible || regleAvant.entite.length < 2) return
  tentee.value = true
  emit('retirerAlias', alias)
}
function retirerVariante(index: number) {
  if (!actif.value || regleAvant.pseudos.length < 2) return
  if (!props.retraitDisponible) { erreur.value = 'Le retrait d’une variante n’est pas disponible pour ce corpus.'; return }
  tentee.value = true
  emit('retirer', regleAvant.pseudos[index], regleAvant.pseudos[1 - index])
}
async function enregistrer() {
  if (!actif.value) return
  if (!autorise.value) {
    if (nouvelAlias.value !== null || nouvelleVariante.value !== null) erreur.value = nouvelAlias.value !== null ? 'Saisissez un alias.' : 'Saisissez un pseudonyme.'
    return
  }
  erreur.value = null
  let demande: DemandeAjoutVarianteAnon
  let nature: 'alias' | 'variante'
  try {
    const intention = preparerEditionRegle(regleAvant, { pseudos: pseudos.value, nouvelAlias: nouvelAlias.value, nouvelleVariante: nouvelleVariante.value })
    if (intention.type === 'inchange') throw new Error('Aucune modification : la règle est inchangée.')
    if (intention.type === 'renommage') {
      if (!props.renommageDisponible) throw new Error('Le renommage n’est pas disponible pour ce corpus.')
      tentee.value = true
      emit('renommer', intention.ancienPseudo, intention.nouveauPseudo)
      return
    }
    if (!props.ajoutDisponible) throw new Error('L’ajout n’est pas disponible pour ce corpus.')
    nature = intention.type === 'ajout-alias' ? 'alias' : 'variante'
    demande = intention.type === 'ajout-alias'
      ? { regleAvant: JSON.parse(JSON.stringify(regleAvant)), alias: intention.alias }
      : { regleAvant: JSON.parse(JSON.stringify(regleAvant)), pseudo: intention.pseudo }
  } catch (e) { erreur.value = e instanceof Error ? e.message : 'Saisie invalide.'; return }
  const g = generation, reprendreTirage = suspendreTirageAutomatique()
  tentee.value = true; enCours.value = true; emit('activite', true)
  try {
    await nextTick(); formulaire.value?.focus()
    if (!vivant || g !== generation || !props.ajoutDisponible) return
    const resultat = await window.sonal.corpus.regleAnonAjouterVariante(demande)
    if (vivant && g === generation && props.ajoutDisponible) emit('termine', resultat, nature)
  } catch (e) {
    if (vivant && g === generation) erreur.value = diagnosticAnon('Ajout à la règle du corpus')
  } finally { enCours.value = false; reprendreTirage(); if (vivant) emit('activite', false) }
}
</script>

<template>
  <div class="pseudos-fond" role="dialog" aria-modal="true" aria-labelledby="edition-pseudos-titre" @keydown.esc.stop.prevent="fermer" @keydown="retenirFocus">
    <form ref="formulaire" tabindex="-1" class="pseudos-formulaire" :aria-busy="enCours" @submit.prevent="enregistrer">
      <header><h3 id="edition-pseudos-titre">Modifier la règle</h3><button type="button" :disabled="enCours" @click="fermer">{{ tentee && !enCours ? 'Fermer' : 'Annuler' }}</button></header>

      <p v-if="volet">{{ volet === 'alias' ? 'Gérer les alias' : 'Renommer le pseudo' }} : <strong>{{ regleAvant.entite.join(' / ') }}</strong></p>
      <fieldset v-if="volet !== 'pseudo'" class="champs-alias">
        <legend>Entité originale</legend>
        <div v-for="alias in regleAvant.entite" :key="alias" class="champ-ligne">
          <span class="valeur-fixe">{{ alias }}</span>
          <button
            v-if="regleAvant.entite.length > 1"
            type="button"
            class="retirer"
            :disabled="!actif || !retraitAliasDisponible"
            :aria-label="`Retirer l’alias ${alias}`"
            :title="retraitAliasDisponible ? 'Retirer cet alias (un bilan s’affiche avant toute modification)' : 'Le retrait d’un alias n’est pas disponible pour ce corpus'"
            @click="retirerAlias(alias)"
          >✕</button>
        </div>
        <div v-if="nouvelAlias !== null" class="champ-ligne">
          <input v-model="nouvelAlias" class="nouvel-alias" aria-label="Nouvel alias" placeholder="Autre graphie, ex. Lyons" :disabled="!actif" />
          <button type="button" class="retirer" :disabled="!actif" aria-label="Abandonner le nouvel alias" title="Abandonner ce champ" @click="nouvelAlias = null">✕</button>
        </div>
        <button
          v-else
          type="button"
          class="ajouter"
          :disabled="!actif || !ajoutAliasPossible"
          :title="regleAvant.pseudos.length > 1 ? 'Une entité avec deux variantes ne peut pas avoir d’alias' : props.ajoutDisponible ? 'Ajouter une autre graphie de la même entité' : 'L’ajout n’est pas disponible pour ce corpus'"
          @click="ouvrirChamp('alias')"
        >+ Ajouter un alias</button>
        <p v-if="volet === 'alias' && !retraitAliasDisponible" class="aide">Le retrait d’un alias n’est pas disponible pour ce corpus.</p>
      </fieldset>

      <fieldset v-if="volet !== 'alias'" class="champs-pseudo">
        <legend>Pseudonyme</legend>
        <div v-for="(_, i) in pseudos" :key="i" class="champ-ligne">
          <input
            v-model="pseudos[i]"
            :aria-label="i === 0 ? 'Pseudonyme' : `Variante ${i + 1}`"
            :disabled="!actif || !renommageDisponible"
            :title="renommageDisponible ? 'Modifier ce pseudonyme (un bilan s’affiche avant confirmation)' : 'Le renommage n’est pas disponible pour ce corpus'"
          />
          <button
            v-if="regleAvant.pseudos.length > 1"
            type="button"
            class="retirer"
            :disabled="!actif"
            :aria-label="`Retirer la variante ${regleAvant.pseudos[i]}`"
            title="Retirer cette variante ; ses passages prennent l’autre variante (un bilan s’affiche avant)"
            @click="retirerVariante(i)"
          >✕</button>
        </div>
        <div v-if="nouvelleVariante !== null" class="champ-ligne">
          <input v-model="nouvelleVariante" class="nouvelle-variante" aria-label="Nouvelle variante" placeholder="Seconde variante, ex. Rebecca" :disabled="!actif" />
          <button type="button" class="retirer" :disabled="!actif" aria-label="Abandonner la nouvelle variante" title="Abandonner ce champ" @click="nouvelleVariante = null">✕</button>
        </div>
        <button
          v-else-if="regleAvant.pseudos.length < 2"
          type="button"
          class="ajouter"
          :disabled="!actif || !ajoutVariantePossible"
          :title="regleAvant.entite.length > 1 ? 'Une entité avec plusieurs alias n’a qu’un pseudonyme' : props.ajoutDisponible ? 'Proposer une seconde variante, à choisir dans chaque entretien' : 'L’ajout n’est pas disponible pour ce corpus'"
          @click="ouvrirChamp('variante')"
        >+ Ajouter une variante</button>
      </fieldset>

      <p v-if="nouvelAlias !== null" class="aide">Les nouveaux passages seront proposés, sans être modifiés.</p>
      <p v-else-if="nouvelleVariante !== null" class="aide">Les passages existants gardent leur pseudonyme.</p>
      <p v-else class="aide">Une modification à la fois. <template v-if="depuisEntretien">Pour renommer ou retirer une valeur, cet entretien sera enregistré et fermé. </template>Vous verrez le bilan avant de confirmer.</p>
      <p v-if="perime" role="alert">La règle ou le corpus a changé. Fermez cette fenêtre, actualisez puis rouvrez-la.</p>
      <template v-if="erreur">
        <p v-if="tentee" role="alert">Ajout non confirmé. Fermez cette fenêtre puis actualisez le corpus pour vérifier la règle.</p>
        <p v-else class="erreur" role="alert">{{ erreur }}</p>
        <details v-if="tentee"><summary>Informations pour l’assistance</summary><p>{{ erreur }}</p></details>
      </template>
      <div class="actions"><button type="submit" :disabled="!autorise">{{ enCours ? 'Enregistrement…' : nouvelAlias !== null ? 'Ajouter l’alias' : nouvelleVariante !== null ? 'Ajouter la variante' : 'Voir les changements' }}</button></div>
    </form>
  </div>
</template>

<style scoped>
.pseudos-fond { position: fixed; inset: 0; z-index: 210; background: #0006; display: grid; place-items: center; }
.pseudos-formulaire { box-sizing: border-box; width: min(560px, 92vw); max-height: 90dvh; overflow: auto; background: white; border-radius: 8px; padding: 1.2rem; font-size: .8rem; overflow-wrap: anywhere; }
header { display: flex; align-items: center; justify-content: space-between; gap: .8rem; }
header button { flex: none; }
h3 { margin: 0; font-size: 1rem; }
fieldset { display: flex; flex-direction: column; align-items: flex-start; gap: .35rem; margin: .9rem 0; padding: 0; border: 0; }
legend { margin-bottom: .3rem; padding: 0; font-weight: 600; }
.champ-ligne { display: flex; align-items: center; gap: .35rem; align-self: stretch; }
.champ-ligne input, .valeur-fixe { flex: 1; }
.valeur-fixe { box-sizing: border-box; padding: .4rem; border: 1px solid #e1e5eb; border-radius: 4px; background: #f6f8fa; color: #444; }
input { font: inherit; padding: .4rem; min-width: 0; }
p, details { line-height: 1.4; }
.aide { color: #555; }
.erreur { color: #a12020; }
.actions { display: flex; justify-content: flex-end; }
button { padding: .4rem .7rem; cursor: pointer; }
button:disabled { cursor: not-allowed; }
.ajouter { padding: .2rem .5rem; border: 1px dashed #9fb0c6; border-radius: 5px; background: #fff; color: #1f4f8f; font-size: .82rem; }
.ajouter:disabled { color: #8a93a0; border-color: #ccd3dc; }
.retirer { flex: none; width: 2rem; height: 2rem; padding: 0; border: 1px solid #ccd3dc; border-radius: 5px; background: #fff; color: #6b7480; }
.retirer:hover:not(:disabled) { color: #b00020; border-color: #b00020; }
</style>
