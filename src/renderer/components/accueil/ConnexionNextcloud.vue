<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { utiliserSonal } from '../../composables/sonal'
import { erreurOuverture } from '../../erreurs'
import type {
  ConnexionNextcloudPublique,
  ContenuDossierNextcloud,
  ServeurNextcloud,
} from '../../../shared/webdav'

/**
 *  Connexion à Nextcloud par le navigateur, puis choix du dossier du corpus.
 *  Aucun mot de passe ni adresse WebDAV à saisir : le serveur autorise l'accès
 *  dans le navigateur, puis la personne parcourt ses dossiers.
 *  En ouverture, le composant ouvre lui-même le corpus ; en création, ou pour
 *  choisir le dossier des audios, il signale la connexion et le dossier choisis
 *  à la fenêtre qui le contient.
 */
const props = defineProps<{ mode: 'ouvrir' | 'creer' | 'medias' }>()
const emit = defineEmits<{
  (e: 'fermer'): void
  (e: 'update:connexion', valeur: ConnexionNextcloudPublique | null): void
  (e: 'update:chemin', valeur: string): void
}>()
const { ouvrirCorpusNextcloudChoisi } = utiliserSonal()

const etape = ref<'serveurs' | 'attente' | 'dossiers'>('serveurs')
const serveurs = ref<ServeurNextcloud[]>([])
const serveursCharges = ref(false)
const autreServeurOuvert = ref(false)
const autreServeur = ref('')
const enCours = ref(false)
const erreur = ref<string | null>(null)
const lien = ref<string | null>(null)
const lienCopie = ref(false)
const tentativeId = ref<string | null>(null)
const connexion = ref<ConnexionNextcloudPublique | null>(null)
const contenu = ref<ContenuDossierNextcloud | null>(null)
const chargementDossiers = ref(false)

onMounted(async () => {
  try {
    serveurs.value = await window.sonal.webdav.serveursConnus()
  } finally {
    serveursCharges.value = true
    if (serveurs.value.length === 0) autreServeurOuvert.value = true
  }
})
onBeforeUnmount(() => {
  if (tentativeId.value) void window.sonal.webdav.annulerConnexion(tentativeId.value)
})

const nomServeur = computed(() => {
  if (!connexion.value) return ''
  try { return new URL(connexion.value.urlServeur).host } catch { return connexion.value.urlServeur }
})
const filAriane = computed(() => {
  const segments = contenu.value?.chemin ? contenu.value.chemin.split('/') : []
  return segments.map((nom, i) => ({ nom, chemin: segments.slice(0, i + 1).join('/') }))
})
const libelleServeur = (serveur: ServeurNextcloud): string => serveur.nom

function definirConnexion(valeur: ConnexionNextcloudPublique | null): void {
  connexion.value = valeur
  emit('update:connexion', valeur)
}

async function choisirServeur(urlServeur: string, autreCompte = false): Promise<void> {
  if (enCours.value) return
  enCours.value = true
  erreur.value = null
  try {
    const demarrage = await window.sonal.webdav.demarrerConnexion(urlServeur, autreCompte)
    if (demarrage.etat === 'echec') {
      erreur.value = demarrage.note
    } else if (demarrage.etat === 'connecte') {
      definirConnexion(demarrage.connexion)
      await naviguer('')
    } else {
      tentativeId.value = demarrage.tentativeId
      lien.value = demarrage.lien
      lienCopie.value = false
      etape.value = 'attente'
      enCours.value = false
      await suivreConnexion(demarrage.tentativeId)
    }
  } catch (e) {
    erreur.value = e instanceof Error ? e.message : 'Connexion impossible.'
    etape.value = 'serveurs'
  } finally {
    enCours.value = false
  }
}

async function suivreConnexion(id: string): Promise<void> {
  const resultat = await window.sonal.webdav.attendreConnexion(id)
  if (tentativeId.value !== id) return
  tentativeId.value = null
  lien.value = null
  if (resultat.ok) {
    definirConnexion(resultat.connexion)
    await naviguer('')
    return
  }
  etape.value = 'serveurs'
  if (!resultat.annulee) erreur.value = resultat.note
}

