import { randomUUID } from 'node:crypto'
import { basename, join, resolve } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { ecrireFichierDurable } from './synchronisationDossier'
import { NOM_FICHIER_CORPUS } from '../shared/fichiersCorpus'
import { FORMAT_VERSION, type CorpusFichier, type MarqueurDemo } from '../shared/format'
import { TITRES_PAQUETS, identiteExemple, paquetDuMarqueur, type EtatExemples, type MemoireExemples, type PaquetExempleId, type ResumeTravailExemple, type TravailExemple } from '../shared/exemples'

function lireJson<T>(chemin: string): T {
  return JSON.parse(readFileSync(chemin, 'utf8')) as T
}

/** Mémorise les corpus exemples de l'utilisateur.
 *  Ces corpus viennent d'archives téléchargées et décompressées par l'utilisateur ;
 *  l'application ne copie aucun modèle, elle suit chaque corpus sur place. */
export class ExemplesLocaux {
  constructor(private readonly deps: {
    lire: () => MemoireExemples | undefined
    ecrire: (memoire: MemoireExemples) => void
  }) {}

  private memoire(): MemoireExemples {
    const existante = this.deps.lire()
    if (existante && Array.isArray(existante.travaux) && existante.apprentissages && existante.libres) {
      return { travaux: structuredClone(existante.travaux),
        apprentissages: { ...existante.apprentissages }, libres: { ...existante.libres } }
    }
    const memoire: MemoireExemples = { travaux: [], apprentissages: {}, libres: {} }
    this.deps.ecrire(memoire)
    return memoire
  }

  reconnaitre(dir: string): { travail: TravailExemple; marqueur: MarqueurDemo } | null {
    try {
      const corpus = lireJson<CorpusFichier>(join(dir, NOM_FICHIER_CORPUS))
      const identite = identiteExemple(corpus.demo)
      if (!identite || !corpus.demo || !Number.isInteger(corpus.formatVersion)
        || corpus.formatVersion !== FORMAT_VERSION
        || !corpus.membership || typeof corpus.membership !== 'object' || !corpus.codebook) return null
      return {
        travail: {
          id: corpus.demo.id,
          dir: resolve(dir),
          nom: corpus.nom ?? basename(dir),
          ...identite,
          ...(identite.usage === 'apprentissage'
            ? { parcoursApprentissage: corpus.demo.parcoursApprentissage }
            : {}),
        },
        marqueur: corpus.demo,
      }
    } catch { return null }
  }

  /** Première ouverture d'un corpus téléchargé.
   *  Pose le marqueur de suivi de cette copie, déduit du marqueur d'origine, puis l'enregistre.
   *  Renvoie false si le dossier n'est pas un exemple téléchargé encore jamais ouvert. */
  adopter(dir: string): boolean {
    const chemin = join(dir, NOM_FICHIER_CORPUS)
    let corpus: CorpusFichier
    try { corpus = lireJson<CorpusFichier>(chemin) } catch { return false }
    if (corpus.demo !== undefined || corpus.formatVersion !== FORMAT_VERSION) return false
    const paquet = paquetDuMarqueur(corpus.exemple)
    if (!paquet || !corpus.exemple) return false
    if (existsSync(join(dir, '.transaction-fichiers.json'))) return false
    const parcours = corpus.exemple.parcours
    corpus.demo = {
      id: randomUUID(),
      exemple: corpus.exemple.contenu,
      usage: parcours ? 'apprentissage' : 'libre',
      // Les fichiers d'exercice sont livrés à côté du corpus.
      racineSources: '.',
      ...(parcours ? { parcoursApprentissage: parcours, dernierParcoursId: parcours } : {}),
      parcours: parcours ? { [parcours]: { validees: [] } } : {},
    }
    try {
      ecrireFichierDurable(chemin, JSON.stringify(corpus, null, 2))
    } catch {
      throw new Error('Ce corpus exemple ne peut pas être modifié à cet emplacement. Décompressez d’abord l’archive téléchargée dans un dossier de votre choix, puis ouvrez le fichier corpus.crp qu’elle contient.')
    }
    // Une archive décompressée par-dessus un ancien exemple le remplace dans le registre.
    const memoire = this.memoire()
    const remplaces = new Set(memoire.travaux.filter((t) => t.dir === resolve(dir)).map((t) => t.id))
    if (remplaces.size) {
      const garder = <T extends string>(acces: Partial<Record<T, string>>) =>
        Object.fromEntries(Object.entries(acces).filter(([, id]) => !remplaces.has(id as string))) as Partial<Record<T, string>>
      this.deps.ecrire({ travaux: memoire.travaux.filter((t) => !remplaces.has(t.id)),
        apprentissages: garder(memoire.apprentissages), libres: garder(memoire.libres) })
    }
    this.rattacher(dir)
    return true
  }

