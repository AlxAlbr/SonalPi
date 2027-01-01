<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { BilanAudiosNextcloud } from '../../../shared/distant'
import { utiliserSonal } from '../../composables/sonal'

const { vue, fournisseurCourant, idDistantCourant, ouvertId, meta, etatAudioOuvert, demandeAudios,
  majAudioEntretien, rafraichirAudios, progressionDistant } = utiliserSonal()
const dialogue = ref<HTMLDialogElement>()
const bilan = ref<BilanAudiosNextcloud | null>(null)
const transfert = ref<{ demande: string; index: number; nombre: number; tous: boolean } | null>(null)
const message = ref('')
const verification = ref(false)
const erreur = ref(false)
const tousDemandes = ref(false)
const tailleAnnoncee = computed(() => {
  const n = meta.audioDistant?.taille
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null
})
const courant = computed(() => vue.value === 'entretien' && fournisseurCourant.value === 'webdav'
  && meta.audioDistant?.fournisseur !== 'gitlab' && meta.audioDistant?.chemin ? ouvertId.value : null)
const pourcentage = computed(() => {
  const p = progressionDistant.value
  if (!transfert.value || p?.sens !== 'rapatriement' || p.demande !== transfert.value.demande
    || p.index !== transfert.value.index || !p.total) return undefined
  return Math.min(100, Math.floor(100 * p.octets / p.total))
})

function taille(n: number | null) {
  if (n === null) return 'taille inconnue'
  const unite = n >= 1e9 ? 3 : n >= 1e6 ? 2 : n >= 1000 ? 1 : 0
  return `${(n / 1000 ** unite).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ${['octets', 'Ko', 'Mo', 'Go'][unite]}`
}

let revision = 0
function fermer() {
  revision++
  dialogue.value?.close()
  bilan.value = null
  verification.value = false
  erreur.value = false
}

// Le premier écran se contente des informations de l’entretien déjà ouvert.
function proposer() {
  fermer()
  if (!courant.value || transfert.value || !['distant', 'inaccessible'].includes(etatAudioOuvert.value.etat)) return
  message.value = ''
  dialogue.value?.showModal()
}

async function preparer(tous: boolean) {
  const id = courant.value
  if (!id || verification.value || transfert.value) return
  const version = revision
  tousDemandes.value = tous
  verification.value = true
  erreur.value = false
  try {
    const resultat = await window.sonal.distant.bilanAudios(id, tous)
    if (version !== revision) return
    if (!resultat) { fermer(); await majAudioEntretien(id); return }
    bilan.value = resultat
    // Une taille différente de celle annoncée nécessite un nouveau choix.
    if (!tous && (tailleAnnoncee.value === null || resultat.tailleEntretien === tailleAnnoncee.value)) {
      await telecharger(false)
    }
  } catch {
    if (version === revision) erreur.value = true
  } finally {
    if (version === revision) verification.value = false
  }
}

function arreter() {
  const lot = transfert.value
  if (!lot) return
  transfert.value = null
  void window.sonal.distant.annulerAudios(lot.demande).catch(() => {})
}

async function telecharger(tous: boolean) {
  const choix = bilan.value
  const id = courant.value
  if (!choix || !id || transfert.value) return
  fermer()
  const nombre = tous ? choix.aTelecharger : 1
  const demande = choix.demande
  transfert.value = { demande, nombre, tous, index: 0 }
  let echecs = 0
  try {
    for (let index = 0; index < nombre; index++) {
      if (transfert.value?.demande !== demande) return
      transfert.value.index = index
      const ok = await window.sonal.distant.telechargerAudio(demande, index)
      if (transfert.value?.demande !== demande) return
      if (!ok) { echecs++; continue }
      // L’entretien ouvert passe en premier, sans attendre la fin du lot pour écouter.
      if (index === 0 && choix.entretienDisponible && courant.value === id) await majAudioEntretien(id)
    }
    await rafraichirAudios()
    if (transfert.value?.demande !== demande) return
    if (courant.value && courant.value !== id) await majAudioEntretien(courant.value)
    message.value = echecs ? `Échec pour ${echecs} sur ${nombre}. Vous pouvez réessayer depuis le lecteur.`
      : tous ? `Téléchargement terminé : ${nombre} ${nombre === 1 ? 'enregistrement' : 'enregistrements'}.` : ''
  } catch {
    if (transfert.value?.demande === demande) message.value = 'Téléchargement interrompu. Vous pouvez réessayer depuis le lecteur.'
  } finally {
    if (transfert.value?.demande === demande) transfert.value = null
  }
}