async function validerAutreServeur(): Promise<void> {
  if (enCours.value || !autreServeur.value.trim()) return
  enCours.value = true
  erreur.value = null
  try {
    const detection = await window.sonal.webdav.detecterServeur(autreServeur.value)
    if (!detection.ok) {
      erreur.value = detection.note
      return
    }
    enCours.value = false
    await choisirServeur(detection.serveur.urlServeur)
  } catch (e) {
    erreur.value = e instanceof Error ? e.message : 'Le serveur ne répond pas.'
  } finally {
    enCours.value = false
  }
}

async function annulerConnexion(): Promise<void> {
  const id = tentativeId.value
  tentativeId.value = null
  lien.value = null
  etape.value = 'serveurs'
  if (id) await window.sonal.webdav.annulerConnexion(id)
}

async function copierLien(): Promise<void> {
  if (!lien.value) return
  try {
    await navigator.clipboard.writeText(lien.value)
    lienCopie.value = true
  } catch {
    lienCopie.value = false
  }
}

async function naviguer(chemin: string): Promise<void> {
  if (!connexion.value) return
  chargementDossiers.value = true
  erreur.value = null
  try {
    contenu.value = await window.sonal.webdav.parcourir(connexion.value.sessionId, chemin)
    etape.value = 'dossiers'
    emit('update:chemin', contenu.value.chemin)
  } catch (e) {
    erreur.value = e instanceof Error ? e.message : 'Ce dossier ne peut pas être lu.'
    if (!contenu.value) etape.value = 'dossiers'
  } finally {
    chargementDossiers.value = false
  }
}

async function changerDeCompte(): Promise<void> {
  const urlServeur = connexion.value?.urlServeur
  definirConnexion(null)
  contenu.value = null
  etape.value = 'serveurs'
  if (urlServeur) await choisirServeur(urlServeur, true)
}

function autreServeurChoisi(): void {
  definirConnexion(null)
  contenu.value = null
  erreur.value = null
  etape.value = 'serveurs'
}

async function ouvrirCorpus(): Promise<void> {
  if (!connexion.value || !contenu.value?.contientCorpus || enCours.value) return
  enCours.value = true
  erreur.value = null
  try {
    await ouvrirCorpusNextcloudChoisi(connexion.value.sessionId, contenu.value.chemin)
    emit('fermer')
  } catch (e) {
    erreur.value = erreurOuverture(e)
    enCours.value = false
  }
}
</script>

