<script setup lang="ts">
/** Passage en attente, montré dans le recueil comme il apparaîtra une fois ajouté. */
defineProps<{ titreEntretien: string; texte: string; locuteurs: string[]; desactive: boolean }>()
const commentaire = defineModel<string>('commentaire', { required: true })
</script>

<template>
  <article class="passage-a-placer" tabindex="-1" aria-label="Passage à ajouter">
    <p class="etiquette">Passage à ajouter</p>
    <p class="provenance">{{ [titreEntretien, locuteurs.join(', ')].filter(Boolean).join(' — ') }}</p>
    <blockquote>{{ texte }}</blockquote>
    <textarea
      v-model="commentaire"
      rows="1"
      :disabled="desactive"
      aria-label="Commentaire du passage à ajouter"
      placeholder="Ajouter un commentaire"
    ></textarea>
  </article>
</template>

<style scoped>
.passage-a-placer { margin: .3rem 0; padding: .6rem .75rem; border: 2px dashed #2e73d8; border-radius: 8px; background: #f0f6ff; outline: none; scroll-margin: 1.2rem 0; }
.passage-a-placer:focus-visible { border-style: solid; }
.etiquette { margin: 0 0 .25rem; color: #1d4f91; font-size: .78rem; font-weight: 600; }
.provenance { margin: 0; color: #6b6b66; font-size: .78rem; }
blockquote { margin: .1rem 0 0; font-size: .95rem; line-height: 1.5; white-space: pre-wrap; }
textarea { display: block; width: 100%; box-sizing: border-box; margin: .4rem 0 0; padding: 0; border: 0; background: none; color: #5d6472; font: italic .85rem/1.4 inherit; font-family: inherit; outline: none; resize: none; field-sizing: content; }
textarea::placeholder { color: #6b7486; font-style: normal; }
</style>
