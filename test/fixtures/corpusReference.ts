import { createHash } from 'node:crypto'
import { verifierReferencesDefinitions } from '../../src/main/gitlab/referencesDefinitions'
import { squeletteCorpus } from '../../src/shared/corpus/squelette'
import { FORMAT_VERSION, type CorpusFichier, type EntretienFichier } from '../../src/shared/format'
import { validerCorpusNatif, validerEntretienNatif } from '../../src/shared/natif/validation'

const date = '2026-01-01T00:00:00.000Z'
const profils = {
  court: [3000, 5000, 20, 80],
  courant: [6000, 10000, 100, 300],
  long: [12000, 18000, 400, 800],
  dense: [20000, 30000, 800, 1200],
} as const
const phrases = [
  'Les collègues m’ont expliqué comment se passait une journée dans le service.',
  'Je me souviens de la première réunion et des décisions prises à ce moment-là.',
  'Depuis cette période nous avons changé notre manière de travailler en équipe.',
  'Quels changements avez-vous observés dans la répartition des tâches cette année ?',
  'Au début je prenais des notes pour en parler ensuite avec les responsables.',
  'La semaine suivante nous sommes retournés sur le terrain pour préparer la suite.',
].map(phrase => phrase.split(' '))

function entierAleatoire(graine: number) {
  return (min: number, max: number) => {
    graine = (Math.imul(graine, 1664525) + 1013904223) >>> 0
    return min + Math.floor(graine / 2 ** 32 * (max - min + 1))
  }
}

function definitions() {
  const corpus = squeletteCorpus('Enquête sur le travail')
  for (let i = 1; i <= 30; i++) {
    const id = `theme${i}`
    corpus.codebook[id] = { id, nom: `Thème ${i}`, ordre: i + 4, actif: true,
      parent: i > 10 ? `theme${Math.ceil((i - 10) / 2)}` : null, codeExport: `cat_${String(i + 4).padStart(3, '0')}` }
  }
  corpus.reglesAnon = {
    ville: { id: 'ville', entite: ['Valmont'], pseudos: ['Ville A', 'Ville B'] },
    bourg: { id: 'bourg', entite: ['Montval', 'Mont-Val'], pseudos: ['Bourg A'] },
    site: { id: 'site', entite: ['Bellecour'], pseudos: ['Site A'] },
  }
  corpus.variables.equipe = { id: 'equipe', lib: 'Équipe', portee: 'participation', priv: false, ordre: 1, vExport: 1,
    modalites: [{ id: 'jour', lib: 'Jour', mExport: 1 }, { id: 'nuit', lib: 'Nuit', mExport: 2 }] }
  corpus.cas = { suivi: { id: 'suivi', nom: 'Entretiens répétés', memo: '', creeLe: date, modifieLe: date,
    regles: [{ type: 'locuteur', locuteurId: 'temoin', inclureEnqueteurs: false }], rattachements: [] } }
  return corpus
}

