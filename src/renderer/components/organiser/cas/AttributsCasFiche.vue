<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { nettoyerMessage } from '../../../erreurs'
import { normaliserNomCas, porteeObservationsCas } from '../../../../shared/corpus/cas'
import type { AttributCasProjete, DiagnosticAttributCas } from '../../../../shared/corpus/observationsAttributs'
import { operationGlobaleEnCours } from '../../../operationGlobaleCorpus'

/**
 *  Attributs du cas ouvert : les uns se remplissent à la main,
 *  les autres sont repris des entretiens et se mettent à jour avec eux.
 */
const props = defineProps<{
  executer: (action: () => Promise<unknown>) => Promise<boolean>
  /** Vrai dans la fenêtre d'un entretien : créer un attribut demande l'écran des cas. */
  dansFenetre?: boolean
}>()
const emit = defineEmits<{ nouvelAttribut: []; attributsFamille: [familleId: string] }>()

const {
  casOuvert, casOuvertId, entretiensCas, variablesCas, attributsCas, attributsCasOuvert, lectureSeule,
  definirValeurAttribut, apercuDerivationPropre, ajouterDerivationPropre, retirerDerivationPropre,
} = utiliserSonal()

/** La fiche peut être affichée deux fois : chaque champ garde son propre libellé. */
const prefixe = useId()

const ETATS: Record<DiagnosticAttributCas['statut'], string> = {
  absent: 'Aucune valeur dans les entretiens.',
  coherent: '',
  'coherent-incomplet': 'Cette valeur manque à certains endroits.',
  incoherent: 'Plusieurs valeurs différentes : aucune n’est retenue.',
  'non-verifiable': 'Valeur impossible à vérifier pour l’instant.',
}
function etat(diagnostic: DiagnosticAttributCas | null): string {
  if (!diagnostic) return ''
  // Un cas sans problème attend que les autres cas de sa famille soient corrigés.
  const enCause = diagnostic.statut === 'incoherent' || diagnostic.statut === 'non-verifiable'
  if (diagnostic.suspensionFamille && !enCause) return 'En attente : cet attribut pose problème dans un autre cas de la famille.'
  return ETATS[diagnostic.statut]
}

/** Valeurs trouvées, réunies par entretien. */
function trouvees(attribut: AttributCasProjete): Array<{ id: string; titre: string; valeurs: string }> {
  const variable = variablesCas.value.find((v) => v.id === attribut.derivation?.variableSourceId)
  const parEntretien = new Map<string, Set<string>>()
  for (const { entretienId, valeur, invalide, sourceIllisible } of attribut.diagnostic?.observations ?? []) {
    const valeurs = parEntretien.get(entretienId) ?? new Set<string>()
    valeurs.add(sourceIllisible ? 'n’a pas pu être lu' : invalide ? 'valeur supprimée'
      : valeur === null ? 'sans valeur' : variable?.modalites.find((m) => m.id === valeur)?.lib ?? valeur)
    parEntretien.set(entretienId, valeurs)
  }
  return [...parEntretien].map(([id, valeurs]) => ({
    id, titre: entretiensCas.value.find((entretien) => entretien.id === id)?.nom ?? 'Entretien retiré', valeurs: [...valeurs].join(', '),
  }))
}

function enregistrerValeur(attributId: string, valeur: string) {
  const id = casOuvertId.value
  return props.executer(() => definirValeurAttribut(attributId, valeur.trim() || null, id))
}
async function retirer(attribut: AttributCasProjete) {
  const id = casOuvertId.value
  if (!id || !window.confirm(`Retirer l’attribut « ${attribut.definition?.lib ?? 'sans nom'} » de ce cas ?`)) return
  await props.executer(() => retirerDerivationPropre(id, attribut.attributId))
}

// Ajout : un seul choix, que la valeur soit à remplir ou à reprendre des entretiens.
const ajout = ref(false)
const choix = ref('')
const valeur = ref('')
const nom = ref('')
const prive = ref(false)
const apercu = ref<DiagnosticAttributCas | null>(null)
const erreur = ref('')
const occupe = ref(false)

const parOrdre = computed(() => Object.values(attributsCas.value)
  .sort((a, b) => a.ordre - b.ordre || a.lib.localeCompare(b.lib, 'fr')))
const aRemplir = computed(() => parOrdre.value.filter((definition) =>
  (definition.type === 'texte' || definition.modalites.length)
  && attributsCasOuvert.value.every((attribut) => attribut.attributId !== definition.id)))
/** Une famille partage ses attributs calculés : ils s'ajoutent pour tous ses cas à la fois. */
const aReprendre = computed(() => {
  const cas = casOuvert.value
  const portee = cas && !cas.familleId ? porteeObservationsCas(cas) : null
  if (!portee) return []
  return variablesCas.value.filter((variable) => variable.portee === portee
    && attributsCasOuvert.value.every((attribut) => attribut.derivation?.variableSourceId !== variable.id))
})
const definition = computed(() => aRemplir.value.find(({ id }) => choix.value === `attribut:${id}`) ?? null)
const variable = computed(() => aReprendre.value.find(({ id }) => choix.value === `variable:${id}`) ?? null)
/** Un attribut du même nom est réutilisé : il garde ses réglages. */
const existant = computed(() => parOrdre.value.find((autre) => normaliserNomCas(autre.lib) === normaliserNomCas(nom.value)) ?? null)
const dejaSurLeCas = computed(() => Boolean(existant.value
  && attributsCasOuvert.value.some((attribut) => attribut.attributId === existant.value!.id)))
