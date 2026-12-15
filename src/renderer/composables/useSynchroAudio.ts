import { ref, shallowRef, watch } from 'vue'
import type { Ref } from 'vue'
import type { Editor } from '@tiptap/vue-3'
import { lecturePluginKey } from '../editor/lecture'
import {
  projeterAncres,
  plageCourante,
  tempsAuPoint,
  debutTour,
  doitRecentrer,
  type Ancre,
  type AncreTexte,
} from '../../shared/entretien/audio'

/**
 *  SYNCHRO AUDIO de l'entretien ouvert : le pont temps ↔ texte. Projette les
 *  ancres {pos, t} du modèle en coordonnées texte, surligne et suit la plage
 *  lue pendant la lecture, et interpole un temps à une position de texte (clic
 *  texte / clic tour). Ne connaît NI le lecteur audio NI la
 *  persistance : il reçoit l'éditeur et les ancres du modèle, rend des temps et
 *  pilote le surlignage via le plugin lecture.
 */
export function useSynchroAudio(deps: {
  editor: Ref<Editor | undefined>
  /** Les ancres du MODÈLE, le tableau réactif lui-même (toujours muté par splice/push) :
   *  jamais réaffecté, l'identité tient toute la session. */
  ancres: Ancre[]
}) {
  /** MÉMO de la projection des ancres en coordonnées texte, jamais persistée :
   *  invalidée quand le doc change (identité du doc PM). En lecture sans
   *  édition, le tick reste une pure dichotomie (invariant de perf). */
  let projection: { doc: unknown; ancres: AncreTexte[] } | null = null
  function ancresTexte(): AncreTexte[] {
    const ed = deps.editor.value
    if (!ed) return []
    if (!projection || projection.doc !== ed.state.doc) {
      const longueurs: number[] = []
      ed.state.doc.forEach((node) => {
        if (node.type.name === 'paragraph') longueurs.push(node.content.size)
      })
      projection = { doc: ed.state.doc, ancres: projeterAncres(deps.ancres, longueurs) }
    }
    return projection.ancres
  }

  /** Plage actuellement surlignée (cache d'égalité : on ne dispatch que si elle CHANGE —
   *  le remap du plugin suit les éditions entre-temps). */
  let plageLue: { de: number; a: number } | null = null
  const suiviLecture = ref(true)
  /** Bandeau fixe au-dessus du texte : il cache le haut de la page. */
  const enteteEditeur = shallowRef<HTMLElement | null>(null)
  /** Locuteur du dernier passage lu ; undefined tant que rien n'a été lu. */
  let locuteurLu: number | null | undefined

  /** Locuteur du premier texte de la plage, qui peut commencer à la toute fin du bloc précédent. */
  function locuteurDePlage(plage: { de: number; a: number }): number | null {
    let loc: number | null | undefined
    deps.editor.value?.state.doc.nodesBetween(plage.de, plage.a, (node, pos) => {
      if (node.type.name !== 'paragraph') return true
      if (loc === undefined && pos + 1 + node.content.size > plage.de) loc = (node.attrs.loc ?? null) as number | null
      return false
    })
    return loc ?? null
  }

  /** Suit la lecture sans faire bouger le texte à chaque passage. */
  function suivrePlageLue(locuteurChange: boolean) {
    const passages = deps.editor.value?.view.dom.querySelectorAll<HTMLElement>('.plage-lue')
    if (!passages?.length) return
    const passage = {
      haut: passages[0].getBoundingClientRect().top,
      bas: passages[passages.length - 1].getBoundingClientRect().bottom,
    }
    const zone = { haut: enteteEditeur.value?.getBoundingClientRect().bottom ?? 0, bas: window.innerHeight }
    if (doitRecentrer(passage, zone, locuteurChange)) defilerVersPlageLue()
  }

  function defilerVersPlageLue() {
    const ed = deps.editor.value
    if (!ed || !suiviLecture.value) return
    ed.view.dom.querySelector<HTMLElement>('.plage-lue')
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  /** Amène une position du texte au milieu de l'écran. */
  function defilerVersPosition(pos: number) {
    const ed = deps.editor.value
    if (!ed) return
    const dom = ed.view.domAtPos(pos).node
    const el = dom instanceof HTMLElement ? dom : dom.parentElement
    if (!el) return
    if (el.getBoundingClientRect().height < window.innerHeight / 2) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    // Long tour de parole : centrer le paragraphe pourrait laisser la ligne cherchée hors de l'écran.
    window.scrollBy({ top: ed.view.coordsAtPos(pos).top - window.innerHeight / 2, behavior: 'smooth' })
  }

  /** Fait défiler jusqu'au texte dit à l'instant `t` ; faux si le texte n'a pas de repères de temps. */
  function defilerVersTemps(t: number): boolean {
    const reperes = ancresTexte()
    if (!deps.editor.value || reperes.length < 2) return false
    const idx = plageCourante(reperes, t)
    if (idx == null) {
      defilerVersPosition(deps.ancres[t < reperes[0].t ? 0 : reperes.length - 1].pos)
      return true
    }
    const g = deps.ancres[idx.g]
    const d = deps.ancres[idx.d]
    const part = d.t > g.t ? Math.min(1, (t - g.t) / (d.t - g.t)) : 0
    defilerVersPosition(Math.round(g.pos + (d.pos - g.pos) * part))
    return true
  }

  /** Vrai si la position est dans le passage surligné par la lecture. */
  function estDansPlageLue(pos: number): boolean {
    const plage = deps.editor.value && lecturePluginKey.getState(deps.editor.value.state)
    return !!plage && plage.de <= pos && pos <= plage.a
  }

  watch(suiviLecture, (actif) => {
    if (actif) defilerVersPlageLue()
  })

  /** Cale le surlignage sur l'instant de lecture `t` (null = éteindre),
   *  et fait défiler le texte si le suivi est actif et que la lecture l'exige.
   *  La plage = les 2 ancres du MODÈLE qui encadrent `t` (indices partagés avec la
   *  projection, ordre 1:1).
   */
  function majPlageLue(t: number | null) {
    const ed = deps.editor.value
    if (!ed) return
    const idx = t == null ? null : plageCourante(ancresTexte(), t)
    const plage = idx == null ? null : { de: deps.ancres[idx.g].pos, a: deps.ancres[idx.d].pos }
    if (plage?.de === plageLue?.de && plage?.a === plageLue?.a) return
    plageLue = plage
    ed.view.dispatch(ed.state.tr.setMeta(lecturePluginKey, plage))
    if (!plage) {
      locuteurLu = undefined
      return
    }
    const locuteur = locuteurDePlage(plage)
    const locuteurChange = locuteur !== locuteurLu
    locuteurLu = locuteur
    if (suiviLecture.value) suivrePlageLue(locuteurChange)
  }

  /** Éteint le surlignage SANS passer par la garde d'égalité de `majPlageLue` :
   *  au changement/remplacement de doc, la plage mémorisée vise l'ANCIEN doc —
   *  la garde croirait à tort qu'il n'y a rien à redessiner. */
  function eteindre() {
    plageLue = null
    locuteurLu = undefined
    const ed = deps.editor.value
    if (ed) ed.view.dispatch(ed.state.tr.setMeta(lecturePluginKey, null))
  }

  /** Place le curseur à `pos` (bornée au doc) et fait défiler le texte jusque-là —
   *  point de reprise, pour revenir à l'endroit du texte où on a quitté. */
  function allerAuTexte(pos: number) {
    const ed = deps.editor.value
    if (!ed) return
    const p = Math.max(1, Math.min(pos, ed.state.doc.content.size - 1))
    ed.commands.setTextSelection(p)
    const dom = ed.view.domAtPos(p).node
    const el = dom instanceof HTMLElement ? dom : dom.parentElement
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  /** Temps interpolé à la position de texte `pos` (clic DANS le texte → seek précis, comme SonalPi1).
   *  Aujourd'hui : prorata entre les 2 ancres qui encadrent le point ; avec des
   *  ancres au mot, la précision suivra toute seule. null si aucune ancre
   *  (texte sans timecodes). */
  function tempsAuTexte(pos: number): number | null {
    const ed = deps.editor.value
    if (!ed) return null
    let x = 0
    let xClic: number | null = null
    ed.state.doc.forEach((node, offset) => {
      if (node.type.name !== 'paragraph' || xClic != null) return
      const debut = offset + 1
      if (pos <= debut + node.content.size) {
        xClic = x + Math.max(0, Math.min(node.content.size, pos - debut))
      } else {
        x += node.content.size
      }
    })
    return xClic == null ? null : tempsAuPoint(ancresTexte(), xClic)
  }

  /** Temps de seek pour un clic-tour sur le bloc à `posBloc` :
   *  le temps interpolé au DÉBUT du tour contenant ce bloc (le tour est dérivé :
   *  run de blocs de même loc ; interpolation entre ancres si le début du tour
   *  n'en porte pas).
   */
  function tempsDuBloc(posBloc: number): number | null {
    const ed = deps.editor.value
    if (!ed) return null
    const locs: (number | null)[] = []
    const xDebuts: number[] = []
    let k = -1
    let x = 0
    ed.state.doc.forEach((node, offset) => {
      if (node.type.name !== 'paragraph') return
      if (offset === posBloc) k = locs.length
      locs.push((node.attrs.loc ?? null) as number | null)
      xDebuts.push(x)
      x += node.content.size
    })
    if (k < 0) return null
    return tempsAuPoint(ancresTexte(), xDebuts[debutTour(locs, k)])
  }

  /** À appeler quand les temps des ancres changent sans que le texte change. */
  function oublierProjection() {
    projection = null
  }

  return { majPlageLue, eteindre, allerAuTexte, tempsAuTexte, tempsDuBloc, defilerVersTemps, defilerVersPosition, estDansPlageLue, oublierProjection, suiviLecture, enteteEditeur }
}
