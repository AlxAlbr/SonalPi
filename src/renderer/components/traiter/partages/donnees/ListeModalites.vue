<script setup lang="ts" generic="M extends { id: string; lib: string; mExport?: number }">
import { nextTick, ref } from 'vue'

/**
 *  Modalités d'une variable ou d'un attribut de cas :
 *  on les renomme sur place, on en ajoute une par une ou en collant une liste.
 *  L'enregistrement est confié à la fenêtre qui affiche la liste.
 */
const props = defineProps<{
  modalites: M[]
  /** Explication affichée au-dessus de la liste. */
  note?: string
  ajouter: (libelles: string[]) => Promise<unknown>
  /** Renvoie `false` si le nouveau libellé est refusé : l'ancien revient alors. */
  renommer: (modalite: M, libelle: string) => Promise<unknown>
  desactive?: boolean
  sansAjout?: boolean
  sansSuppression?: boolean
}>()
const emit = defineEmits<{ supprimer: [modalite: M] }>()

const nouvelle = ref('')
const champAjout = ref<HTMLInputElement | null>(null)
// Les ajouts s'enchaînent l'un après l'autre, même si la saisie va plus vite que l'enregistrement.
let ajoutsEnCours: Promise<void> = Promise.resolve()
function ajouterLibelles(libelles: string[]): Promise<void> {
  if (!libelles.length) return Promise.resolve()
  const { ajouter } = props
  const ajout = ajoutsEnCours.then(async () => {
    await ajouter(libelles)
    await nextTick()
    champAjout.value?.scrollIntoView({ block: 'nearest' })
  })
  ajoutsEnCours = ajout.catch(() => undefined)
  return ajout
}
function valider(): Promise<void> {
  const libelle = nouvelle.value.trim()
  nouvelle.value = ''
  return ajouterLibelles(libelle ? [libelle] : [])
}
/** Coller plusieurs lignes ajoute une modalité par ligne. */
function coller(evt: ClipboardEvent): Promise<void> | undefined {
  const lignes = (evt.clipboardData?.getData('text/plain') ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (lignes.length < 2) return undefined
  evt.preventDefault()
  return ajouterLibelles(lignes)
}

async function changer(modalite: M, champ: HTMLInputElement): Promise<void> {
  const libelle = champ.value.trim()
  let accepte = false
  try {
    accepte = Boolean(libelle) && libelle !== modalite.lib && await props.renommer(modalite, libelle) !== false
  } finally {
    if (!accepte) champ.value = modalite.lib
  }
}
</script>

<template>
  <div class="fe-groupe modalites">
    <div class="modalites-tete">
      <h3>Modalités <small v-if="modalites.length">{{ modalites.length }}</small></h3>
      <slot name="commandes" />
    </div>
    <slot />
    <p v-if="note" class="note">{{ note }}</p>
    <ul class="liste-mod">
      <!-- v-memo : la fin d'un enregistrement ne remplace pas le texte en cours de frappe. -->
      <li v-for="(m, rang) in modalites" :key="m.id" v-memo="[m.lib, m.mExport ?? rang, desactive, sansSuppression]" class="lig-mod">
        <span class="code-mod" :title="m.mExport === undefined ? undefined : 'Code d\'export de la modalité'">{{ m.mExport ?? rang + 1 }}</span>
        <input
          class="fe-champ lib-mod"
          :aria-label="`Modalité ${m.mExport ?? rang + 1}`"
          :value="m.lib"
          :disabled="desactive"
          @keyup.enter="($event.target as HTMLInputElement).blur()"
          @change="changer(m, $event.target as HTMLInputElement)"
        />
        <button
          class="x-mod"
          title="Supprimer la modalité"
          :aria-label="`Supprimer la modalité ${m.lib}`"
          :disabled="desactive || sansSuppression"
          @click="emit('supprimer', m)"
        >✕</button>
      </li>
      <li v-if="!sansAjout && !desactive" class="lig-ajout">
        <span class="code-mod" aria-hidden="true">+</span>
        <input
          ref="champAjout"
          v-model="nouvelle"
          class="fe-champ ajout-mod"
          aria-label="Ajouter une modalité"
          placeholder="Ajouter une modalité, puis Entrée"
          @keydown.enter="valider"
          @blur="valider"
          @paste="coller"
        />
      </li>
    </ul>
  </div>
</template>

<style scoped>
.modalites {
  gap: 0.65rem;
}
.modalites-tete {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.modalites-tete small {
  margin-left: 0.2rem;
  color: #5f6875;
  font-size: 0.85rem;
  font-weight: 400;
}
.note {
  margin: 0;
  padding: 0.7rem 0.85rem;
  border-radius: 6px;
  background: #f5f7fb;
  color: #40495a;
  line-height: 1.45;
}
.liste-mod {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.lig-mod,
.lig-ajout {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.lig-ajout {
  /* Même largeur de champ que les lignes au-dessus, qui finissent par une croix. */
  padding-right: 2.6rem;
}
.code-mod {
  flex: none;
  width: 1.5rem;
  color: #5f6875;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.lig-ajout .code-mod {
  color: #1565c0;
  font-size: 1rem;
}
.ajout-mod {
  border-style: dashed;
  border-color: #9fb4d3;
}
.x-mod {
  flex: none;
  width: 2.1rem;
  height: 2.1rem;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: none;
  color: #6b7480;
  cursor: pointer;
}
.x-mod:hover:not(:disabled) {
  background: #fdecea;
  color: #b3261e;
}
</style>
