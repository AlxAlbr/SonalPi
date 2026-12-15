<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { nettoyerMessage } from '../../../erreurs'
import type { EtatTranscrimoi, VersionProposee } from '../../../../shared/transcription'

/**
 *  Installation de Transcrimoi et choix de sa version, dans la fenêtre d'ajout d'un entretien.
 *  Une version installée reste utilisée tant que l'utilisateur n'en choisit pas une autre.
 */
const {
  etatTranscrimoi,
  versionsTranscrimoi,
  installationTranscrimoi,
  installerTranscrimoi,
  annulerInstallationTranscrimoi,
  localiserTranscrimoi,
  ouvrirPageTranscrimoi,
} = utiliserSonal()

const pret = computed(() => etatTranscrimoi.value?.etat === 'pret')
const versionActive = computed(() => versionsTranscrimoi.value.find((v) => v.active))
const choix = ref('')
const versionChoisie = computed(() => versionsTranscrimoi.value.find((v) => v.id === choix.value))
const enCours = ref(false)
const erreur = ref<string | null>(null)

// Le choix part de la version utilisée, sinon de la version recommandée.
watch(versionsTranscrimoi, (versions) => {
  if (!versions.some((v) => v.id === choix.value)) choix.value = (versionActive.value ?? versions[0])?.id ?? ''
}, { immediate: true })

const nomActif = computed(() => {
  if (versionActive.value) return `Transcrimoi ${versionActive.value.id}`
  const etat = etatTranscrimoi.value
  return etat?.etat === 'pret' ? `Transcrimoi ${etat.version} (${etat.chemin})` : ''
})

const gigaoctets = (octets: number) => `${(octets / 1e9).toFixed(1).replace('.', ',')} Go`

function libelleVersion(version: VersionProposee, rang: number): string {
  const details = [
    ...(rang === 0 ? ['recommandée'] : []),
    version.active ? 'utilisée' : version.installee ? 'déjà installée' : `${gigaoctets(version.octets)} à télécharger`,
  ]
  return `${version.id} (${details.join(', ')})`
}

const avancement = computed(() => {
  const p = installationTranscrimoi.value
  if (!p) return ''
  const libelle = {
    telechargement: `Téléchargement de Transcrimoi ${p.id}`,
    verification: 'Vérification du fichier téléchargé',
    decompression: 'Installation',
  }[p.etape]
  return p.fraction === null ? `${libelle}…` : `${libelle} : ${Math.floor(p.fraction * 100)} %`
})

async function changer(action: () => Promise<EtatTranscrimoi | null>) {
  if (enCours.value) return
  enCours.value = true
  erreur.value = null
  try {
    const etat = await action()
    if (etat && etat.etat !== 'pret' && pret.value) {
      erreur.value = 'Cette version de Transcrimoi n’est pas utilisable par SonalPi. La précédente reste utilisée.'
    }
  } catch (e) {
    erreur.value = nettoyerMessage(e)
  } finally {
    enCours.value = false
  }
}
</script>

<template>
  <component :is="pret ? 'details' : 'div'" class="choix-transcrimoi">
    <summary v-if="pret">{{ nomActif }} — changer de version</summary>
    <p v-else-if="etatTranscrimoi?.etat === 'introuvable'">
      Transcrimoi n'est plus à l'emplacement indiqué. Installez-le de nouveau ou indiquez où il se trouve maintenant.
    </p>
    <p v-else-if="etatTranscrimoi?.etat === 'incompatible'">
      Ce fichier n'est pas une version de Transcrimoi que SonalPi sait utiliser. Choisissez-en une autre.
    </p>
    <p v-else>
      La transcription automatique utilise Transcrimoi, un logiciel libre et gratuit à installer à part
      ({{ versionChoisie ? gigaoctets(versionChoisie.octets) : 'environ 1,3 Go' }}).
      Il fonctionne sur cet ordinateur, sans envoyer l'audio sur Internet.
    </p>

    <div v-if="installationTranscrimoi" class="installation-en-cours">
      <span role="status">{{ avancement }}</span>
      <progress :value="installationTranscrimoi.fraction ?? undefined" max="1" :aria-label="avancement"></progress>
      <button type="button" @click="annulerInstallationTranscrimoi">Annuler l'installation</button>
      <p>Vous pouvez fermer cette fenêtre : l'installation continue tant que SonalPi est ouvert.</p>
    </div>
    <div v-else class="actions-transcrimoi">
      <label v-if="versionsTranscrimoi.length > 1">
        Version
        <select v-model="choix" :disabled="enCours">
          <option v-for="(v, rang) in versionsTranscrimoi" :key="v.id" :value="v.id">{{ libelleVersion(v, rang) }}</option>
        </select>
      </label>
      <button
        v-if="versionChoisie && !versionChoisie.active"
        type="button"
        class="principal"
        :disabled="enCours"
        @click="changer(() => installerTranscrimoi(choix))"
      >{{ versionChoisie.installee ? 'Utiliser cette version' : 'Installer Transcrimoi' }}</button>
      <button v-if="versionsTranscrimoi.length === 0" type="button" @click="ouvrirPageTranscrimoi">Télécharger Transcrimoi</button>
      <button type="button" :disabled="enCours" @click="changer(localiserTranscrimoi)">
        {{ enCours ? 'Vérification…' : 'Indiquer où se trouve Transcrimoi…' }}
      </button>
    </div>
    <p v-if="erreur" class="erreur-transcrimoi" role="alert">{{ erreur }}</p>
  </component>
</template>

<style scoped>
.choix-transcrimoi {
  font-size: 0.75rem;
  color: #444;
  background: #f4f7fc;
  border: 1px solid #c9d8ef;
  border-radius: 6px;
  padding: 0.45rem 0.6rem;
}
.choix-transcrimoi summary {
  cursor: pointer;
  color: #2b4a75;
  overflow-wrap: anywhere;
}
.choix-transcrimoi[open] summary {
  margin-bottom: 0.45rem;
}
.choix-transcrimoi p {
  margin: 0 0 0.45rem;
}
.actions-transcrimoi,
.installation-en-cours {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}
.installation-en-cours progress {
  flex: 1;
  min-width: 8rem;
}
.installation-en-cours p {
  flex-basis: 100%;
  margin: 0;
}
.actions-transcrimoi label {
  flex-basis: 100%;
}
.choix-transcrimoi button,
.choix-transcrimoi select {
  border: 1px solid #c9d8ef;
  border-radius: 6px;
  background: #fff;
  color: #2b4a75;
  padding: 0.3rem 0.7rem;
  font-size: 0.78rem;
}
.choix-transcrimoi button {
  cursor: pointer;
}
.choix-transcrimoi button.principal {
  border-color: #1565c0;
  background: #2e73d8;
  color: #fff;
}
.choix-transcrimoi button:disabled {
  border-color: #ccc;
  background: #e6e6e6;
  color: #999;
  cursor: wait;
}
.choix-transcrimoi .erreur-transcrimoi {
  margin: 0.45rem 0 0;
  color: #b3261e;
}
</style>
