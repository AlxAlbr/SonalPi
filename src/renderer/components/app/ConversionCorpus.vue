<script setup lang="ts">
// La connexion Nextcloud contient son propre formulaire : cette fenêtre n'en est pas un.
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { utiliserSonal } from '../../composables/sonal'
import { useProjetGitLab } from '../../composables/corpus/useProjetGitLab'
import ConnexionNextcloud from '../accueil/ConnexionNextcloud.vue'
import ChoixProjetGitLab from '../accueil/ChoixProjetGitLab.vue'
import AideGitLab from '../accueil/AideGitLab.vue'
import type { ConnexionNextcloudPublique } from '../../../shared/webdav'

/** Copie du corpus ouvert vers Nextcloud, GitLab ou ce poste.
 *  L'original n'est pas modifié ; la copie est ouverte à sa place. */
const props = defineProps<{ sens: 'vers-distant' | 'vers-local' }>()
const emit = defineEmits<{ fermer: [] }>()
const {
  dossierCourantNom,
  audiosCorpus,
  convertirVersNextcloud,
  convertirVersGitLab,
  convertirVersLocal,
} = utiliserSonal()

const nom = ref(dossierCourantNom.value)
const champNom = ref<HTMLInputElement | null>(null)
const connexion = ref<ConnexionNextcloudPublique | null>(null)
const cheminNextcloud = ref('')
const dossierLocal = ref<string | null>(null)
const enCours = ref(false)
const progression = ref<string | null>(null)
const erreur = ref<string | null>(null)
const dossierExistant = ref<string | null>(null)

const versDistant = computed(() => props.sens === 'vers-distant')
const fournisseur = ref<'nextcloud' | 'gitlab'>('nextcloud')
const versGitLab = computed(() => versDistant.value && fournisseur.value === 'gitlab')

// GitLab : projet vierge, et dossier Nextcloud pour les audios s'il y en a.
const projetGitLab = useProjetGitLab({ enCours, erreur })
const aideGitLabOuverte = ref(false)
const connexionMedias = ref<ConnexionNextcloudPublique | null>(null)
const cheminMedias = ref('')
const avecAudios = computed(() => Object.values(audiosCorpus.value).some((media) => media.audio))
const projetGitLabPret = computed(() => {
  const { urlProjet, chargement, connexionEnCours, authentification, compteCourant, jetonPersonnel } = projetGitLab
  return urlProjet.value.trim().length > 0 && !chargement.value && !connexionEnCours.value &&
    (authentification.value === 'oauth' || compteCourant.value?.connecte === true || jetonPersonnel.value.trim().length > 0)
})

const emplacementChoisi = computed(() => {
  if (!versDistant.value) return dossierLocal.value !== null
  if (versGitLab.value) return projetGitLabPret.value && (!avecAudios.value || connexionMedias.value !== null)
  return connexion.value !== null
})
const pret = computed(() => !enCours.value && emplacementChoisi.value && nom.value.trim().length > 0)

const arreterProgression = window.sonal.conversion.surProgression(({ message }) => {
  if (enCours.value) progression.value = message
})
onBeforeUnmount(arreterProgression)
onMounted(() => { if (!versDistant.value) champNom.value?.focus() })

function fermer(): void {
  if (!enCours.value) emit('fermer')
}

async function choisirDossierLocal(): Promise<void> {
  const choix = await window.sonal.dialog.choisirDossier('projet')
  if (!choix) return
  dossierLocal.value = choix
  dossierExistant.value = null
}