watch(idDistantCourant, () => { fermer(); arreter(); message.value = '' })
watch([courant, () => meta.audioDistant?.chemin, demandeAudios], ([id, chemin], [ancienId, ancienChemin]) => {
  if (transfert.value && !transfert.value.tous && (ancienId !== id || ancienChemin !== chemin)) arreter()
  proposer()
}, { flush: 'post' })
onBeforeUnmount(() => { fermer(); arreter() })
</script>

<template>
  <dialog ref="dialogue" class="choix-audios" aria-labelledby="titre-audios" @cancel.prevent="fermer" @keydown.stop>
    <h2 id="titre-audios">{{ bilan && tousDemandes ? 'Télécharger les enregistrements manquants ?' : 'Écouter cet entretien' }}</h2>
    <p v-if="verification" role="status">{{ tousDemandes ? 'Vérification des enregistrements…' : 'Vérification de cet enregistrement…' }}</p>
    <p v-else-if="erreur" role="alert">{{ tousDemandes ? 'Impossible de vérifier les enregistrements.' : 'L’enregistrement de cet entretien est inaccessible.' }} Vérifiez la connexion et vos droits d’accès.</p>
    <template v-else-if="bilan && tousDemandes">
      <dl>
        <div><dt>Enregistrements du corpus</dt><dd>{{ bilan.total }}</dd></div>
        <div><dt>Déjà sur cet ordinateur</dt><dd>{{ bilan.disponibles }}</dd></div>
        <div><dt>À télécharger</dt><dd>{{ bilan.aTelecharger }} · {{ taille(bilan.tailleLot) }}</dd></div>
        <div v-if="bilan.indisponibles"><dt>Indisponibles sur Nextcloud</dt><dd>{{ bilan.indisponibles }}</dd></div>
      </dl>
      <p v-if="!bilan.entretienDisponible" role="alert">L’enregistrement de cet entretien est inaccessible.</p>
      <p v-if="bilan.aTelecharger">Les fichiers resteront sur cet ordinateur. Vous pourrez continuer à travailler pendant le téléchargement.</p>
    </template>
    <p v-else-if="bilan">La taille de cet enregistrement a changé. Voulez-vous télécharger la version actuelle ({{ taille(bilan.tailleEntretien) }}) ?</p>
    <p v-else>L’enregistrement n’est pas sur cet ordinateur. Vous pouvez travailler sur la transcription sans le télécharger.</p>
    <div class="actions">
      <button autofocus @click="fermer">Continuer sans télécharger</button>
      <template v-if="!verification && !bilan">
        <button class="principal" @click="preparer(false)">{{ erreur && !tousDemandes ? 'Réessayer' : 'Télécharger cet enregistrement' }}<template v-if="tailleAnnoncee !== null"> · {{ taille(tailleAnnoncee) }}</template></button>
        <button @click="preparer(true)">Télécharger tous les enregistrements manquants…</button>
      </template>
      <template v-else-if="bilan">
        <button v-if="bilan.aTelecharger" class="principal" @click="telecharger(tousDemandes)">Confirmer le téléchargement · {{ taille(bilan.tailleLot) }}</button>
        <button @click="proposer">Retour aux choix</button>
      </template>
    </div>
  </dialog>
  <aside v-if="transfert || message" class="suivi-audios" role="status">
    <template v-if="transfert">
      <span>Téléchargement audio {{ transfert.index + 1 }} / {{ transfert.nombre }}{{ pourcentage !== undefined ? ` · ${pourcentage} %` : '' }}</span>
      <progress :value="pourcentage" max="100" aria-label="Téléchargement de l’enregistrement" />
      <button @click="arreter">Arrêter</button>
    </template>
    <template v-else>{{ message }} <button @click="message = ''">Fermer</button></template>
  </aside>
</template>

<style scoped>
.choix-audios, .suivi-audios {
  background: var(--fond, #fff);
  color: inherit;
  border: 1px solid #cbd5df;
  border-radius: 12px;
  box-shadow: 0 12px 40px #142b4733;
  font-size: 14px;
}
.choix-audios { width: min(420px, 85vw); padding: 22px; margin: auto; }
.choix-audios::backdrop { background: #10233b66; }
h2 { font-size: 18px; margin: 0; }
p { line-height: 1.45; }
dl { border-block: 1px solid #dce2e8; padding: 8px 0; }
dl div { display: flex; justify-content: space-between; padding: 4px 0; }
dd { margin: 0; font-weight: 600; }
.actions { display: grid; gap: 7px; }
button { padding: 8px 12px; cursor: pointer; border: 1px solid #bccbd7; background: transparent; color: inherit; border-radius: 6px; }
button:hover { background: #edf4fa; color: #173c5b; }
button.principal { background: #235d82; color: white; border-color: #235d82; }
.suivi-audios { position: fixed; bottom: 14px; right: 14px; z-index: 1200; padding: 10px 14px; display: flex; gap: 10px; align-items: center; }
progress { width: 90px; }
</style>
