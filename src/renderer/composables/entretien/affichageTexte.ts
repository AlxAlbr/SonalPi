import type { Editor } from '@tiptap/core'
import { computed, nextTick, ref, watch, type Ref } from 'vue'
import { INTERLIGNES, TAILLE_MAX, TAILLE_MIN, type Interligne } from '../../../shared/affichageTexte'

/**
 *  Affichage du texte de l'entretien : taille et interligne.
 *  Préférences propres à ce poste, communes à tous les entretiens ;
 *  elles ne changent ni le texte enregistré ni les exports.
 */

const PAS_TAILLE = 10
const CLE_TAILLE = 'sonalpi.entretien.tailleTexte'
const CLE_INTERLIGNE = 'sonalpi.entretien.interligne'

function lire(cle: string): string | null {
  try { return localStorage.getItem(cle) } catch { return null }
}
function memoriser(cle: string, valeur: string): void {
  try { localStorage.setItem(cle, valeur) } catch { /* Stockage facultatif. */ }
}

function lireTaille(): number {
  const taille = Number(lire(CLE_TAILLE))
  return taille >= TAILLE_MIN && taille <= TAILLE_MAX ? taille : 100
}

/** Taille du texte, en pourcentage de la taille normale. */
export const tailleTexte = ref(lireTaille())
export const interligne = ref<Interligne>(INTERLIGNES.find((i) => i.id === lire(CLE_INTERLIGNE))?.id ?? 'normal')

export function changerTailleTexte(sens: -1 | 1): void {
  tailleTexte.value = Math.min(TAILLE_MAX, Math.max(TAILLE_MIN, tailleTexte.value + sens * PAS_TAILLE))
  memoriser(CLE_TAILLE, String(tailleTexte.value))
}

export function choisirInterligne(id: Interligne): void {
  interligne.value = id
  memoriser(CLE_INTERLIGNE, id)
}

export const affichageParDefaut = computed(() => tailleTexte.value === 100 && interligne.value === 'normal')

export function reinitialiserAffichageTexte(): void {
  tailleTexte.value = 100
  memoriser(CLE_TAILLE, '100')
  choisirInterligne('normal')
}

/** Variables CSS lues par la feuille de style de l'éditeur. */
export const styleTexte = computed(() => ({
  '--echelle-texte': String(tailleTexte.value / 100),
  '--interligne-texte': String(INTERLIGNES.find((i) => i.id === interligne.value)!.valeur),
}))

/** Garde le passage lu à la même hauteur quand la taille ou l’interligne change. */
export function useAncrageTexte(editor: Ref<Editor | undefined>, entete: Ref<HTMLElement | null>) {
  let repere: { pos: number; y: number } | null = null

  watch(styleTexte, async () => {
    const ed = editor.value
    if (!ed || ed.isDestroyed || !entete.value) return
    const { view } = ed
    const { doc, selection } = view.state
    const cadre = view.dom.getBoundingClientRect()
    const haut = Math.max(cadre.top, entete.value.getBoundingClientRect().bottom)
    const bas = Math.min(cadre.bottom, window.innerHeight)
    if (haut >= bas) return

    const visible = (y: number) => y >= haut && y <= bas
    const mesurer = (pos: number) => {
      const ligne = view.coordsAtPos(pos)
      return { pos, y: (ligne.top + ligne.bottom) / 2 }
    }
    const curseur = mesurer(selection.head)
    // À l’ouverture, le curseur est en fin de texte mais on lit depuis le début.
    const extremite = curseur.pos === 1 || curseur.pos === doc.content.size - 1
    if (window.scrollY === 0 && (extremite || !visible(curseur.y))) return

    let cible = curseur
    if (!visible(curseur.y)) {
      // Garder le même caractère entre deux clics, sauf si le texte a défilé.
      const precedent = repere && repere.pos <= doc.content.size ? mesurer(repere.pos) : null
      if (repere && precedent && visible(precedent.y) && Math.abs(precedent.y - repere.y) < 1) {
        cible = precedent
      } else {
        const centre = view.posAtCoords({ left: cadre.left + cadre.width / 2, top: (haut + bas) / 2 })
        if (!centre) return
        cible = mesurer(centre.pos)
      }
    }

    await nextTick()
    if (ed.isDestroyed || editor.value !== ed || view.state.doc !== doc || !view.dom.isConnected) return
    window.scrollBy({ top: mesurer(cible.pos).y - cible.y, behavior: 'instant' })
    repere = cible === curseur ? null : cible
  })
}