<template>
  <div class="connexion-nextcloud">
    <!-- 1 — choix du serveur -->
    <template v-if="etape === 'serveurs'">
      <span class="q-lbl">
        {{ props.mode === 'ouvrir' ? 'Où se trouve le corpus ?' : props.mode === 'medias' ? 'Où copier les audios ?' : 'Où créer le corpus ?' }}
      </span>
      <div v-if="serveurs.length > 0" class="liste-serveurs">
        <button
          v-for="serveur in serveurs"
          :key="serveur.urlServeur"
          class="serveur"
          type="button"
          :disabled="enCours"
          @click="choisirServeur(serveur.urlServeur)"
        >
          <span class="serveur-nom">Se connecter à {{ libelleServeur(serveur) }}</span>
          <span class="serveur-url">{{ serveur.urlServeur }}</span>
        </button>
      </div>
      <button
        v-if="serveurs.length > 0 && !autreServeurOuvert"
        class="lien"
        type="button"
        @click="autreServeurOuvert = true"
      >
        Autre serveur…
      </button>
      <form v-if="autreServeurOuvert" class="autre-serveur" @submit.prevent="validerAutreServeur">
        <label class="question">
          <span class="q-lbl secondaire">Adresse de votre Nextcloud</span>
          <input
            v-model="autreServeur"
            class="champ"
            type="text"
            placeholder="nuage.exemple.org"
            spellcheck="false"
            :disabled="enCours"
          />
        </label>
        <button class="valider" type="submit" :disabled="enCours || !autreServeur.trim()">
          {{ enCours ? 'Vérification…' : 'Continuer' }}
        </button>
      </form>
      <p v-if="!serveursCharges" class="note">Chargement…</p>
    </template>

    <!-- 2 — attente de l'autorisation dans le navigateur -->
    <template v-else-if="etape === 'attente'">
      <div class="attente">
        <strong>Terminez la connexion dans votre navigateur.</strong>
        <span>
          Connectez-vous à Nextcloud, puis cliquez sur « Autoriser l’accès ».
          Revenez ensuite ici : Sonal continue tout seul.
        </span>
        <div class="actions-lien">
          <button class="mini" type="button" @click="copierLien">
            {{ lienCopie ? 'Lien copié ✓' : 'Copier le lien' }}
          </button>
          <button class="mini annuler-connexion" type="button" @click="annulerConnexion">Annuler</button>
        </div>
      </div>
    </template>

    <!-- 3 — choix du dossier -->
    <template v-else>
      <div class="connecte">
        <span>Connecté : <b>{{ connexion?.utilisateur }}</b> sur {{ nomServeur }}</span>
        <span class="actions-compte">
          <button class="lien" type="button" @click="changerDeCompte">Changer de compte</button>
          <button class="lien" type="button" @click="autreServeurChoisi">Autre serveur</button>
        </span>
      </div>

      <nav class="fil-ariane" aria-label="Dossier courant">
        <button class="segment" type="button" :disabled="chargementDossiers" @click="naviguer('')">
          Mes fichiers
        </button>
        <template v-for="segment in filAriane" :key="segment.chemin">
          <span aria-hidden="true">›</span>
          <button class="segment" type="button" :disabled="chargementDossiers" @click="naviguer(segment.chemin)">
            {{ segment.nom }}
          </button>
        </template>
      </nav>

      <template v-if="props.mode === 'ouvrir'">
        <div v-if="contenu?.contientCorpus" class="corpus-trouve">
          <span>Un corpus Sonal se trouve dans ce dossier.</span>
          <button class="valider" type="button" :disabled="enCours" @click="ouvrirCorpus">
            {{ enCours ? 'Ouverture…' : 'Ouvrir ce corpus' }}
          </button>
        </div>
        <p v-else class="note">Ouvrez les dossiers jusqu’à celui du corpus.</p>
      </template>
      <p v-else-if="contenu && props.mode === 'medias'" class="note">
        Les audios seront copiés dans un dossier au nom du corpus, dans « {{ contenu.chemin || 'Mes fichiers' }} ».
        Pour choisir un autre emplacement, ouvrez un dossier ci-dessous.
      </p>
      <template v-else-if="contenu">
        <p class="note">
          Le corpus sera créé dans un nouveau dossier de « {{ contenu.chemin || 'Mes fichiers' }} ».
          Pour choisir un autre emplacement, ouvrez un dossier ci-dessous.
        </p>
        <p v-if="contenu.contientCorpus" class="alerte-emplacement">
          Ce dossier contient déjà un corpus Sonal : choisissez plutôt un autre emplacement.
        </p>
      </template>

      <ul v-if="contenu && contenu.dossiers.length > 0" class="dossiers">
        <li v-for="dossier in contenu.dossiers" :key="dossier.chemin">
          <button class="dossier" type="button" :disabled="chargementDossiers" @click="naviguer(dossier.chemin)">
            <span aria-hidden="true">📁</span> {{ dossier.nom }}
          </button>
        </li>
      </ul>
      <p v-else-if="contenu && !chargementDossiers" class="note">Aucun dossier ici.</p>
      <p v-if="chargementDossiers" class="note">Chargement…</p>
    </template>

    <p v-if="erreur" class="msg" role="alert">{{ erreur }}</p>
  </div>
</template>

