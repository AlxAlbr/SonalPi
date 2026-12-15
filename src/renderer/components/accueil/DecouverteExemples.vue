<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { utiliserSonal } from '../../composables/sonal'
import { EXEMPLES } from '../../../shared/exemples'
import CatalogueParcours from './CatalogueParcours.vue'
import TelechargementExemple from './TelechargementExemple.vue'
import InstallationParcours from './InstallationParcours.vue'
const {
  catalogueParcoursOuvert, explorationExemples, fermerDecouverte, etatExemples,
  explorerExemple, operationExemple, erreurExemples, demandeTelechargement, demandeInstallation, retrouverTravail, ouvrirCopie, supprimerCopie,
} = utiliserSonal()
const dialogue = ref<HTMLDialogElement | null>(null)
const ouvert = computed(() => catalogueParcoursOuvert.value || explorationExemples.value)
watch(ouvert, async (valeur) => {
  await nextTick()
  if (valeur && !dialogue.value?.open) dialogue.value?.showModal()
  if (!valeur && dialogue.value?.open) dialogue.value.close()
}, { immediate: true })
const libre = (id: string) => etatExemples.value?.travaux.find((t) => t.id === etatExemples.value?.libres[id as 'synth' | 'synth-annote'])
/** Copies d'un exemple : la dernière utilisée d'abord, puis les plus récemment ouvertes. */
const copies = (id: string) => {
  const derniere = libre(id)?.id
  return (etatExemples.value?.travaux.filter((t) => t.usage === 'libre' && t.exemple === id) ?? [])
    .reverse().sort((a, b) => Number(b.id === derniere) - Number(a.id === derniere))
}
const nomDossier = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir
const dossierParent = (dir: string) => dir.slice(0, dir.lastIndexOf(nomDossier(dir))).replace(/[\\/]$/, '')
</script>
<template>
  <Teleport to="body">
    <dialog ref="dialogue" class="modale-catalogue-parcours" :class="{ 'voile-catalogue-parcours': ouvert, exploration: explorationExemples }" aria-labelledby="titre-modale-parcours" @cancel.prevent="fermerDecouverte">
      <header>
        <h2 id="titre-modale-parcours">
          {{ explorationExemples ? 'Explorer les corpus exemples' : 'Choisir un parcours pas à pas' }}
        </h2>
        <button v-if="explorationExemples" class="croix" aria-label="Fermer les exemples" title="Fermer" :disabled="operationExemple" @click="fermerDecouverte">✕</button>
        <button v-else :disabled="operationExemple" @click="fermerDecouverte">Fermer les parcours</button>
      </header>
      <p>{{ explorationExemples ? 'Essayez librement les outils sur votre propre copie.' : 'Choisissez ce que vous voulez apprendre. Consulter les parcours ne change pas votre corpus actif.' }}</p>
      <p v-if="!etatExemples" role="status">Lecture de vos travaux…</p>
      <div v-if="explorationExemples" class="exemples">
        <section v-for="exemple in EXEMPLES" :key="exemple.id" class="exemple">
          <div>
            <p class="objectif">{{ exemple.objectif }}</p>
            <h3>{{ exemple.titre }}</h3>
          </div>
          <p>{{ exemple.resume }}</p>
          <div>
            <template v-if="libre(exemple.id)?.etat === 'absent'">
              <p>Nous ne retrouvons plus « {{ nomDossier(libre(exemple.id)!.dir) }} ».</p>
              <button class="principal" :disabled="operationExemple" @click="retrouverTravail(libre(exemple.id)!)">Retrouver mon dossier…</button>
            </template>
            <button v-else class="principal" :disabled="operationExemple || !etatExemples" @click="explorerExemple(exemple.id)">{{ libre(exemple.id) ? 'Reprendre' : 'Télécharger…' }}</button>
          </div>
          <div>
            <template v-if="libre(exemple.id)">
              <p v-if="libre(exemple.id)!.etat !== 'absent'" class="chemin" :title="libre(exemple.id)!.dir">{{ nomDossier(libre(exemple.id)!.dir) }}</p>
              <details v-if="copies(exemple.id).length > 1">
                <summary>Mes copies ({{ copies(exemple.id).length }})</summary>
                <ul>
                  <li v-for="copie in copies(exemple.id)" :key="copie.id" :title="copie.dir">
                    <div class="copie">
                      <strong>{{ nomDossier(copie.dir) }}</strong>
                      <span v-if="copie.id === libre(exemple.id)!.id"> (dernière utilisée)</span>
                      <span class="chemin parent">{{ copie.etat === 'absent' ? 'Dossier introuvable' : dossierParent(copie.dir) }}</span>
                    </div>
                    <button v-if="copie.etat === 'absent'" :disabled="operationExemple" @click="retrouverTravail(copie)">Retrouver…</button>
                    <button v-else :disabled="operationExemple" :aria-label="`Ouvrir ${nomDossier(copie.dir)}`" @click="ouvrirCopie(copie)">Ouvrir</button>
                    <button class="supprimer" :disabled="operationExemple" :aria-label="`Supprimer ${nomDossier(copie.dir)}`" title="Supprimer cette copie" @click="supprimerCopie(copie)">Supprimer</button>
                  </li>
                </ul>
                <button class="lien" :disabled="operationExemple" @click="explorerExemple(exemple.id, true)">Télécharger une copie neuve…</button>
              </details>
              <button v-else class="lien" :disabled="operationExemple" @click="explorerExemple(exemple.id, true)">Télécharger une copie neuve…</button>
            </template>
          </div>
        </section>
      </div>
      <CatalogueParcours v-else />
      <p v-if="erreurExemples" class="erreur" role="alert">{{ erreurExemples }}</p>
    </dialog>
  </Teleport>
  <TelechargementExemple v-if="demandeTelechargement" />
  <InstallationParcours v-if="demandeInstallation" />
