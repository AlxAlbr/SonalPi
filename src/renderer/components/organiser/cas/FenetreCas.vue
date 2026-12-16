<script setup lang="ts">
import { computed, ref } from 'vue'
import { normaliserNomCas } from '../../../../shared/corpus/cas'
import { utiliserSonal } from '../../../composables/sonal'
import { useModificationsSuccessives } from '../../../composables/corpus/useModificationsSuccessives'
import type { PassageCasProjete } from '../../../editor/cas'
import { apercevoirPassage } from '../../../editor/passages'
import FenetrePassages from '../partages/FenetrePassages.vue'
import FicheCas from './FicheCas.vue'
import PassagesCas from './PassagesCas.vue'

/**
 *  Fenêtre des cas ouverte depuis un entretien.
 *  Elle sert à modifier un cas et à ajouter le passage sélectionné à un ou plusieurs cas.
 */
const {
  associationCas, modificationCas, ajoutCasEnAttente, casOuvert, casOuvertId, listeCas, messageCas, modeTexteCas,
  donneesSourceOuverte, choisirCasDansFenetre, confirmerAjoutCas, fermerAjoutCas, fermerCas, ouvrirCasAssocie,
  lectureSeule, entretienEditable,
} = utiliserSonal()
const { executer, attendreModifications } = useModificationsSuccessives()

const ajout = computed(() => !modificationCas.value)
const titre = computed(() => ajout.value ? 'Ajouter à un cas' : lectureSeule.value ? 'Cas' : 'Modifier un cas')
/** Une première tentative a échoué : elle se termine avec les cas déjà choisis. */
const reprise = computed(() => Boolean(ajoutCasEnAttente.value))

const recherche = ref('')
const liste = computed(() => listeCas.value.filter((cas) =>
  `${cas.nom} ${cas.memo}`.toLocaleLowerCase('fr').includes(recherche.value.toLocaleLowerCase('fr'))))

// Destinations : des cas existants, un nouveau, ou les deux.
const ids = ref<string[]>([...(ajoutCasEnAttente.value?.casIds ?? [])])
const nouveau = ref(Boolean(ajoutCasEnAttente.value?.nouveauCas))
const nom = ref(ajoutCasEnAttente.value?.nouveauCas?.nom ?? '')
const memo = ref(ajoutCasEnAttente.value?.nouveauCas?.memo ?? '')
const memeNom = computed(() => nouveau.value && nom.value.trim()
  ? listeCas.value.find((cas) => normaliserNomCas(cas.nom) === normaliserNomCas(nom.value)) : undefined)
/** Cocher un cas montre aussitôt où le passage s'y ajoutera. */
function cocher(id: string, event: Event) {
  if ((event.target as HTMLInputElement).checked) void choisirCasDansFenetre(id)
}
function utiliserExistant() {
  if (!memeNom.value) return
  const { id } = memeNom.value
  if (!ids.value.includes(id)) ids.value.push(id)
  nouveau.value = false
  void choisirCasDansFenetre(id)
}

const dejaAjoute = computed(() => casOuvert.value?.rattachements
  .some(({ id }) => id === ajoutCasEnAttente.value?.rattachement.id) ?? false)
/** Le passage à ajouter, présenté comme ceux du cas. */
const passage = computed((): PassageCasProjete | null => {
  const selection = ajout.value ? associationCas.value : null
  const apercu = selection && apercevoirPassage(donneesSourceOuverte(), selection, modeTexteCas.value)
  if (!selection || !apercu) return null
  return {
    origine: { type: 'manuel', rattachementId: 'a-ajouter', source: { entretienId: selection.entretienId, repereId: '' } },
    etat: 'disponible', titreEntretien: selection.titreEntretien, ...apercu,
    from: selection.from, to: selection.to, diagnostic: null,
  }
})
const aAjouter = computed(() =>
  casOuvertId.value && ids.value.includes(casOuvertId.value) && !dejaAjoute.value ? passage.value : null)

const occupe = ref(false)
const erreur = ref('')
const pret = computed(() => reprise.value
  || (nouveau.value ? Boolean(nom.value.trim()) && !memeNom.value : ids.value.length > 0))
async function confirmer() {
  if (occupe.value || !pret.value || lectureSeule.value || !entretienEditable.value) return
  occupe.value = true
  erreur.value = ''
  try {
    await attendreModifications()
    await confirmerAjoutCas(ids.value, nouveau.value ? { nom: nom.value, memo: memo.value } : undefined)
  } catch (e) {
    erreur.value = e instanceof Error ? e.message : String(e)
    messageCas.value = null
  } finally {
    occupe.value = false
  }
}

const fiche = ref<InstanceType<typeof FicheCas> | null>(null)
async function peutFermer(): Promise<boolean> {
  // Quitter le champ en cours enregistre ce qui vient d'y être écrit.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  const terminees = await fiche.value?.terminerSaisies() ?? true
  await attendreModifications()
  return terminees || window.confirm('Le mémo n’a pas pu être enregistré. Fermer quand même ?')
}
async function fermer(abandonner = false) {
  if (!occupe.value && await peutFermer()) await fermerAjoutCas(abandonner)
}
async function ouvrirEnGrand() {
  const id = casOuvertId.value
  if (!id || !await peutFermer()) return
  fermerCas()
  await ouvrirCasAssocie(id)
}
</script>