const calculable = computed(() => Boolean(apercu.value)
  && apercu.value!.statut !== 'incoherent' && apercu.value!.statut !== 'non-verifiable')
const pret = computed(() => definition.value ? Boolean(valeur.value.trim())
  : Boolean(variable.value && calculable.value && nom.value.trim() && !dejaSurLeCas.value))

function ouvrirAjout() {
  choix.value = ''
  ajout.value = true
}
watch(choix, async (courant) => {
  valeur.value = ''
  erreur.value = ''
  apercu.value = null
  if (!variable.value || !casOuvertId.value) return
  nom.value = variable.value.lib
  prive.value = variable.value.priv ?? false
  try {
    const resultat = await apercuDerivationPropre(casOuvertId.value, variable.value.id)
    if (choix.value === courant) apercu.value = resultat
  } catch (e) {
    if (choix.value === courant) erreur.value = nettoyerMessage(e)
  }
})
// Un attribut créé depuis ce formulaire y est aussitôt choisi.
watch(() => aRemplir.value.map(({ id }) => id), (ids, avant) => {
  const nouveau = ids.find((id) => !avant.includes(id))
  if (ajout.value && !choix.value && nouveau) choix.value = `attribut:${nouveau}`
})
async function ajouter() {
  const id = casOuvertId.value
  if (!id || !pret.value || occupe.value) return
  const source = variable.value
  const attribut = definition.value
  occupe.value = true
  const reussi = attribut
    ? await enregistrerValeur(attribut.id, valeur.value)
    : await props.executer(async () => {
      const ajoute = await ajouterDerivationPropre(id, {
        variableSourceId: source!.id,
        ...(existant.value ? { attributExistantId: existant.value.id } : { nouvelleDefinition: { lib: nom.value, priv: prive.value } }),
      })
      // Une confirmation refusée laisse la saisie en place.
      if (!ajoute) throw new Error('Ajout annulé.')
    })
  occupe.value = false
  if (reussi) ajout.value = false
}
</script>

