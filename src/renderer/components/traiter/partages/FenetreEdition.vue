<script setup lang="ts">
/**
 *  Cadre commun des fenêtres d'édition des thèmes et des variables :
 *  la liste à gauche (recherche, cases à cocher), l'élément choisi à droite.
 *  Les classes `fe-…` habillent aussi le contenu fourni par ces deux fenêtres.
 */
defineOptions({ inheritAttrs: false })
defineProps<{
  titre: string
  libelleRecherche: string
  /** Éléments affichés dans la liste, et parmi eux ceux qui sont cochés. */
  nbAffiches: number
  nbAffichesCoches: number
  /** « 3 thèmes cochés » ; vide si rien n'est coché. */
  libelleCoches: string
  /** Vrai si les actions groupées sont déjà à l'écran. */
  actionsVisibles: boolean
}>()
const emit = defineEmits<{ fermer: []; cocherTout: [coche: boolean]; voirActions: [] }>()
const recherche = defineModel<string>('recherche', { required: true })
</script>

<template>
  <div class="fe-voile" @click.self="emit('fermer')">
    <section class="fe" role="dialog" aria-modal="true" :aria-label="titre" v-bind="$attrs">
      <header class="fe-tete">
        <h2>{{ titre }}</h2>
        <button class="fe-bouton fermer" @click="emit('fermer')">Fermer</button>
      </header>
      <div class="fe-corps">
        <nav class="fe-liste" :aria-label="`Liste : ${titre}`">
          <input
            v-model="recherche"
            class="fe-champ fe-recherche"
            type="search"
            :aria-label="libelleRecherche"
            :placeholder="`${libelleRecherche}…`"
          />
          <div v-if="nbAffiches > 0 || libelleCoches" class="fe-coches">
            <label>
              <input
                type="checkbox"
                class="fe-case cocher-tout"
                :checked="nbAffiches > 0 && nbAffichesCoches === nbAffiches"
                :indeterminate="!!libelleCoches && nbAffichesCoches < nbAffiches"
                @change="emit('cocherTout', ($event.target as HTMLInputElement).checked)"
              />
              {{ libelleCoches || 'Tout cocher' }}
            </label>
            <button v-if="libelleCoches && !actionsVisibles" class="fe-lien voir-actions" @click="emit('voirActions')">Actions…</button>
          </div>
          <slot name="liste" />
        </nav>
        <div class="fe-detail"><slot /></div>
      </div>
    </section>
  </div>
</template>

<style>
.fe-voile {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.35);
}
.fe,
.fe * {
  box-sizing: border-box;
}
.fe {
  display: flex;
  flex-direction: column;
  width: min(1040px, 94vw);
  height: min(700px, 90vh);
  overflow: hidden;
  border: 1px solid #d6dce8;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.25);
  font-size: 0.875rem;
}
.fe-tete {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  padding: 0.7rem 0.9rem 0.7rem 1.25rem;
  border-bottom: 1px solid #e0e0ea;
}
.fe-tete h2 {
  margin: 0;
  font-size: 1.1rem;
}
.fe-corps {
  display: flex;
  flex: 1;
  min-height: 0;
}

/* Boutons, champs et intitulés communs aux deux fenêtres. */
.fe-bouton {
  height: 2.1rem;
  padding: 0 0.85rem;
  border: 1px solid #c9cdd8;
  border-radius: 6px;
  background: #fff;
  cursor: pointer;
  white-space: nowrap;
}
.fe-bouton:hover:not(:disabled) {
  border-color: #a9b0c2;
  background: #f3f5fa;
}
.fe-lien {
  height: 1.75rem;
  padding: 0 0.5rem;
  border: none;
  border-radius: 6px;
  background: none;
  color: #1565c0;
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
}
.fe-lien:hover:not(:disabled) {
  background: #eef2f9;
}
.fe-supprimer {
  height: 2.1rem;
  padding: 0 0.6rem;
  border: none;
  border-radius: 6px;
  background: none;
  color: #b3261e;
  cursor: pointer;
}
.fe-supprimer:hover:not(:disabled) {
  background: #fdecea;
}
.fe-champ {
  width: 100%;
  height: 2.1rem;
  padding: 0 0.6rem;
  border: 1px solid #c9cdd8;
  border-radius: 6px;
  background: #fff;
}
.fe-champ::placeholder {
  color: #6f7580;
}
textarea.fe-champ {
  height: auto;
  padding: 0.5rem 0.6rem;
  line-height: 1.45;
  resize: vertical;
}
.fe-nom {
  height: 2.4rem;
  font-size: 1rem;
  font-weight: 600;
}
.fe-groupe {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  min-width: 0;
}
.fe-groupe.large {
  flex: 1;
}
.fe-rang {
  display: flex;
  align-items: flex-start;
  gap: 1.25rem;
}
.fe-intitule {
  color: #52606d;
  font-size: 0.8rem;
  font-weight: 600;
}
.fe-aide {
  color: #5f6875;
  font-size: 0.8rem;
}
.fe-couleur {
  width: 3.4rem;
  height: 2.4rem;
  padding: 0;
  overflow: hidden;
  border: 1px solid #c9cdd8;
  border-radius: 6px;
  cursor: pointer;
}
.fe-couleur::-webkit-color-swatch-wrapper {
  padding: 0;
}
.fe-couleur::-webkit-color-swatch {
  border: none;
}
.fe-case {
  flex: none;
  width: 1rem;
  height: 1rem;
  margin: 0;
  accent-color: #2e73d8;
  cursor: pointer;
}
/* Deux choix côte à côte, dont l'un est retenu. */
.fe-bascule {
  display: flex;
  height: 2.4rem;
  overflow: hidden;
  border: 1px solid #c9cdd8;
  border-radius: 6px;
}
.fe-bascule button {
  flex: 1;
  padding: 0 0.9rem;
  border: none;
  border-radius: 0;
  background: #fff;
  color: #40495a;
  cursor: pointer;
}
.fe-bascule button:hover {
  background: #f3f5fa;
}
.fe-bascule button:focus-visible {
  outline-offset: -2px;
}
.fe-bascule button + button {
  border-left: 1px solid #c9cdd8;
}
.fe-bascule button.actif {
  background: #2e73d8;
  color: #fff;
}

