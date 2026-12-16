<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import type { Cas, FamilleCas } from '../../../../shared/corpus/cas'
import { pluriel, resumeCas } from './texteCas'

/** Colonne de gauche : tout ce qui concerne un cas entier ou une famille de cas. */
const props = defineProps<{
  /** Enregistre une modification à son tour ; vrai si elle a réussi. */
  executer: (action: () => Promise<unknown>) => Promise<boolean>
}>()
const emit = defineEmits<{
  ouvrir: [id: string]
  nouveau: []
  completer: [familleId: string]
  attributsFamille: [familleId: string]
  registre: []
}>()

const {
  listeCas, famillesCas, projectionsCas, casOuvertId, lectureSeule,
  renommerCas, supprimerCas, dissoudreFamilleCas, enregistrerContextePanneau,
} = utiliserSonal()

const recherche = ref('')
const replies = ref<string[]>([])
onBeforeUnmount(enregistrerContextePanneau('organiser-cas', () => {
  const etat = { recherche: recherche.value, replies: [...replies.value] }
  return () => { recherche.value = etat.recherche; replies.value = etat.replies }
}))

/** Les cas isolés d'abord, puis chaque famille avec ses cas. */
const groupes = computed(() => {
  const cle = recherche.value.trim().toLocaleLowerCase('fr')
  const trouves = listeCas.value.filter((cas) => `${cas.nom}\n${cas.memo}`.toLocaleLowerCase('fr').includes(cle))
  const familles = Object.values(famillesCas.value).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
  return [
    { famille: null, cas: trouves.filter((cas) => !cas.familleId || !famillesCas.value[cas.familleId]) },
    ...familles.map((famille) => ({ famille, cas: trouves.filter((cas) => cas.familleId === famille.id) })),
  ].filter(({ famille, cas }) => cas.length || (famille && !cle))
})
/** Une recherche montre toujours ses résultats. */
const deplie = (famille: FamilleCas | null) => !famille || Boolean(recherche.value.trim()) || !replies.value.includes(famille.id)
function plier(id: string) {
  replies.value = replies.value.includes(id) ? replies.value.filter((autre) => autre !== id) : [...replies.value, id]
}

const panneau = ref<HTMLElement | null>(null)
const menuId = ref<string | null>(null)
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

const renommage = ref<{ id: string; nom: string } | null>(null)
let enregistrement = false
async function commencerRenommage(cas: Cas) {
  menuId.value = null
  renommage.value = { id: cas.id, nom: cas.nom }
  await nextTick()
  panneau.value?.querySelector<HTMLInputElement>('.carte-cas .champ')?.select()
}
/** Entrée et la sortie du champ valident toutes les deux ; un nom vide annule. */
async function validerNom(cas: Cas) {
  const courant = renommage.value
  if (!courant || enregistrement) return
  const nom = courant.nom.trim()
  if (!nom || nom === cas.nom) {
    renommage.value = null
    return
  }
  enregistrement = true
  const reussi = await props.executer(() => renommerCas(nom, cas.id))
  enregistrement = false
  if (reussi && renommage.value === courant) renommage.value = null
}

async function supprimer(cas: Cas) {
  menuId.value = null
  if (!window.confirm(`Supprimer le cas « ${cas.nom} » ? Les passages restent dans leurs entretiens.`)) return
  await props.executer(() => supprimerCas(cas.id))
}

function choisir(action: () => void) {
  menuId.value = null
  action()
}
async function degrouper(famille: FamilleCas) {
  menuId.value = null
  if (famille.derivationsAttributs?.length) {
    if (window.confirm('Cette famille a des attributs calculés. Retirez-les avant de la dégrouper. Voulez-vous ouvrir ses attributs ?')) {
      emit('attributsFamille', famille.id)
    }
    return
  }
  const membres = listeCas.value.filter((cas) => cas.familleId === famille.id).map((cas) => cas.id)
  if (!window.confirm(`Dégrouper la famille « ${famille.nom} » ? Ses cas sont conservés, avec leurs passages.`)) return
  await props.executer(() => dissoudreFamilleCas(famille, membres))
}
</script>