</template>
<style scoped>
dialog { width: min(900px, 94vw); max-height: 94vh; overflow: auto; border: 1px solid #bdcde0; border-radius: 12px; padding: 1.2rem; background: #fff; }
dialog::backdrop { background: rgba(0,0,0,.48); }
header { display: flex; justify-content: space-between; align-items: start; gap: 1rem; }
h2 { margin: 0; font-size: 1.1rem; color: #1565c0; } h3 { font-size: 1rem; }
p, button, summary { font-size: .85rem; } p { line-height: 1.5; }
button { border: 1px solid #bdcde0; background: white; border-radius: 6px; padding: .5rem .7rem; cursor: pointer; }
button:focus-visible, summary:focus-visible { outline: 3px solid #ae5b00; outline-offset: 3px; }
.exploration { width: min(720px, 94vw); }
.croix { border: 0; font-size: 1rem; line-height: 1; }
/* Les lignes sont partagées entre les deux cartes, pour aligner leurs boutons. */
.exemples { display: grid; grid-template-columns: 1fr 1fr; gap: .7rem 1rem; }
.exemple { display: grid; grid-template-rows: subgrid; grid-row: span 4; align-content: start; padding: .9rem; border: 1px solid #cfd8e6; border-radius: 8px; }
.exemple h3, .exemple p { margin: 0; }
.objectif { color: #44566a; }
.principal { color: white; background: #2368ae; }.chemin { overflow-wrap: anywhere; color: #44566a; }
.lien { border: 0; padding: .4rem 0; color: #1565c0; text-align: left; }
summary { cursor: pointer; margin-top: .5rem; font-size: .85rem; }
ul { list-style: none; margin: .5rem 0; padding: 0; }
li { display: flex; align-items: center; gap: .5rem; padding: .4rem 0; border-top: 1px solid #e3e9f1; font-size: .85rem; }
.copie { flex: 1; min-width: 0; overflow-wrap: anywhere; }.parent { display: block; font-size: .78rem; }
.supprimer { color: #8c231b; }
.erreur { color: #8c231b; background: #ffebe8; padding: .7rem; }
@media (max-width: 620px) { .exemples { grid-template-columns: 1fr; } header { flex-wrap: wrap; } }
</style>
