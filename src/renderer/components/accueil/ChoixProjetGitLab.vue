<script setup lang="ts">
import type { useProjetGitLab } from '../../composables/corpus/useProjetGitLab'

/** Champs du choix d'un projet GitLab : adresse, authentification et compte.
 *  Le parcours lui-même reste dans la fenêtre qui l'utilise. */
const props = defineProps<{
  projet: ReturnType<typeof useProjetGitLab>
  enCours: boolean
}>()

// Refs au premier niveau : le gabarit les lit et les modifie directement.
const {
  urlProjet,
  chargement,
  clientId,
  authentification,
  jetonPersonnel,
  comptes,
  compteChoisi,
  compteCourant,
  connexionEnCours,
  detecter,
  deconnecter,
} = props.projet
</script>

<template>
  <div class="question">
    <span class="q-lbl">Adresse du projet GitLab</span>
    <input
      v-model="urlProjet"
      class="champ url-projet-gitlab"
      type="text"
      placeholder="https://gitlab.exemple.org/mon-groupe/mon-corpus"
      spellcheck="false"
      :disabled="enCours || chargement || connexionEnCours"
      @change="detecter"
    />
    <span class="aide-champ">Copiez l’adresse de la page du projet.</span>
  </div>
  <div class="question">
    <span class="q-lbl">Authentification</span>
    <select v-model="authentification" class="champ" :disabled="enCours || connexionEnCours">
      <option value="oauth">OAuth (recommandé)</option>
      <option value="jeton-personnel">Jeton d’accès GitLab</option>
    </select>
  </div>
  <div v-if="authentification === 'oauth'" class="question">
    <span class="q-lbl">Client ID OAuth</span>
    <input
      v-model="clientId"
      class="champ client-id-gitlab"
      type="text"
      placeholder="Fourni par votre institution ou créé avec le guide"
      spellcheck="false"
      :disabled="enCours || chargement || connexionEnCours"
    />
    <span class="aide-champ">
      Public et non secret. Laissez vide si Sonal connaît déjà cette instance.
    </span>
  </div>
  <div v-else class="question">
    <span class="q-lbl">Jeton d’accès GitLab</span>
    <input
      v-model="jetonPersonnel"
      class="champ"
      type="password"
      placeholder="glpat-…"
      autocomplete="off"
      :disabled="enCours || chargement || connexionEnCours"
    />
    <span class="aide-champ">Le jeton doit disposer du scope <code>api</code>.</span>
  </div>
  <div v-if="comptes.length > 1" class="question">
    <span class="q-lbl">Compte GitLab</span>
    <select v-model="compteChoisi" class="champ" :disabled="enCours">
      <option v-for="compte in comptes" :key="compte.id" :value="compte.id">
        {{ compte.utilisateur }}{{ compte.connecte ? '' : ' — à reconnecter' }}
      </option>
    </select>
  </div>
  <div v-if="compteCourant?.connecte" class="connexion-compacte">
    <span>Connecté avec {{ compteCourant.utilisateur }}.</span>
    <button class="mini deconnecter-gitlab" type="button" @click="deconnecter">
      Se déconnecter
    </button>
  </div>
</template>

<style scoped>
.question {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.q-lbl {
  font-size: 0.82rem;
  font-weight: 600;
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
.aide-champ {
  display: block;
  margin-top: 0.35rem;
  color: #777;
  font-size: 0.72rem;
}
.connexion-compacte {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  padding: 0.45rem 0.6rem;
  border: 1px solid #bfe3c2;
  border-radius: 6px;
  background: #edf7ee;
  color: #2e7d32;
  font-size: 0.78rem;
}
.mini {
  border: 1px solid #ccc;
  border-radius: 5px;
  background: #fff;
  padding: 0.25rem 0.6rem;
  font-size: 0.75rem;
  cursor: pointer;
}
</style>
