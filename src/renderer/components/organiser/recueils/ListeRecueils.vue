<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import type { Recueil } from '../../../../shared/corpus/recueils'

/** Colonne de gauche : tout ce qui concerne un recueil entier. */
const props = defineProps<{
  /** Enregistre une modification à son tour ; vrai si elle a réussi. */
  executer: (action: () => Promise<unknown>) => Promise<boolean>
}>()

const {
  listeRecueils, recueilOuvertId, lectureSeule,
  creerRecueil, ouvrirRecueil, renommerRecueil, supprimerRecueil,
} = utiliserSonal()

const panneau = ref<HTMLElement | null>(null)
/** Nom en cours de saisie : pour un nouveau recueil, ou pour celui qu'on renomme. */
const saisie = ref<{ recueil: Recueil | null; nom: string } | null>(null)
const menuId = ref<string | null>(null)
let enregistrement = false

async function saisirNom(recueil: Recueil | null) {
  menuId.value = null
  saisie.value = { recueil, nom: recueil?.nom ?? '' }
  await nextTick()
  panneau.value?.querySelector<HTMLInputElement>('input')?.select()
}
/** Entrée et la sortie du champ valident toutes les deux ; un nom vide annule. */
async function validerNom() {
  const courante = saisie.value
  if (!courante || enregistrement) return
  const { recueil } = courante
  const nom = courante.nom.trim()
  if (!nom || nom === recueil?.nom) {
    saisie.value = null
    return
  }
  enregistrement = true
  const reussi = await props.executer(() => recueil ? renommerRecueil(nom, recueil.id) : creerRecueil(nom))
  enregistrement = false
  if (reussi && saisie.value === courante) saisie.value = null
}

async function ouvrirMenu(id: string) {
  menuId.value = menuId.value === id ? null : id
  await nextTick()
  panneau.value?.querySelector('.menu')?.scrollIntoView({ block: 'nearest' })
}
function fermerSiDehors(evenement: PointerEvent) {
  if (!(evenement.target as HTMLElement).closest?.('.menu, .points')) menuId.value = null
}
function fermerSurEchap(evenement: KeyboardEvent) {
  if (evenement.key === 'Escape') menuId.value = null
}
onMounted(() => {
  document.addEventListener('pointerdown', fermerSiDehors)
  document.addEventListener('keydown', fermerSurEchap)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', fermerSiDehors)
  document.removeEventListener('keydown', fermerSurEchap)
})

async function supprimer(recueil: Recueil) {
  menuId.value = null
  if (!window.confirm(`Êtes-vous bien sûr de vouloir supprimer le recueil « ${recueil.nom} » ?`)) return
  await props.executer(() => supprimerRecueil(recueil.id))
}
const dateCourte = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
</script>

<template>
  <aside ref="panneau" class="panneau liste-recueils" aria-label="Liste des recueils">
    <div class="corpus-tete">
      <h3>Recueils</h3>
    </div>
    <div class="creation" data-tour="creation-recueil">
      <input
        v-if="saisie && !saisie.recueil"
        v-model="saisie.nom"
        class="champ"
        placeholder="Nom du nouveau recueil"
        aria-label="Nom du nouveau recueil"
        @keydown.enter="validerNom"
        @keydown.esc="saisie = null"
        @blur="validerNom"
      />
      <button v-else class="bouton" :disabled="lectureSeule" @click="saisirNom(null)">＋ Nouveau recueil</button>
    </div>
    <p v-if="!listeRecueils.length" class="vide">Aucun recueil.</p>
    <div
      v-for="recueil in listeRecueils"
      :key="recueil.id"
      class="carte-recueil"
      :class="{ actif: recueilOuvertId === recueil.id }"
    >
      <input
        v-if="saisie?.recueil?.id === recueil.id"
        v-model="saisie.nom"
        class="champ"
        aria-label="Nom du recueil"
        @keydown.enter="validerNom"
        @keydown.esc="saisie = null"
        @blur="validerNom"
      />
      <template v-else>
        <button
          class="ouvrir"
          :data-tour="`ouvrir-recueil-${recueil.id}`"
          :aria-current="recueilOuvertId === recueil.id ? 'true' : undefined"
          :title="recueil.nom"
          @click="executer(() => ouvrirRecueil(recueil.id))"
        >
          <b>{{ recueil.nom }}</b>
          <span>{{ recueil.items.length }} élément{{ recueil.items.length > 1 ? 's' : '' }} · {{ dateCourte(recueil.modifieLe) }}</span>
        </button>
        <button
          v-if="!lectureSeule"
          class="points"
          :aria-label="`Actions sur le recueil « ${recueil.nom} »`"
          :aria-expanded="menuId === recueil.id"
          @click="ouvrirMenu(recueil.id)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
        </button>
        <div v-if="menuId === recueil.id" class="menu">
          <button @click="saisirNom(recueil)">Renommer</button>
          <button class="supprimer" @click="supprimer(recueil)">Supprimer le recueil…</button>
        </div>
      </template>
    </div>
  </aside>
</template>

<style scoped>
.liste-recueils { box-sizing: border-box; font-size: .82rem; }
.creation { margin-bottom: .7rem; }
.creation .bouton { width: 100%; }
.vide { color: #6b6b66; }
.carte-recueil { position: relative; display: flex; align-items: center; min-height: 3.2rem; box-sizing: border-box; margin: 0 0 .4rem; border: 1px solid #ddd; border-radius: 6px; background: #fff; }
.carte-recueil:hover { border-color: #9db8e0; }
.carte-recueil.actif { border-color: #2e73d8; background: #f0f6ff; }
.carte-recueil .champ { margin: 0 .5rem; }
.ouvrir { flex: 1; display: grid; gap: .15rem; min-width: 0; margin: 0; padding: .5rem 0 .5rem .6rem; border: 0; background: none; font: inherit; text-align: left; cursor: pointer; }
.ouvrir b, .ouvrir span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ouvrir span { color: #6b6b66; font-size: .76rem; }
.points { flex: none; display: grid; place-items: center; width: 2rem; height: 2rem; margin: 0 .2rem; padding: 0; border: 0; border-radius: 6px; background: none; color: #444b5a; cursor: pointer; }
.points:hover, .points[aria-expanded='true'] { background: #dfe9f8; }
.points svg { width: 1.1rem; height: 1.1rem; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; }
.menu { position: absolute; top: calc(100% - .4rem); right: .2rem; z-index: 5; display: grid; padding: .25rem; border: 1px solid #d8dbe1; border-radius: 8px; background: #fff; box-shadow: 0 6px 20px rgba(0, 0, 0, .12); }
.menu button { margin: 0; padding: .4rem .8rem; border: 0; border-radius: 5px; background: none; font: inherit; text-align: left; white-space: nowrap; cursor: pointer; }
.menu button:hover { background: #f0f6ff; }
.menu .supprimer { color: #b3261e; }
</style>
