import { createApp } from 'vue'
import App from './App.vue'
import { installerErreursGlobales, installerErreursVue } from './erreurs'
import './styles/base.css'
import './styles/editeur.css'
import './styles/panneauxEntretien.css'

// Un fichier lâché HORS des zones de dépôt (modale d'ajout) ne doit pas faire naviguer la fenêtre vers le fichier (comportement Chromium par défaut).
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => e.preventDefault())

// Bannière globale : les rejets IPC non catchés (refus de verrou, hors ligne,
// divergence) s'affichent au lieu de mourir dans la console.
installerErreursGlobales()

const app = createApp(App)
installerErreursVue(app)
app.mount('#app')
