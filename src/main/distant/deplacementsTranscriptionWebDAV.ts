import { isDeepStrictEqual as identique } from 'node:util'
import type { EntretienFichier } from '../../shared/format'
import { aplatir, type Plage } from '../../shared/entretien/anon/anonymisation'
import { textePlage } from '../../shared/entretien/anon/classification'

type Fragment = { type: string; text?: string }
type Paragraphe = { type: string; content?: Fragment[] }

/** Ne laisser de côté que le texte saisi, jamais le locuteur, les marques ou la structure. */
function structure(doc: unknown) {
  const d = doc as { type: string; content: Paragraphe[] }
  if (d.type !== 'doc' || !Array.isArray(d.content)) return null
  const content = []
  for (const p of d.content) {
    if (p.type !== 'paragraph' || (p.content !== undefined && !Array.isArray(p.content))) return null
    const fragments = []
    for (const f of p.content ?? []) {
      if (f.type === 'hardBreak' && f.text === undefined) fragments.push(f)
      else if (f.type === 'text' && typeof f.text === 'string') {
        if (Object.keys(f).length > 2) fragments.push({ ...f, text: '' })
      } else return null
    }
    content.push({ ...p, content: fragments })
  }
  return { ...d, content }
}

/** Plusieurs frappes peuvent précéder la sauvegarde. Hors de la zone corrigée,
 *  chaque borne doit rester au même endroit dans le début ou la fin du paragraphe. */
function limites(avant: string, apres: string) {
  const taille = Math.min(avant.length, apres.length)
  let debut = 0, fin = 0
  while (debut < taille && avant[debut] === apres[debut]) debut++
  while (fin < taille && avant[avant.length - 1 - fin] === apres[apres.length - 1 - fin]) fin++
  // Si les mêmes lettres se répètent, plusieurs découpages peuvent expliquer la frappe.
  const insertion = apres.length > avant.length && debut + fin === avant.length
  return { debut: Math.min(debut, taille - fin), fin: Math.min(fin, taille - debut), insertion }
}

/** Vérifie les positions produites par l’éditeur sur les copies utilisées pour la comparaison.
 *  Les autres propriétés des annotations, des ancres et des repères restent à comparer. */
export function deplacementsTranscriptionWebDAV(avant: EntretienFichier, apres: EntretienFichier): boolean {
  const forme = structure(avant.corpsTexte)
  if (!forme || !identique(forme, structure(apres.corpsTexte))) return false
  const a = aplatir(avant.corpsTexte), b = aplatir(apres.corpsTexte)
  const zones = a.blocs.map((bloc, i) => {
    const suite = b.blocs[i]
    const x = bloc.debut - i - 1, y = suite.debut - i - 1
    const texte = a.texte.slice(x, x + bloc.longueur), suivant = b.texte.slice(y, y + suite.longueur)
    return texte === suivant ? null : limites(texte, suivant)
  })
  if (!zones.some(Boolean)) return false

  function blocDe(pos: number) {
    let i = 0, fin = a.blocs.length
    while (i + 1 < fin) {
      const milieu = (i + fin) >>> 1
      if (a.blocs[milieu].debut <= pos) i = milieu
      else fin = milieu
    }
    return i
  }

  function position(pos: number, suite: number, pousser = false) {
    if (!Number.isSafeInteger(pos) || !Number.isSafeInteger(suite)) return false
    if (pos === 0) return suite === 0
    const i = blocDe(pos)
    const x = pos - a.blocs[i].debut, y = suite - b.blocs[i].debut
    const reste = a.blocs[i].longueur - x, resteApres = b.blocs[i].longueur - y
    if (x < 0 || y < 0 || reste < 0 || resteApres < 0) return false
    const zone = zones[i]
    if (!zone || x < zone.debut || y < zone.debut) return x === y
    if (reste < zone.fin || resteApres < zone.fin) return reste === resteApres
    // Une insertion sur une borne pousse le début du passage, pas sa fin ni les ancres.
    if (zone.insertion) return pousser ? reste === resteApres : x === y
    return true
  }

  function extraitConserve(plage: Plage, suite: Plage) {
    const i = blocDe(plage.from), bloc = a.blocs[i]
    if (plage.from >= bloc.debut && plage.to <= bloc.debut + bloc.longueur) {
      // Dans un seul paragraphe, éviter de reparcourir tout le document pour chaque décision.
      const offset = i + 1
      return a.texte.slice(plage.from - offset, plage.to - offset) === b.texte.slice(suite.from - offset, suite.to - offset)
    }
    return textePlage(a, plage.from, plage.to) === textePlage(b, suite.from, suite.to)
  }

  function deplacer(plage: Plage, suite: Plage, liee = false) {
    const vide = plage.from === plage.to
    if (plage.from > plage.to || suite.from > suite.to || (vide && suite.from !== suite.to)) return false
    if (!position(plage.from, suite.from, true) || !position(plage.to, suite.to, vide)) return false
    // Le retrait d’un alias dépend de l’extrait exact, même pour une exception.
    if (liee && !extraitConserve(plage, suite)) return false
    plage.from = suite.from
    plage.to = suite.to
    return true
  }

  const annotations = new Map(apres.annotations.map(n => [n.id, n]))
  for (const n of avant.annotations) {
    const suite = annotations.get(n.id)
    if (suite && !deplacer(n, suite, !!n.regle)) return false
  }
  const reperes = avant.reperesPassages ?? []
  if (new Set(reperes.map(r => r.id)).size !== reperes.length) return false
  for (const [i, r] of reperes.entries()) {
    const suite = apres.reperesPassages?.[i]
    if (!suite || !r.id.trim() || r.id !== suite.id || !deplacer(r, suite)) return false
  }
  for (const [i, ancre] of avant.ancres.entries()) {
    const suite = apres.ancres[i]
    if (!suite || !position(ancre.pos, suite.pos) || (i > 0 && suite.pos < apres.ancres[i - 1].pos)) return false
    ancre.pos = suite.pos
  }
  avant.corpsTexte = apres.corpsTexte
  return true
}