/* En-tête des actions groupées. */
.fe-tete-coches {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.fe-tete-coches h3 {
  color: #52606d;
}
.fe-noms-coches {
  margin: -0.8rem 0 0;
  line-height: 1.45;
}

/* Liste de gauche. */
.fe-liste {
  display: flex;
  flex-direction: column;
  flex: none;
  gap: 0.6rem;
  width: 340px;
  padding: 0.9rem 0.75rem;
  overflow-y: auto;
  border-right: 1px solid #e0e0ea;
  background: #fafafe;
}
.fe-recherche {
  flex: none;
}
.fe-coches {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  min-height: 1.75rem;
  padding-left: 0.4rem;
  color: #40495a;
  font-size: 0.82rem;
}
.fe-coches label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
}
.fe-section {
  flex: none;
}
.fe-section-tete {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 0.1rem 0.15rem 0.4rem;
}
.fe-section-tete h3 {
  margin: 0;
  color: #52606d;
  font-size: 0.82rem;
}
.fe-section ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.fe-ligne {
  display: flex;
  align-items: center;
  margin: 1px 0;
  border-radius: 6px;
}
.fe-ligne > .fe-case {
  margin: 0 0.1rem 0 0.4rem;
}
.fe-ligne:hover {
  background: #eef2f9;
}
.fe-ligne.choisie {
  background: #dfeafb;
}
.fe-choix {
  display: flex;
  align-items: center;
  flex: 1;
  gap: 0.5rem;
  min-width: 0;
  min-height: 2.2rem;
  padding: 0.25rem 0.5rem;
  border: none;
  border-radius: 6px;
  background: none;
  text-align: left;
  cursor: pointer;
}
.fe-choix:hover:not(:disabled) {
  background: none;
}
.fe-ligne.choisie .fe-choix {
  color: #124a91;
  font-weight: 600;
}
.fe-choix .fe-choix-nom {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fe-choix .fe-choix-note {
  color: #5f6875;
  font-size: 0.75rem;
  font-weight: 400;
  white-space: nowrap;
}
.fe-vide {
  margin: 0;
  padding: 0.25rem 0.4rem;
  color: #5f6875;
  font-size: 0.82rem;
}

/* Partie droite : contenu défilant, puis un pied toujours visible. */
.fe-detail {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}
.fe-contenu {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: 1.25rem;
  min-height: 0;
  padding: 1.25rem 1.75rem 1.5rem;
  overflow-y: auto;
}
.fe-contenu > * {
  flex: none;
}
.fe-contenu h3 {
  margin: 0;
  font-size: 0.95rem;
}
.fe-contenu .msg-thm {
  margin: 0;
}
.fe-pied {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  min-height: 3.4rem;
  padding: 0.5rem 1.75rem 0.5rem 1.15rem;
  border-top: 1px solid #e9ebf1;
}
.fe-invite {
  margin: auto;
  padding: 1rem;
  color: #5f6875;
  text-align: center;
}

/* Petit menu ouvert sous un bouton ; un clic ailleurs le referme. */
.fe-menu-ancre {
  position: relative;
}
.fe-menu-fond {
  position: fixed;
  inset: 0;
  z-index: 4;
}
.fe-menu {
  position: absolute;
  z-index: 5;
  display: flex;
  flex-direction: column;
  max-height: min(24rem, 55vh);
  padding: 0.4rem;
  overflow-y: auto;
  border: 1px solid #c9cdd8;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
}
.fe-menu > * {
  flex: none;
}
.fe-menu button {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  min-height: 2.1rem;
  padding: 0.3rem 0.6rem;
  border: none;
  border-radius: 6px;
  background: none;
  text-align: left;
  cursor: pointer;
}
.fe-menu button:hover:not(:disabled) {
  background: #eef2f9;
}

@media (max-width: 820px) {
  .fe-liste {
    width: 250px;
  }
  .fe-contenu {
    padding-inline: 1rem;
  }
}
</style>