<template>
  <aside ref="panneau" class="panneau liste-cas" aria-label="Liste des cas">
    <div class="corpus-tete">
      <h3>Cas</h3>
    </div>
    <button class="bouton" data-tour="nouveau-cas" :disabled="lectureSeule" @click="emit('nouveau')">＋ Nouveau cas</button>
    <input v-model="recherche" class="champ" type="search" placeholder="Rechercher un cas" aria-label="Rechercher un cas" />

    <div class="groupes">
      <p v-if="!listeCas.length && !groupes.length" class="vide">Aucun cas.</p>
      <p v-else-if="!groupes.length" class="vide">Aucun cas ne correspond.</p>
      <section v-for="{ famille, cas: membres } in groupes" :key="famille?.id ?? ''" :aria-label="famille ? `Famille ${famille.nom}` : 'Cas sans famille'">
        <div v-if="famille" class="famille">
          <button class="plier" :aria-expanded="deplie(famille)" :title="famille.nom" @click="plier(famille.id)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            <b>{{ famille.nom }}</b>
            <span>{{ membres.length }}</span>
          </button>
          <button
            class="points"
            :aria-label="`Actions sur la famille « ${famille.nom} »`"
            :aria-expanded="menuId === famille.id"
            @click="ouvrirMenu(famille.id)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
          </button>
          <div v-if="menuId === famille.id" class="menu">
            <button v-if="!lectureSeule" @click="choisir(() => emit('completer', famille.id))">Ajouter les cas manquants</button>
            <button @click="choisir(() => emit('attributsFamille', famille.id))">Attributs de la famille</button>
            <button v-if="!lectureSeule" @click="degrouper(famille)">Dégrouper, garder les cas…</button>
          </div>
        </div>
        <template v-if="deplie(famille)">
          <p v-if="!membres.length" class="vide">Aucun cas dans cette famille.</p>
          <div v-for="cas in membres" :key="cas.id" class="carte-cas" :class="{ actif: casOuvertId === cas.id }">
            <input
              v-if="renommage?.id === cas.id"
              v-model="renommage.nom"
              class="champ"
              aria-label="Nom du cas"
              @keydown.enter="validerNom(cas)"
              @keydown.esc="renommage = null"
              @blur="validerNom(cas)"
            />
            <template v-else>
              <button
                class="ouvrir"
                :aria-current="casOuvertId === cas.id ? 'true' : undefined"
                :title="cas.nom"
                @click="emit('ouvrir', cas.id)"
              >
                <b>{{ cas.nom }}</b>
                <span>
                  <em v-if="projectionsCas[cas.id]?.problemes" :title="pluriel(projectionsCas[cas.id].problemes, 'problème')">À vérifier</em>
                  {{ resumeCas(projectionsCas[cas.id]) }}
                </span>
              </button>
              <button
                v-if="!lectureSeule"
                class="points"
                :aria-label="`Actions sur le cas « ${cas.nom} »`"
                :aria-expanded="menuId === cas.id"
                @click="ouvrirMenu(cas.id)"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
              </button>
              <div v-if="menuId === cas.id" class="menu">
                <button @click="commencerRenommage(cas)">Renommer</button>
                <button class="supprimer" @click="supprimer(cas)">Supprimer le cas…</button>
              </div>
            </template>
          </div>
        </template>
      </section>
    </div>

    <button class="lien registre" @click="emit('registre')">Gérer les attributs du corpus</button>
  </aside>
</template>

<style scoped>
.liste-cas { display: flex; flex-direction: column; box-sizing: border-box; font-size: .82rem; }
.liste-cas > * { flex: none; }
.liste-cas > .champ { margin: .5rem 0 .8rem; }
/* Le lien du bas reste en bas, même avec peu de cas. */
.groupes { flex: 1 0 auto; }
.vide { margin: .3rem 0; color: #6b6b66; }
.famille { position: relative; display: flex; align-items: center; margin: .5rem 0 .2rem; }
.plier { flex: 1; display: flex; align-items: center; gap: .35rem; min-width: 0; margin: 0; padding: .35rem 0; border: 0; background: none; color: #444b5a; font: inherit; text-align: left; cursor: pointer; }
.plier b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.plier span { flex: none; color: #6b6b66; }
.plier svg { flex: none; width: .9rem; height: .9rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; transition: transform .15s; }
.plier[aria-expanded='true'] svg { transform: rotate(90deg); }
.carte-cas { position: relative; display: flex; align-items: center; min-height: 3.2rem; box-sizing: border-box; margin: 0 0 .4rem; border: 1px solid #ddd; border-radius: 6px; background: #fff; }
.carte-cas:hover { border-color: #9db8e0; }
.carte-cas.actif { border-color: #2e73d8; background: #f0f6ff; }
.carte-cas .champ { margin: 0 .5rem; }
.ouvrir { flex: 1; display: grid; gap: .15rem; min-width: 0; margin: 0; padding: .5rem 0 .5rem .6rem; border: 0; background: none; font: inherit; text-align: left; cursor: pointer; }
.ouvrir b, .ouvrir span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ouvrir span { color: #6b6b66; font-size: .76rem; }
.ouvrir em { color: #b3261e; font-style: normal; }
.ouvrir em::after { content: ' · '; color: #6b6b66; }
.registre { margin-top: .8rem; padding-top: .6rem; border-top: 1px solid #e5e5ef; }
</style>