<style scoped>
.connexion-nextcloud {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}
.q-lbl {
  font-size: 0.82rem;
  font-weight: 600;
}
.q-lbl.secondaire {
  color: #555;
  font-size: 0.76rem;
}
.liste-serveurs {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.serveur {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.1rem;
  border: 1px solid #2e73d8;
  border-radius: 8px;
  background: #f5f9ff;
  padding: 0.55rem 0.8rem;
  cursor: pointer;
  text-align: left;
}
.serveur:hover:not(:disabled) {
  background: #e8f1ff;
}
.serveur-nom {
  color: #1565c0;
  font-weight: 600;
  font-size: 0.88rem;
}
.serveur-url {
  color: #888;
  font-family: monospace;
  font-size: 0.7rem;
}
.lien {
  align-self: flex-start;
  border: 0;
  background: transparent;
  color: #1565c0;
  cursor: pointer;
  font-size: 0.78rem;
  text-decoration: underline;
  padding: 0;
}
.autre-serveur {
  display: flex;
  align-items: flex-end;
  gap: 0.5rem;
}
.question {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  flex: 1;
}
.champ {
  border: 1px solid #ccc;
  border-radius: 6px;
  padding: 0.45rem 0.6rem;
  font-size: 0.85rem;
  width: 100%;
  box-sizing: border-box;
}
.champ:focus {
  border-color: #2e73d8;
  outline: none;
}
.attente {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 0.7rem 0.8rem;
  border: 1px solid #bcd3f5;
  border-radius: 8px;
  background: #f5f9ff;
  font-size: 0.82rem;
}
.actions-lien {
  display: flex;
  gap: 0.4rem;
}
.connecte {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  padding: 0.4rem 0.6rem;
  border: 1px solid #bfe3c2;
  border-radius: 6px;
  background: #edf7ee;
  color: #2e7d32;
  font-size: 0.78rem;
}
.actions-compte {
  display: flex;
  gap: 0.7rem;
}
.fil-ariane {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem;
  font-size: 0.8rem;
}
.segment {
  border: 0;
  background: transparent;
  color: #1565c0;
  cursor: pointer;
  padding: 0.1rem 0.25rem;
  border-radius: 4px;
}
.segment:hover:not(:disabled) {
  background: #eef4ff;
}
.corpus-trouve {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  padding: 0.5rem 0.65rem;
  border: 1px solid #bcd3f5;
  border-radius: 6px;
  background: #f5f9ff;
  font-size: 0.8rem;
}
.alerte-emplacement {
  margin: 0;
  padding: 0.4rem 0.6rem;
  border: 1px solid #e2a842;
  border-radius: 6px;
  background: #fff8e8;
  color: #704b09;
  font-size: 0.78rem;
}
.dossiers {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 220px;
  overflow: auto;
  border: 1px solid #e0e0e0;
  border-radius: 6px;
}
.dossier {
  width: 100%;
  border: 0;
  border-bottom: 1px solid #f0f0f0;
  background: #fff;
  text-align: left;
  padding: 0.4rem 0.6rem;
  font-size: 0.84rem;
  cursor: pointer;
}
.dossier:hover:not(:disabled) {
  background: #f5f9ff;
}
.note {
  margin: 0;
  font-size: 0.78rem;
  color: #666;
}
.mini {
  border: 1px solid #ccc;
  border-radius: 5px;
  background: #fff;
  cursor: pointer;
  padding: 0.25rem 0.6rem;
  font-size: 0.78rem;
}
.valider {
  border: 1px solid #1565c0;
  border-radius: 6px;
  background: #2e73d8;
  color: #fff;
  cursor: pointer;
  padding: 0.4rem 1rem;
  font-size: 0.85rem;
  white-space: nowrap;
}
.valider:disabled {
  border-color: #ccc;
  background: #e6e6e6;
  color: #999;
  cursor: not-allowed;
}
.msg {
  margin: 0;
  background: #fdecea;
  color: #b3261e;
  border: 1px solid #f3b4ad;
  border-radius: 6px;
  padding: 0.35rem 0.5rem;
  font-size: 0.78rem;
}
</style>