async function convertir(): Promise<void> {
  if (!pret.value) return
  erreur.value = null
  dossierExistant.value = null
  // Connexion à GitLab et vérification du projet, comme à la création d'un corpus.
  if (versGitLab.value && !(await projetGitLab.charger() && projetGitLab.demande.value)) return
  enCours.value = true
  progression.value = null
  try {
    let resultat
    if (versGitLab.value) {
      const medias = connexionMedias.value
        ? { sessionId: connexionMedias.value.sessionId, chemin: cheminMedias.value }
        : null
      resultat = await convertirVersGitLab(projetGitLab.demande.value!, nom.value.trim(), medias)
    } else if (versDistant.value) {
      resultat = await convertirVersNextcloud(connexion.value!.sessionId, cheminNextcloud.value, nom.value.trim())
    } else {
      resultat = await convertirVersLocal(dossierLocal.value!, nom.value.trim())
    }
    if (resultat.ok) {
      emit('fermer')
      return
    }
    if (resultat.raison === 'dossier-existant') {
      // Proposer un autre nom : le dossier existant n'est jamais réutilisé.
      dossierExistant.value = resultat.dossier
      await nextTick()
      champNom.value?.focus()
      champNom.value?.select()
    } else {
      erreur.value = resultat.note
    }
  } catch (e) {
    erreur.value = e instanceof Error ? e.message : 'La conversion a échoué.'
  } finally {
    enCours.value = false
    progression.value = null
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="voile-conversion" @click.self="fermer" @keydown.esc.prevent="fermer">
      <div
        class="modale-conversion"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titre-conversion-corpus"
      >
        <h3 id="titre-conversion-corpus">
          {{ versDistant ? 'Convertir en corpus distant' : 'Convertir en corpus local' }}
        </h3>

        <div v-if="versDistant" class="onglets-fournisseur" role="tablist" aria-label="Destination">
          <button
            type="button"
            role="tab"
            :class="{ actif: fournisseur === 'nextcloud' }"
            :aria-selected="fournisseur === 'nextcloud'"
            :disabled="enCours"
            @click="fournisseur = 'nextcloud'; erreur = null"
          >
            Nextcloud
          </button>
          <button
            type="button"
            role="tab"
            :class="{ actif: fournisseur === 'gitlab' }"
            :aria-selected="fournisseur === 'gitlab'"
            :disabled="enCours"
            @click="fournisseur = 'gitlab'; erreur = null"
          >
            GitLab
          </button>
        </div>

        <p class="intro">
          <template v-if="versGitLab">
            Une copie de ce corpus sera publiée dans un projet GitLab vierge, avec ses entretiens.
            Les audios seront copiés dans un dossier de votre Nextcloud. Les documents du projet
            ne sont pas copiés : un corpus GitLab ne les gère pas encore.
            Le corpus actuel reste tel quel sur ce poste.
          </template>
          <template v-else-if="versDistant">
            Une copie de ce corpus sera créée sur votre Nextcloud, avec ses entretiens, leurs audios
            et les documents du projet. Le corpus actuel reste tel quel sur ce poste.
          </template>
          <template v-else>
            Une copie de ce corpus sera créée sur ce poste, avec ses entretiens, leurs audios
            et les documents du projet. Le corpus en ligne reste tel quel sur le serveur.
          </template>
          La copie s’ouvrira ensuite.
        </p>

        <template v-if="versGitLab">
          <div class="intro-gitlab">
            <span class="intro">
              Le projet doit déjà exister et ne contenir qu’un README, une licence ou un .gitignore.
            </span>
            <button class="lien" type="button" @click="aideGitLabOuverte = true">
              Voir le guide de préparation GitLab
            </button>
          </div>
          <ChoixProjetGitLab :projet="projetGitLab" :en-cours="enCours" />
          <div v-if="avecAudios" class="bloc-medias">
            <ConnexionNextcloud
              mode="medias"
              @update:connexion="connexionMedias = $event"
              @update:chemin="cheminMedias = $event"
            />
          </div>
        </template>
        <ConnexionNextcloud
          v-else-if="versDistant"
          mode="creer"
          @update:connexion="connexion = $event"
          @update:chemin="cheminNextcloud = $event; dossierExistant = null"
        />
        <div v-else class="question">
          <span class="q-lbl">Emplacement de la copie</span>
          <button type="button" class="choisir-dossier" :disabled="enCours" @click="choisirDossierLocal">
            {{ dossierLocal ?? 'Choisir un dossier…' }}
          </button>
        </div>

        <label class="question">
          <span class="q-lbl">Nom du nouveau corpus</span>
          <input
            ref="champNom"
            v-model="nom"
            class="champ-nom"
            type="text"
            :disabled="enCours"
            @input="dossierExistant = null"
            @keyup.enter="convertir"
          />
          <span v-if="!versGitLab" class="aide">Un nouveau dossier portant ce nom sera créé à l’emplacement choisi.</span>
        </label>

        <p v-if="dossierExistant" class="msg" role="alert">
          Un dossier « {{ dossierExistant }} » existe déjà à cet emplacement.
          Donnez un autre nom au nouveau corpus, ou choisissez un autre emplacement.
        </p>
        <p v-if="erreur" class="msg" role="alert">{{ erreur }}</p>
        <p v-if="enCours" class="progression" role="status">
          {{ progression ?? 'Préparation de la copie…' }}
        </p>

        <div class="actions">
          <button type="button" :disabled="enCours" @click="fermer">Annuler</button>
          <button type="button" class="valider" :disabled="!pret" @click="convertir">
            {{ enCours ? 'Conversion…' : 'Convertir et ouvrir' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
  <AideGitLab v-if="aideGitLabOuverte" @fermer="aideGitLabOuverte = false" />
</template>

<style scoped>
.voile-conversion { position: fixed; inset: 0; z-index: 60; background: #0006; display: grid; place-items: center; }
.modale-conversion {
  background: white;
  padding: 1.1rem 1.2rem;
  border-radius: 10px;
  width: min(600px, 94vw);
  max-height: 90vh;
  overflow: auto;
  display: grid;
  gap: 0.75rem;
}
h3 { margin: 0; color: #0277bd; }
p { margin: 0; }
.intro, .aide { font-size: 0.8rem; color: #555; }
.question { display: grid; gap: 0.35rem; }
.q-lbl { font-size: 0.82rem; font-weight: 600; }
.champ-nom, .choisir-dossier {
  border: 1px solid #ccc;
  border-radius: 6px;
  padding: 0.45rem 0.6rem;
  font-size: 0.85rem;
  background: white;
}
.choisir-dossier { text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.msg { background: #fdecea; color: #b3261e; border: 1px solid #f3b4ad; border-radius: 6px; padding: 0.4rem 0.55rem; font-size: 0.8rem; }
.progression { font-size: 0.8rem; color: #0277bd; }
.onglets-fournisseur { display: flex; gap: 0.35rem; border-bottom: 1px solid #ddd; padding-bottom: 0.35rem; }
.onglets-fournisseur button { border: 1px solid transparent; background: transparent; border-radius: 6px 6px 0 0; padding: 0.45rem 0.8rem; cursor: pointer; }
.onglets-fournisseur button.actif { border-color: #ddd; border-bottom-color: white; background: #f5f9ff; color: #1565c0; font-weight: 600; }
.intro-gitlab { display: flex; align-items: center; justify-content: space-between; gap: 0.8rem; }
.lien { flex-shrink: 0; border: 0; background: transparent; color: #1565c0; font-size: 0.76rem; text-decoration: underline; cursor: pointer; padding: 0; }
.bloc-medias { border-top: 1px solid #e3e8ee; padding-top: 0.6rem; }
.actions { display: flex; justify-content: flex-end; gap: 0.5rem; }
.actions button { border: 1px solid #bdcde0; background: white; border-radius: 6px; padding: 0.45rem 0.8rem; cursor: pointer; }
.actions .valider { background: #2368ae; color: white; }
button:disabled { opacity: 0.55; cursor: not-allowed; }
</style>
