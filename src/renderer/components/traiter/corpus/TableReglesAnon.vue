<script setup lang="ts">
import { computed } from 'vue'
import { abregerEntite, etatRegleAnon, type LignePresentationAnon, type TriAnon } from '../../../../shared/corpus/presentationAnon'
import BadgesAnon from './BadgesAnon.vue'
const props = defineProps<{
  lignes: LignePresentationAnon[]
  selection: string | null
  tri: TriAnon
  descendant: boolean
  frais: boolean
  collisions: Set<string>
  categories: string[]
  lectureSeule: boolean
  ajoutVarianteDisponible?: boolean
  retraitVarianteDisponible?: boolean
  renommageDisponible?: boolean
  dissociationDisponible?: boolean
  suppressionDisponible?: boolean
}>()
const emit = defineEmits<{
  selectionner: [id: string]
  trier: [colonne: TriAnon]
  categoriser: [id: string, categorie: string]
  modifierPseudos: [id: string, volet: 'alias' | 'pseudo']
  dissocier: [id: string]
  supprimerPartout: [id: string]
}>()
const modifiable = computed(() => props.renommageDisponible !== undefined || props.ajoutVarianteDisponible !== undefined || props.retraitVarianteDisponible !== undefined)
const modificationPossible = computed(() => !!(props.renommageDisponible || props.ajoutVarianteDisponible || props.retraitVarianteDisponible) && !props.lectureSeule)
function consulter(e: MouseEvent, id: string) {
  if (e.target instanceof Element && !e.target.closest('button, select')) emit('selectionner', id)
}
function ariaTri(colonne: TriAnon) {
  return props.tri !== colonne ? 'none' : props.descendant ? 'descending' : 'ascending'
}
</script>

<template>
  <table class="pseudo-table">
    <colgroup><col class="col-entite" /><col class="col-pseudo" /><col class="col-etat" /><col class="col-actions" /></colgroup>
    <thead>
      <tr>
        <th :aria-sort="ariaTri('entite')"><button title="Entité originale : trier" @click="emit('trier', 'entite')">Entité {{ tri === 'entite' ? descendant ? '↓' : '↑' : '↕' }}</button></th>
        <th :aria-sort="ariaTri('pseudo')"><button title="Pseudonyme de remplacement : trier" @click="emit('trier', 'pseudo')">Pseudo {{ tri === 'pseudo' ? descendant ? '↓' : '↑' : '↕' }}</button></th>
        <th title="État dans le corpus">État</th>
        <th>Actions</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="ligne in lignes" :key="ligne.regle.id" :class="[etatRegleAnon(ligne.scan?.total, frais), { sel: selection === ligne.regle.id }]" @click="consulter($event, ligne.regle.id)">
        <td class="cell-entite"><div class="valeur-action">
          <span :title="ligne.regle.entite.join(' / ')">{{ abregerEntite(ligne.regle.entite.join(' / ')) }}</span>
          <button v-if="modifiable" class="outil" :disabled="!modificationPossible" :aria-label="`Gérer les alias de ${ligne.regle.entite.join(' / ')}`" data-aide="Gérer les alias" @click="emit('modifierPseudos', ligne.regle.id, 'alias')">⋯</button>
        </div></td>
        <td class="cell-pseudo"><div class="valeur-action">
          <span><span>{{ ligne.regle.pseudos.join(' / ') }}</span><span v-if="collisions.has(ligne.regle.id)" class="collision" title="Pseudo également déclaré pour une autre entité ; les règles restent indépendantes" aria-label="Collision de pseudo"> ⚠</span></span>
          <button v-if="modifiable" class="outil" :disabled="!modificationPossible" :aria-label="`Modifier les pseudonymes de ${ligne.regle.entite.join(' / ')}`" data-aide="Renommer le pseudo" @click="emit('modifierPseudos', ligne.regle.id, 'pseudo')">✎</button>
        </div></td>
        <td class="cell-etat"><BadgesAnon :compteurs="ligne.scan?.total" :variantes="ligne.scan?.variantes" :frais="frais" /></td>
        <td class="cell-actions">
          <button class="loupe" :aria-label="`Voir les entretiens pour ${ligne.regle.entite.join(' / ')}`" :aria-pressed="selection === ligne.regle.id" title="Voir les entretiens concernés" @click="emit('selectionner', ligne.regle.id)">🔍</button>
          <button v-if="dissociationDisponible !== undefined" class="dissocier" :disabled="!dissociationDisponible || lectureSeule" :aria-label="`Dissocier globalement ${ligne.regle.entite.join(' / ')}`" :title="lectureSeule ? 'Corpus en lecture seule' : dissociationDisponible ? 'Dissocier du corpus en conservant les pseudonymes dans chaque entretien' : 'La dissociation n’est pas disponible pour ce corpus'" @click="emit('dissocier', ligne.regle.id)"><span aria-hidden="true">📄</span></button>
          <button v-if="suppressionDisponible !== undefined" class="supprimer-partout" :disabled="!suppressionDisponible || lectureSeule" :aria-label="`Supprimer partout ${ligne.regle.entite.join(' / ')}`" :title="lectureSeule ? 'Corpus en lecture seule' : suppressionDisponible ? 'Supprimer partout cette règle et les choix qui en dépendent' : 'La suppression partout n’est pas disponible pour ce corpus'" @click="emit('supprimerPartout', ligne.regle.id)"><span aria-hidden="true">✖</span></button>
          <select v-if="categories.length" class="cat-select" :value="ligne.regle.categorie ?? ''" :disabled="lectureSeule" :aria-label="`Catégorie de ${ligne.regle.entite.join(' / ')}`" @change="emit('categoriser', ligne.regle.id, ($event.target as HTMLSelectElement).value)">
            <option value="">—</option>
            <option v-if="ligne.regle.categorie && !categories.includes(ligne.regle.categorie)" :value="ligne.regle.categorie">{{ ligne.regle.categorie }}</option>
            <option v-for="categorie in categories" :key="categorie" :value="categorie">{{ categorie }}</option>
          </select>
          <span v-else-if="ligne.regle.categorie" class="categorie">{{ ligne.regle.categorie }}</span>
        </td>
      </tr>
      <tr v-if="!lignes.length"><td colspan="4">Aucune règle ne correspond aux filtres.</td></tr>
    </tbody>
  </table>