<template>
  <FenetrePassages v-if="!ajout || associationCas" :titre="titre" :occupe="occupe" @fermer="fermer()">
    <template v-if="!ajout && casOuvert" #entete>
      <button class="lien" @click="ouvrirEnGrand">Ouvrir dans « Organiser et exporter »</button>
    </template>
    <template v-if="ajout && passage" #bandeau>
      <div class="passage-choisi">
        <p>{{ ['Passage à ajouter', passage.titreEntretien, passage.locuteurs.join(', ')].filter(Boolean).join(' — ') }}</p>
        <blockquote>{{ passage.texte }}</blockquote>
      </div>
    </template>

    <aside class="colonne" aria-label="Cas">
      <template v-if="ajout">
        <button v-if="!nouveau" class="bouton creer" :disabled="occupe || reprise" @click="nouveau = true">Créer un nouveau cas</button>
        <fieldset v-else class="creation" :disabled="occupe || reprise">
          <label>Nom du nouveau cas *<input v-model="nom" class="champ"></label>
          <p v-if="memeNom && !reprise" class="probleme">
            Le cas « {{ memeNom.nom }} » existe déjà.
            <button type="button" class="lien" @click="utiliserExistant">L’associer à la sélection</button>
          </p>
          <label>Mémo — facultatif<textarea v-model="memo" class="champ" rows="2"></textarea></label>
          <button type="button" class="lien" @click="nouveau = false">Ne pas créer de nouveau cas</button>
        </fieldset>
      </template>
      <template v-if="listeCas.length">
        <input v-model="recherche" class="champ recherche" type="search" placeholder="Rechercher un cas" aria-label="Rechercher un cas">
        <p v-if="ajout" class="consigne">Cochez les cas où ajouter le passage.</p>
        <p v-if="!liste.length" class="consigne">Aucun résultat pour cette recherche.</p>
        <div v-for="cas in liste" :key="cas.id" class="carte" :class="{ actif: cas.id === casOuvertId }">
          <input
            v-if="ajout"
            v-model="ids"
            type="checkbox"
            :value="cas.id"
            :aria-label="cas.nom"
            :disabled="occupe || reprise"
            @change="cocher(cas.id, $event)"
          >
          <button :aria-current="cas.id === casOuvertId ? 'true' : undefined" :title="ajout ? `Voir « ${cas.nom} »` : cas.nom" @click="choisirCasDansFenetre(cas.id)">{{ cas.nom }}</button>
        </div>
      </template>
      <p v-else class="consigne">Aucun cas pour le moment.</p>
    </aside>

    <main class="contenu" :class="{ large: ajout }">
      <p v-if="messageCas" class="erreur" role="alert">{{ messageCas }}</p>
      <PassagesCas v-if="casOuvert" :executer="executer" :a-ajouter="aAjouter" :retour-source="!ajout" />
      <p v-else class="vide">{{
        nouveau ? 'Le nouveau cas sera créé avec ce passage.'
        : ajout ? 'Cochez un cas pour voir son contenu et la place du passage.'
        : 'Choisissez un cas dans la liste.'
      }}</p>
    </main>

    <FicheCas v-if="!ajout" ref="fiche" class="colonne" dans-fenetre :executer="executer" />

    <template v-if="ajout" #pied>
      <div v-if="erreur" class="echec" role="alert">
        <p>L’ajout n’a pas pu être terminé. Vous pouvez réessayer ou fermer cette fenêtre.</p>
        <details><summary>Détails de l’erreur</summary>{{ erreur }}</details>
      </div>
      <p v-else-if="reprise" class="consigne">L’ajout reste à terminer.</p>
      <div class="actions">
        <button class="bouton" :disabled="occupe" @click="fermer(true)">{{ reprise ? 'Abandonner la tentative' : 'Annuler' }}</button>
        <button class="bouton fort" :disabled="occupe || !pret || lectureSeule || !entretienEditable" @click="confirmer">{{ occupe ? 'Ajout en cours…' : reprise ? 'Réessayer l’association' : nouveau ? 'Créer et associer' : 'Associer la sélection' }}</button>
      </div>
    </template>
  </FenetrePassages>
</template>

<style scoped>
.passage-choisi { padding: .5rem .9rem; border-bottom: 1px solid #cfe0f8; background: #f0f6ff; }
.passage-choisi p { margin: 0; color: #1d4f91; font-size: .78rem; }
.passage-choisi blockquote { max-height: 4.2rem; margin: .1rem 0 0; overflow-y: auto; font-size: .9rem; line-height: 1.4; white-space: pre-wrap; }

.creer { width: 100%; margin-bottom: .7rem; }
.creation { display: grid; gap: .5rem; min-width: 0; margin: 0 0 .7rem; padding: .6rem; border: 1px solid #2e73d8; border-radius: 6px; background: #f0f6ff; }
.creation label { display: grid; gap: .25rem; }
.recherche { margin-bottom: .5rem; }
.carte { display: flex; align-items: center; margin: 0 0 .4rem; border: 1px solid #ddd; border-radius: 6px; background: #fff; }
.carte:hover { border-color: #9db8e0; }
.carte.actif { border-color: #2e73d8; background: #f0f6ff; }
.carte input { flex: none; margin: 0 0 0 .6rem; }
.carte button { flex: 1; min-width: 0; margin: 0; padding: .5rem .6rem; border: 0; background: none; color: inherit; font: inherit; font-weight: 600; overflow-wrap: anywhere; text-align: left; cursor: pointer; }

.contenu { position: relative; display: flex; flex-direction: column; border: 1px solid #ddd; border-radius: 8px; background: #fff; overflow: hidden; }
.large { grid-column: 2 / -1; }
.vide { margin: 3rem auto 0; padding: 0 1rem; color: #6b6b66; font-size: .9rem; text-align: center; }

.consigne { margin: 0 0 .5rem; color: #5d6472; font-size: .8rem; }
.probleme { margin: 0; color: #a51e22; }
.echec { flex: 1 1 18rem; min-width: 0; color: #a51e22; font-size: .82rem; }
.echec p { margin: 0; }
.actions { display: flex; gap: .5rem; }
</style>