function entretien(corpus: CorpusFichier, numero: number, graine: number) {
  const id = `e${String(numero).padStart(3, '0')}`
  const tirer = entierAleatoire(graine + Math.imul(numero, 0x9e3779b9))
  const rang = numero % 20
  const profil = rang === 0 ? 'dense' : rang % 5 === 0 ? 'long' : rang % 5 === 4 ? 'court' : 'courant'
  const [minMots, maxMots, minAnnotations, maxAnnotations] = profils[profil]
  const mots = tirer(minMots, maxMots), nombre = tirer(minAnnotations, maxAnnotations)
  const rare = [2, 17, 38].includes(numero), frequent = numero % 4 !== 0
  const references = [frequent ? 'enqueteur' : 'second', rare ? 'temoin' : `personne-${id}`]
  if (numero % 5 === 0) references.push(`invite-${id}`)
  if (numero % 10 === 0) references.push(`collegue-${id}`)
  const participations = references.map((ref, i) => {
    const nom = i === 0 ? (frequent ? 'Camille' : 'Claude') : i === 1 ? (rare ? 'Lou' : `Alex ${numero % 12}`) : `Invité ${i}`
    corpus.locuteurs[ref] = { id: ref, nom }
    return { id: `voix-${i}`, locuteurRef: ref, index: i + 1, interviewer: i === 0,
      nom: i === 0 && numero % 3 === 0 ? 'Enquête' : nom, valeursLoc: { equipe: tirer(0, 1) ? 'jour' : 'nuit' },
      ...(i === 1 && numero % 7 === 0 ? { pseudoEtat: 'refuse' as const } : {}) }
  })
  const data: EntretienFichier = { formatVersion: FORMAT_VERSION, lastModified: date, participations,
    corpsTexte: { type: 'doc', content: [] }, annotations: [], ancres: [], meta: { valeursGen: {}, audioRef: null },
    notes: [{ id: 'note', categorieId: 'ncat_generale', titre: `Observation ${numero}`, corps: 'Revenir sur les changements dans le service.',
      date: null, statut: 'prive', rang: 0, creeLe: date, modifieLe: null, participationIds: ['voix-1'] }] }
  const tailles = []
  for (let reste = mots; reste > 0;) {
    const taille = reste < 110 ? reste : tirer(20, 85)
    tailles.push(taille)
    reste -= taille
  }
  // Placer les entités dans le texte avant de calculer les positions ProseMirror.
  const tourDe = (i: number) => Math.floor(i * tailles.length / nombre)
  const lieux = new Map<number, string>()
  for (let i = 1; i < nombre; i += 6) {
    lieux.set(tourDe(i), rare && i === 1 ? 'Bellecour' : i % 12 === 1 ? 'Valmont' : 'Montval')
  }
  const plages: { debut: number; fin: number }[] = []
  let position = 1, prononces = 0
  const paragraphes = tailles.map((taille, p) => {
    const tour: string[] = []
    const lieu = lieux.get(p)
    if (lieu) tour.push(lieu, ':')
    while (tour.length < taille) tour.push(...phrases[tirer(0, phrases.length - 1)])
    const texte = tour.slice(0, taille).join(' ')
    const loc = 1 + p % participations.length
    if (p % 3 === 0) data.ancres.push({ pos: position, t: prononces * 0.45 })
    plages.push({ debut: position, fin: position + texte.length })
    position += texte.length + 2
    prononces += taille
    return { type: 'paragraph', attrs: { loc }, content: [{ type: 'text', text: texte }] }
  })
  data.corpsTexte = { type: 'doc', content: paragraphes }
  for (let i = 0; i < nombre; i++) {
    const p = tourDe(i), plage = plages[p]
    const from = plage.debut + tirer(0, Math.floor((plage.fin - plage.debut) / 2))
    const base = { id: `${id}-a${i}`, auteur: 'Équipe', from, to: Math.min(plage.fin, from + tirer(16, 120)) }
    if (i % 6 === 1) {
      const lieu = lieux.get(p)!
      data.annotations.push({ ...base, from: plage.debut, to: plage.debut + lieu.length, type: 'anon',
        regle: lieu === 'Bellecour' ? 'site' : lieu === 'Montval' ? 'bourg' : 'ville',
        pseudo: lieu === 'Bellecour' ? 'Site A' : lieu === 'Montval' ? 'Bourg A' : frequent ? 'Ville A' : 'Ville B',
        etat: i % 30 === 7 ? 'exception' : 'anonymise' })
    } else if (i % 6 === 3 || rang === 4) {
      data.annotations.push({ ...base, type: 'commentaire', texte: `À comparer avec la vague ${tirer(1, 3)}.` })
    } else {
      const code = rare && i === 0 ? 1 : frequent && i % 12 === 2 ? 2 : tirer(4, 29)
      data.annotations.push({ ...base, type: 'codage', code: `theme${code}` })
    }
  }
  const titre = `Entretien ${numero}`
  corpus.membership[id] = { titre, date: null, lastModified: date, rangAjout: numero }
  corpus.ordreEntretiens!.push(id)
  return { id, titre, data, profil, mots, tours: paragraphes.length, rare, frequent }
}

export function corpusReference(nombre: number, graine = 2026) {
  const corpus = definitions()
  const entretiens = Array.from({ length: nombre }, (_, i) => entretien(corpus, i + 1, graine))
  validerCorpusNatif(corpus)
  const fichiers = new Map([['corpus.crp', JSON.stringify(corpus, null, 2)]])
  const membres = entretiens.map(({ id, data, profil, mots, tours }) => {
    validerEntretienNatif(data)
    verifierReferencesDefinitions(data, corpus)
    const contenu = JSON.stringify(data, null, 2)
    fichiers.set(`entretiens/${id}.json`, contenu)
    return { id, profil, mots, tours, annotations: data.annotations.length, octets: Buffer.byteLength(contenu),
      empreinte: createHash('sha256').update(contenu).digest('hex') }
  })
  const cibles = { temoin: entretiens.filter(e => e.rare).map(e => e.id), enqueteur: entretiens.filter(e => e.frequent).map(e => e.id) }
  const octets = membres.reduce((n, m) => n + m.octets, Buffer.byteLength(fichiers.get('corpus.crp')!))
  return { corpus, entretiens, fichiers, manifeste: { graine, nombre, octets, membres, cibles } }
}

export type CorpusReference = ReturnType<typeof corpusReference>