  /** Ouvre, depuis la fenêtre des exemples, le corpus téléchargé attendu. */
  choisirTelecharge(dir: string, attendu: PaquetExempleId): TravailExemple {
    let corpus: CorpusFichier
    try { corpus = lireJson<CorpusFichier>(join(dir, NOM_FICHIER_CORPUS)) }
    catch { throw new Error('Ce dossier ne contient pas de corpus lisible. Choisissez le fichier corpus.crp de l’archive décompressée.') }
    const paquet = paquetDuMarqueur(corpus.exemple)
    if (!paquet) throw new Error('Ce corpus n’est pas un corpus exemple de Sonal. Choisissez le fichier corpus.crp de l’archive téléchargée.')
    if (paquet !== attendu) {
      throw new Error(`Ce corpus est prévu pour « ${TITRES_PAQUETS[paquet]} ». Choisissez celui téléchargé pour « ${TITRES_PAQUETS[attendu]} ».`)
    }
    this.adopter(dir)
    const travail = this.rattacher(dir)
    this.selectionner(dir)
    return travail
  }

  rattacher(dir: string, ancienDir?: string): TravailExemple {
    const reconnu = this.reconnaitre(dir)
    if (!reconnu) throw new Error('Ce dossier ne contient pas un corpus exemple reconnu et lisible.')
    const memoire = this.memoire()
    const ancien = memoire.travaux.find((t) => t.dir === (ancienDir ?? resolve(dir)))
    const memeIdentite = memoire.travaux.find((t) => t.id === reconnu.travail.id && t.dir !== reconnu.travail.dir)
    if (memeIdentite && this.reconnaitre(memeIdentite.dir)?.travail.id === reconnu.travail.id) {
      throw new Error('Ce corpus est déjà associé à un autre dossier.')
    }
    if (ancien && (ancien.usage !== reconnu.travail.usage || ancien.exemple !== reconnu.travail.exemple
      || (ancien.parcoursApprentissage && ancien.parcoursApprentissage !== reconnu.travail.parcoursApprentissage)
      || ancien.id !== reconnu.marqueur.id)) {
      throw new Error('Ce dossier ne correspond pas à votre corpus d’exercice. Votre ancien accès est conservé.')
    }
    const travail = reconnu.travail
    memoire.travaux = [...memoire.travaux.filter((t) => t.id !== travail.id && t.dir !== travail.dir), travail]
    if (travail.usage === 'apprentissage' && travail.parcoursApprentissage
      && (!memoire.apprentissages[travail.parcoursApprentissage] || ancienDir)) {
      memoire.apprentissages = { ...memoire.apprentissages, [travail.parcoursApprentissage]: travail.id }
    }
    if (travail.usage === 'libre' && !memoire.libres[travail.exemple]) {
      memoire.libres = { ...memoire.libres, [travail.exemple]: travail.id }
    }
    this.deps.ecrire(memoire)
    return travail
  }

  selectionner(dir: string): void {
    const travail = this.rattacher(dir)
    const memoire = this.memoire()
    if (travail.usage === 'apprentissage' && travail.parcoursApprentissage) {
      memoire.apprentissages = { ...memoire.apprentissages, [travail.parcoursApprentissage]: travail.id }
    } else memoire.libres = { ...memoire.libres, [travail.exemple]: travail.id }
    this.deps.ecrire(memoire)
  }

  estApprentissage(dir: string): boolean {
    const reconnu = this.reconnaitre(dir)
    if (reconnu?.travail.usage !== 'apprentissage') return false
    this.rattacher(dir)
    return true
  }

  /** Dossier des fichiers d'exercice d'un corpus exemple, ou null pour un corpus ordinaire. */
  dossierSources(dir: string): string | null {
    const racine = this.reconnaitre(dir)?.marqueur.racineSources
    return racine ? resolve(dir, racine) : null
  }

  etat(): EtatExemples {
    const memoire = this.memoire()
    return {
      apprentissages: memoire.apprentissages,
      libres: memoire.libres,
      travaux: memoire.travaux.map((travail): ResumeTravailExemple => {
        const reconnu = this.reconnaitre(travail.dir)
        const meme = reconnu && reconnu.travail.usage === travail.usage && reconnu.travail.exemple === travail.exemple
          && reconnu.travail.parcoursApprentissage === travail.parcoursApprentissage
          && reconnu.marqueur.id === travail.id
        return { ...travail, etat: meme ? 'pret' : existsSync(join(travail.dir, NOM_FICHIER_CORPUS)) ? 'illisible' : 'absent',
          ...(meme ? { nom: reconnu.travail.nom, marqueur: reconnu.marqueur } : {}) }
      }),
    }
  }
}
