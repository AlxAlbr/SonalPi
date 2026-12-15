type ToucheLocuteur = Pick<KeyboardEvent, 'key' | 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing'>

/** Chiffre tapé avec Ctrl (ou Cmd), sinon null.
 *  La touche physique est lue : en AZERTY, le chiffre s'obtient ainsi sans Maj. */
function chiffreRaccourci(event: ToucheLocuteur): string | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) return null
  return /^(?:Digit|Numpad)([0-9])$/.exec(event.code)?.[1] ?? null
}

/** Lit le numéro du locuteur tapé en maintenant Ctrl : Ctrl+1 pour le premier,
 *  Ctrl+1 puis 0 pour le dixième, etc. Le numéro est rendu dès qu'il ne peut plus
 *  s'allonger, sinon au relâchement de Ctrl. */
export function creerSaisieRaccourciLocuteur() {
  let saisie = ''

  function reinitialiser() {
    saisie = ''
  }

  /** Renvoie si la touche est prise par le raccourci, et le numéro à appliquer tout de suite. */
  function appui(event: ToucheLocuteur, nbLocuteurs: number): { consomme: boolean; numero: number | null } {
    const chiffre = chiffreRaccourci(event)
    if (chiffre === null) {
      if (event.key !== 'Control' && event.key !== 'Meta') reinitialiser()
      return { consomme: false, numero: null }
    }
    if (event.repeat) return { consomme: true, numero: null }
    // Ctrl+0 seul ne désigne aucun locuteur : la touche garde son rôle habituel.
    if (!saisie && chiffre === '0') return { consomme: false, numero: null }
    saisie += chiffre
    const numero = Number(saisie)
    if (numero * 10 <= nbLocuteurs) return { consomme: true, numero: null }
    reinitialiser()
    return { consomme: true, numero }
  }

  /** Au relâchement de Ctrl, renvoie le numéro en attente, s'il y en a un. */
  function relache(event: Pick<KeyboardEvent, 'key'>): number | null {
    if ((event.key !== 'Control' && event.key !== 'Meta') || !saisie) return null
    const numero = Number(saisie)
    reinitialiser()
    return numero
  }

  return { appui, relache, reinitialiser }
}