</template>

<style scoped>
.pseudo-table { width: 100%; min-width: 320px; table-layout: fixed; border-collapse: collapse; font-size: .85rem; }
/* Entité et pseudo se partagent la place ; état et actions gardent la largeur de leur contenu. */
.col-etat { width: 4.5rem; }
.col-actions { width: 4.75rem; }
th, td { border: 1px solid #ddd; padding: .35rem .4rem; text-align: left; overflow-wrap: anywhere; }
th { background: #f3f6fa; position: sticky; top: 0; z-index: 1; overflow-wrap: normal; }
th button { border: 0; background: transparent; cursor: pointer; text-align: center; font: inherit; font-weight: bold; }
th:nth-child(-n+4), td:nth-child(-n+3) { text-align: center; }
.cell-etat :deep(.badges-anon) { justify-content: center; max-width: 100%; }
.cell-entite, .cell-pseudo { color: #000; }
.cell-entite { font-style: italic; }
.cell-pseudo { white-space: pre-wrap; }
tbody tr:has(.cell-entite) { cursor: pointer; }
.valeur-action { display: flex; align-items: center; gap: .15rem; }
.valeur-action > span { flex: 1; min-width: 0; }
.outil { position: relative; flex: none; width: 1.5rem; height: 1.5rem; padding: 0; border: 0; border-radius: 4px; background: transparent; color: inherit; font-size: 1rem; cursor: pointer; }
.outil:disabled { cursor: default; opacity: .5; }
.outil:hover, .outil:focus-visible { background: #dce8f4; }
.outil:hover::after, .outil:focus-visible::after { content: attr(data-aide); position: absolute; z-index: 2; top: 100%; left: 50%; transform: translateX(-50%); padding: .2rem .4rem; border-radius: 4px; background: #283746; color: white; font: normal .8rem/1.3 sans-serif; white-space: nowrap; pointer-events: none; }
.ok { background: #e8f5e9; }
.todo { background: #fff3e0; }
.sel { outline: 2px solid #1565c0; outline-offset: -2px; }
.cell-actions { text-align: center; white-space: nowrap; }
.loupe { display: block; margin: 0 auto .1rem; padding: .18rem .4rem; border: 1px solid #aeb8c2; border-radius: 5px; background: #f7f8fa; cursor: pointer; font-size: 1.2rem; line-height: 1.15; }
.loupe:hover, .loupe[aria-pressed="true"] { background: #e2eaf2; border-color: #788b9d; }
.supprimer-partout, .dissocier { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; margin: .1rem; padding: 0; font-size: .75rem; vertical-align: middle; cursor: pointer; }
.supprimer-partout { color: #b00020; }
.supprimer-partout:disabled, .dissocier:disabled { cursor: default; opacity: .5; }
.cat-select, .categorie { display: block; max-width: 100%; margin: .25rem auto 0; border: 1px solid #bbb; border-radius: 999px; padding: .1rem .3rem; font-size: .72rem; background: white; }
.collision { color: #855000; }
</style>