<template>
  <section v-if="casOuvert" class="attributs-cas" aria-label="Attributs du cas">
    <h3>Attributs</h3>
    <p v-if="!attributsCasOuvert.length" class="aide">Aucun attribut sur ce cas.</p>
    <div v-for="attribut in attributsCasOuvert" :key="attribut.attributId" class="attribut">
      <label :for="attribut.origine === 'saisi' ? `${prefixe}-${attribut.attributId}` : undefined">
        {{ attribut.definition?.lib ?? 'Attribut supprimé' }}
        <small v-if="attribut.definition?.priv">privé</small>
      </label>
      <template v-if="attribut.origine === 'saisi'">
        <select
          v-if="attribut.definition?.type === 'modalites'"
          :id="`${prefixe}-${attribut.attributId}`"
          :key="attribut.valeurSaisie ?? ''"
          class="champ"
          :value="attribut.valeurSaisie ?? ''"
          :disabled="lectureSeule"
          @change="enregistrerValeur(attribut.attributId, ($event.target as HTMLSelectElement).value)"
        >
          <option value="">Retirer l’attribut</option>
          <option v-for="modalite in attribut.definition.modalites" :key="modalite.id" :value="modalite.id">{{ modalite.lib }}</option>
        </select>
        <input
          v-else
          :id="`${prefixe}-${attribut.attributId}`"
          :key="`texte-${attribut.valeurSaisie ?? ''}`"
          class="champ"
          :value="attribut.valeurSaisie ?? ''"
          :disabled="lectureSeule"
          @change="enregistrerValeur(attribut.attributId, ($event.target as HTMLInputElement).value)"
        />
      </template>
      <details v-else class="calcul">
        <summary title="Repris des entretiens. Cliquez pour voir d’où vient la valeur.">
          <span>{{ attribut.diagnostic?.valeurLibelle ?? '—' }}</span>
          <small>calculé</small>
        </summary>
        <ul>
          <li v-for="ligne in trouvees(attribut)" :key="ligne.id">{{ ligne.titre }} : <b>{{ ligne.valeurs }}</b></li>
        </ul>
        <button v-if="attribut.origine === 'derivation-propre'" class="lien retrait" :disabled="lectureSeule" @click="retirer(attribut)">Retirer l’attribut</button>
      </details>
      <p v-if="etat(attribut.diagnostic)" class="etat" :class="{ probleme: !attribut.diagnostic?.valeurLibelle && attribut.diagnostic?.statut !== 'absent' }">
        {{ etat(attribut.diagnostic) }}
      </p>
    </div>

    <button v-if="!ajout" class="lien ajouter" :disabled="lectureSeule" @click="ouvrirAjout">+ Ajouter un attribut</button>
    <form v-else class="boite" aria-label="Ajouter un attribut" @submit.prevent="ajouter">
      <template v-if="aRemplir.length || aReprendre.length">
        <label :for="`${prefixe}-choix`">Attribut</label>
        <select :id="`${prefixe}-choix`" v-model="choix" class="champ" :disabled="occupe">
          <option value="" disabled>Choisir…</option>
          <optgroup v-if="aRemplir.length" label="À remplir vous-même">
            <option v-for="{ id, lib } in aRemplir" :key="id" :value="`attribut:${id}`">{{ lib }}</option>
          </optgroup>
          <optgroup v-if="aReprendre.length" label="Repris des entretiens">
            <option v-for="{ id, lib } in aReprendre" :key="id" :value="`variable:${id}`">{{ lib }}</option>
          </optgroup>
        </select>
      </template>
      <p v-else class="aide">Aucun attribut à ajouter. {{ dansFenetre ? 'Vous pouvez en créer dans l’écran des cas.' : 'Créez-en un pour l’utiliser dans vos cas.' }}</p>

      <template v-if="definition">
        <label :for="`${prefixe}-valeur`">Valeur</label>
        <select v-if="definition.type === 'modalites'" :id="`${prefixe}-valeur`" v-model="valeur" class="champ">
          <option value="" disabled>Choisir…</option>
          <option v-for="modalite in definition.modalites" :key="modalite.id" :value="modalite.id">{{ modalite.lib }}</option>
        </select>
        <input v-else :id="`${prefixe}-valeur`" v-model="valeur" class="champ" />
      </template>
      <template v-else-if="variable">
        <p v-if="apercu" :class="calculable ? 'aide' : 'probleme'" role="status">
          <template v-if="apercu.valeurLibelle">Valeur trouvée : « {{ apercu.valeurLibelle }} ». Elle suivra les entretiens.</template>
          {{ etat(apercu) }}
        </p>
        <p v-else-if="!erreur" class="aide" role="status">Lecture des entretiens…</p>
        <template v-if="calculable">
          <label :for="`${prefixe}-nom`">Nom de l’attribut</label>
          <input :id="`${prefixe}-nom`" v-model="nom" class="champ" />
          <p v-if="dejaSurLeCas" class="probleme">Ce cas a déjà un attribut de ce nom.</p>
          <label v-if="!existant" class="case"><input v-model="prive" type="checkbox" /> Attribut privé</label>
          <p v-if="variable.priv && !(existant ? existant.priv : prive)" class="probleme">
            La variable « {{ variable.lib }} » est privée : ce nouvel attribut montrerait ses valeurs.
          </p>
        </template>
      </template>
      <p v-if="erreur" class="probleme" role="alert">{{ erreur }}</p>

      <div class="choix-final">
        <button type="button" class="bouton" :disabled="occupe" @click="ajout = false">Annuler</button>
        <button class="bouton fort" :disabled="!pret || occupe || operationGlobaleEnCours">Ajouter</button>
      </div>
      <template v-if="!dansFenetre">
        <button type="button" class="lien" @click="emit('nouvelAttribut')">Créer un nouvel attribut</button>
        <button v-if="casOuvert.familleId" type="button" class="lien" @click="emit('attributsFamille', casOuvert.familleId)">
          Reprendre une valeur des entretiens pour toute la famille
        </button>
      </template>
    </form>
  </section>
</template>

<style scoped>
.attribut { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); align-items: center; gap: .2rem .5rem; margin-top: .5rem; }
.attribut > label { overflow-wrap: anywhere; }
small { color: #6b6b66; font-size: .74rem; }
.attribut .etat { grid-column: 1 / -1; margin: 0 0 .3rem; color: #6b6b66; font-size: .78rem; }
.attribut .etat.probleme, .probleme { color: #b3261e; font-size: .78rem; }
.attribut .calcul summary { display: flex; align-items: center; justify-content: space-between; gap: .4rem; width: auto; min-height: 2rem; box-sizing: border-box; padding: .2rem .5rem; border-radius: 6px; background: #eff1f6; color: #222; list-style: none; }
.attribut .calcul summary:hover { background: #e4e9f3; text-decoration: none; }
.calcul summary span { overflow-wrap: anywhere; }
/* Le détail prend toute la largeur de la colonne, pas seulement celle de la valeur. */
.calcul[open] { grid-column: 1 / -1; }
.calcul ul { margin: .4rem 0 0; padding-left: 1.1rem; line-height: 1.4; }
.lien.retrait { margin-top: .3rem; color: #b3261e; }
.ajouter { margin-top: .5rem; }
.boite { display: grid; gap: .4rem; margin-top: .7rem; padding: .65rem; border: 1px solid #ddd; border-radius: 8px; background: #fff; }
.boite p { margin: 0; }
.case { display: flex; align-items: center; gap: .4rem; }
.case input { margin: 0; }
.choix-final { display: flex; justify-content: flex-end; gap: .4rem; margin-top: .2rem; }
</style>
