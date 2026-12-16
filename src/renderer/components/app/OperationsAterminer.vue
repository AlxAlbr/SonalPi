<script setup lang="ts">
import { ref } from 'vue'
import { utiliserSonal } from '../../composables/sonal'
import { operationGlobaleEnCours } from '../../operationGlobaleCorpus'
import type { OperationAterminer } from '../../../shared/corpus/operationsAterminer'

const { operationsAterminer: operations, erreurOperationsAterminer: erreur, lectureOperationsAterminer: lecture,
  actualiserOperationsAterminer, consulterOperationInterrompue } = utiliserSonal()
const enCours = ref(false)
const boutons: Record<OperationAterminer['destination'], string> = {
  locuteurs: 'Voir les locuteurs', themes: 'Voir les thématiques', anon: 'Voir les pseudonymes',
  import: 'Voir l’import', actualiser: 'Vérifier l’enregistrement',
}
/** Résultat de la dernière vérification demandée, pour que le clic ait toujours une réponse visible. */
const verification = ref('')
async function verifier() {
  verification.value = ''
  await actualiserOperationsAterminer()
  if (!operations.value.length || erreur.value) return
  const heure = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  verification.value = `Vérifié à ${heure} : ${operations.value.length > 1 ? 'ces modifications restent' : 'cette modification reste'} à terminer.`
}
async function consulter(operation: OperationAterminer) {
  if (enCours.value || operationGlobaleEnCours.value) return
  enCours.value = true
  try { await consulterOperationInterrompue(operation) }
  finally { enCours.value = false }
}
</script>

<template>
  <section v-if="operations.length || erreur" class="operations-a-terminer" aria-label="Modifications à terminer" :aria-busy="lecture || enCours">
    <div role="status">
      <strong>{{ operations.length ? 'Une modification reste à terminer ou à vérifier.' : 'L’avancement des dernières modifications ne peut pas être vérifié.' }}</strong>
      <p>Certaines actions peuvent être suspendues jusqu’à la fin des modifications.</p>
    </div>
    <ul v-if="operations.length">
      <li v-for="operation in operations" :key="operation.type">
        <span>{{ operation.titre }}{{ operation.verificationImpossible ? ' : avancement indisponible.' : '.' }}</span>
        <button type="button" :disabled="lecture || enCours || operationGlobaleEnCours" @click="consulter(operation)">{{ boutons[operation.destination] }}</button>
        <details v-if="operation.detail"><summary>Informations pour l’assistance</summary><p>{{ operation.destination === 'anon' || operation.destination === 'import' || operation.type === 'ajout-variante' ? `Vérification : ${operation.titre}.` : operation.detail }}</p></details>
      </li>
    </ul>
    <p v-if="erreur && operations.length" role="alert">L’avancement ne peut pas être vérifié pour le moment. Le dernier état connu reste affiché.</p>
    <p v-if="verification" class="verification">{{ verification }}</p>
    <button type="button" :disabled="lecture || enCours || operationGlobaleEnCours" @click="verifier">Vérifier l’avancement</button>
  </section>
</template>

<style scoped>
.operations-a-terminer { margin: .6rem 0; padding: .8rem 1rem; border: 1px solid #c89735; border-radius: 6px; background: #fff8e8; color: #49320b; }
p { margin: .4rem 0; }
ul { margin: .6rem 0; padding-left: 1.2rem; }
li { margin: .4rem 0; }
button { margin-left: .5rem; padding: .4rem .65rem; }
section > button { margin-left: 0; }
button:focus-visible { outline: 2px solid #356ac3; outline-offset: 2px; }
details { margin: .4rem 0; overflow-wrap: anywhere; }
</style>
