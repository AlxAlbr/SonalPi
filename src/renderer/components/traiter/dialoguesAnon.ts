import { nextTick, onUnmounted, ref, type ObjectDirective } from 'vue'
import { suspendreTirageAutomatique } from '../../tirageAutomatique'

function tabulation(e: KeyboardEvent) {
  if (e.key !== 'Tab') return
  const boite = e.currentTarget as HTMLElement
  const actifs = [...boite.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary')].filter(element => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent.matches('details:not([open])') && !(element.matches('summary') && element.parentElement === parent)) return false
    }
    return true
  })
  const bord = e.shiftKey ? actifs[0] : actifs.at(-1)
  if (document.activeElement === bord || !actifs.includes(document.activeElement as HTMLElement)) {
    e.preventDefault()
    ;((e.shiftKey ? actifs.at(-1) : actifs[0]) ?? boite).focus()
  }
}
const precedents = new WeakMap<HTMLElement, HTMLElement>()
export const vDialogueAnon: ObjectDirective<HTMLElement, HTMLElement | undefined> = {
  mounted(el, binding) {
    precedents.set(el, binding.value ?? document.activeElement as HTMLElement)
    el.tabIndex = -1
    el.addEventListener('keydown', tabulation)
    el.focus()
  },
  unmounted(el) {
    el.removeEventListener('keydown', tabulation)
    const avant = precedents.get(el)
    if (avant?.isConnected && document.activeElement === document.body) avant.focus()
  },
}

/** Pendant la lecture et l’enregistrement, la fenêtre reste ouverte et le corpus ne se recharge pas. */
export function activiteDialogueAnon(signaler: (occupe: boolean) => void) {
  const boite = ref<HTMLElement | null>(null)
  const enCours = ref(false)
  let reprendre: (() => void) | undefined
  function activite(occupe: boolean) {
    if (occupe) {
      reprendre ??= suspendreTirageAutomatique()
      void nextTick(() => { if (enCours.value) boite.value?.focus() })
    } else {
      reprendre?.()
      reprendre = undefined
    }
    enCours.value = occupe
    signaler(occupe)
  }
  onUnmounted(() => activite(false))
  return { boite, enCours, activite }
}
