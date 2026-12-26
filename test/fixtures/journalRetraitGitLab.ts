import { readFileSync } from 'node:fs'

export function cheminPlanRetrait(chemin: string) {
  const { plan } = JSON.parse(readFileSync(chemin, 'utf8'))
  if (!/^[a-f0-9]{64}$/.test(plan)) throw new Error('Plan de retrait absent')
  return chemin.replace(/\.json$/, `.plan-${plan}.json`)
}

export function lirePlanRetrait(chemin: string) {
  return JSON.parse(readFileSync(cheminPlanRetrait(chemin), 'utf8'))
}

/** Reconstitue le fichier monolithique d’une version antérieure pour les tests de reprise. */
export function ancienJournalRetrait(chemin: string) {
  const { cibles, envoi, plan, controle, termine, ...etat } = JSON.parse(readFileSync(chemin, 'utf8'))
  const choix = lirePlanRetrait(chemin)
  if (chemin.endsWith('.dissociation-anon-gitlab.json')) delete etat.miroirComplet
  for (const [i, cible] of choix.cibles.entries()) {
    Object.assign(cible, cibles[i])
    if (envoi?.phase === 'entretien' && envoi.id === cible.id) cible.apres = JSON.parse(envoi.contenu)
  }
  return { ...choix, ...etat, version: 1, publication: envoi }
}
