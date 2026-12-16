<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 *  Grande fenêtre posée sur l'entretien, commune aux cas et aux recueils :
 *  la liste à gauche, le contenu au milieu et, si besoin, les réglages à droite.
 */
defineProps<{ titre: string; occupe: boolean }>()
const emit = defineEmits<{ fermer: [] }>()
const dialogue = ref<HTMLDialogElement | null>(null)
onMounted(() => dialogue.value?.showModal())
onBeforeUnmount(() => dialogue.value?.close())
</script>

<template>
  <dialog ref="dialogue" class="fenetre-passages" :aria-label="titre" @cancel.prevent="!occupe && emit('fermer')">
    <header>
      <h2>{{ titre }}</h2>
      <slot name="entete" />
      <button class="bouton" autofocus :disabled="occupe" @click="emit('fermer')">Fermer</button>
    </header>
    <slot name="bandeau" />
    <div class="corps"><slot /></div>
    <footer v-if="$slots.pied"><slot name="pied" /></footer>
  </dialog>
</template>

<style src="./commandes.css"></style>
<style scoped>
.fenetre-passages[open] {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: min(1180px, 96vw);
  height: min(820px, 92vh);
  max-width: none;
  max-height: none;
  padding: 0;
  border: 1px solid #b8c4d0;
  border-radius: 10px;
  background: #f7f8fb;
  color: #222;
  overflow: hidden;
}
.fenetre-passages::backdrop { background: rgb(0 0 0 / 45%); }
header, footer { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem .8rem; padding: .6rem .9rem; background: #fff; }
header { border-bottom: 1px solid #e0e3ea; }
header h2 { flex: 1; margin: 0; font-size: 1.1rem; }
header :deep(.lien) { font-size: .82rem; }
footer { justify-content: flex-end; border-top: 1px solid #e0e3ea; }

.corps {
  flex: 1;
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr) minmax(0, 230px);
  gap: .9rem;
  min-height: 0;
  padding: .9rem;
}
/* Contenu du cas ou du recueil : il garde la plus grande place. */
.corps :deep(.contenu) { min-width: 0; min-height: 0; }
.corps :deep(.colonne) { box-sizing: border-box; min-width: 0; min-height: 0; overflow-y: auto; font-size: .82rem; scrollbar-width: thin; }

/* Fenêtre étroite : les réglages passent sous la liste, puis tout s'empile. */
@media (max-width: 1000px) {
  .corps { grid-template: minmax(0, 1fr) auto / 210px minmax(0, 1fr); }
  .corps :deep(.contenu) { grid-area: 1 / 2 / 3 / 3; }
}
@media (max-width: 780px) {
  .corps { display: flex; flex-direction: column; overflow-y: auto; }
  .corps :deep(:is(.contenu, .colonne)) { flex: none; overflow: visible; }
  /* Une longue liste laisse voir le contenu juste en dessous. */
  .corps :deep(.colonne:first-child) { max-height: 15rem; overflow-y: auto; }
}
</style>
