import { randomUUID } from 'node:crypto'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { CorpusStore } from './corpusStore'
import { ecrireFichierDurable } from './synchronisationDossier'
import { NOM_FICHIER_CORPUS } from '../shared/fichiersCorpus'
import { FORMAT_VERSION, type CorpusFichier, type MarqueurDemo, type ParcoursId } from '../shared/format'
import { EXEMPLES_PAR_PARCOURS, TITRES_PAQUETS, TITRES_PARCOURS, copieSource, exempleRequis, identiteExemple, paquetDuMarqueur, type EtatExemples, type ExempleId, type MemoireExemples, type ResumeTravailExemple, type TravailExemple } from '../shared/exemples'

function lireJson<T>(chemin: string): T {
  return JSON.parse(readFileSync(chemin, 'utf8')) as T
}
function canonique(chemin: string): string {
  const absolu = resolve(chemin)
  if (existsSync(absolu)) return realpathSync(absolu)
  const parent = dirname(absolu)
  return parent === absolu ? absolu : join(canonique(parent), basename(absolu))
}
function seRecouvrent(a: string, b: string): boolean {
  const contient = (parent: string, enfant: string) => {
    const rel = relative(parent, enfant)
    return !rel || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))
  }
  return contient(a, b) || contient(b, a)
}
/** Éléments d'une copie annotée repris dans la démo d'un parcours. */
const ELEMENTS_COPIE_ANNOTEE = [NOM_FICHIER_CORPUS, 'entretiens', 'png', 'audio']

/** Mémorise les corpus exemples de l'utilisateur.
 *  Ces corpus viennent d'archives téléchargées et décompressées par l'utilisateur ;
 *  l'application ne copie aucun modèle, elle suit chaque corpus sur place. */
export class ExemplesLocaux {
  constructor(private readonly deps: {
    documents: string
    /** Fichiers livrés avec l'application pour le parcours sans entretien. */
    ressourcesPreparation: string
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
    corpus.demo = {
      id: randomUUID(),
      exemple: corpus.exemple.contenu,
      usage: 'libre',
      // Les fichiers d'exercice sont livrés à côté du corpus.
      racineSources: '.',
      parcours: {},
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
  choisirTelecharge(dir: string, attendu: ExempleId): TravailExemple {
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

  /** Supprime une copie : son dossier est confié à `effacer`, puis elle quitte le registre.
   *  Un dossier introuvable est seulement retiré de la liste.
   *  Un dossier qui ne porte plus cette copie n'est jamais effacé. */
  async supprimer(dir: string, effacer: (dir: string) => Promise<void>): Promise<void> {
    const travail = this.memoire().travaux.find((t) => t.dir === resolve(dir))
    if (!travail) throw new Error('Cette copie ne figure plus dans vos exemples.')
    if (existsSync(travail.dir)) {
      if (this.reconnaitre(travail.dir)?.travail.id !== travail.id) {
        throw new Error('Ce dossier ne correspond plus à cette copie. Il n’a pas été supprimé.')
      }
      await effacer(travail.dir)
    }
    const memoire = this.memoire()
    const restants = memoire.travaux.filter((t) => t.id !== travail.id)
    const apprentissages = { ...memoire.apprentissages }
    for (const [parcours, id] of Object.entries(apprentissages)) {
      if (id === travail.id) delete apprentissages[parcours as keyof typeof apprentissages]
    }
    const libres = { ...memoire.libres }
    if (libres[travail.exemple] === travail.id) {
      // La copie la plus récemment ajoutée devient la dernière utilisée.
      const suivante = restants.filter((t) => t.usage === 'libre' && t.exemple === travail.exemple).at(-1)
      if (suivante) libres[travail.exemple] = suivante.id
      else delete libres[travail.exemple]
    }
    this.deps.ecrire({ travaux: restants, apprentissages, libres })
  }

  estApprentissage(dir: string): boolean {
    const reconnu = this.reconnaitre(dir)
    if (reconnu?.travail.usage !== 'apprentissage') return false
    this.rattacher(dir)
    return true
  }

  /** Prépare hors de la destination la démo d'un parcours.
   *  « Préparer et suivre » reçoit un corpus vierge et son guide d'entretien, sans téléchargement.
   *  « Importer et traiter » reçoit un corpus vide qui puise dans la copie « Entretiens à coder ».
   *  Les parcours d'analyse reçoivent leur propre copie de « Entretiens déjà codés ».
   *  La publication attend la fermeture du corpus courant. */
  preparerParcours(dir: string, parcours: ParcoursId): { publier: () => CorpusStore; nettoyer: () => void } {
    if (!Object.hasOwn(EXEMPLES_PAR_PARCOURS, parcours)) throw new Error('Parcours inconnu.')
    const exemple = EXEMPLES_PAR_PARCOURS[parcours]
    const requis = exempleRequis(parcours)
    const source = requis ? copieSource(this.etat(), requis) : undefined
    if (requis && !source) throw new Error(`Ce parcours utilise l’exemple « ${TITRES_PAQUETS[requis]} ». Téléchargez-le d’abord depuis les corpus exemples.`)
    if (source && existsSync(join(source.dir, '.transaction-fichiers.json'))) {
      throw new Error(`Une modification de votre copie « ${TITRES_PAQUETS[exemple]} » est encore en cours. Rouvrez-la pour la terminer, puis recommencez.`)
    }
    this.verifierDestination(dir)
    const temporaire = mkdtempSync(join(tmpdir(), 'sonal-parcours-'))
    const stage = join(temporaire, 'corpus')
    const nettoyer = () => rmSync(temporaire, { recursive: true, force: true })
    try {
      mkdirSync(stage, { recursive: true })
      if (!source) {
        cpSync(this.deps.ressourcesPreparation, stage, { recursive: true })
      } else if (exemple === 'synth-annote') {
        for (const element of ELEMENTS_COPIE_ANNOTEE) {
          if (existsSync(join(source.dir, element))) cpSync(join(source.dir, element), join(stage, element), { recursive: true })
        }
        const chemin = join(stage, NOM_FICHIER_CORPUS)
        const corpus = lireJson<CorpusFichier>(chemin)
        delete corpus.demo
        writeFileSync(chemin, JSON.stringify(corpus, null, 2))
      }
      const store = new CorpusStore(stage)
      store.ouvrir()
      store.poserNom(TITRES_PARCOURS[parcours])
      if (parcours === 'traitement') store.ajouterVariable('Ville', 'participation')
      store.marquerDemo({
        id: randomUUID(),
        exemple,
        usage: 'apprentissage',
        // Un corpus vide à importer puise dans la copie d'exemple ;
        // les autres démos emportent leurs propres fichiers.
        racineSources: source && exemple === 'synth' ? source.dir : '.',
        parcoursApprentissage: parcours,
        dernierParcoursId: parcours,
        parcours: { [parcours]: { validees: [] } },
      })
      return {
        nettoyer,
        publier: () => {
          this.verifierDestination(dir)
          cpSync(stage, dir, { recursive: true, force: false, errorOnExist: true })
          return new CorpusStore(dir)
        },
      }
    } catch (erreur) { nettoyer(); throw erreur }
  }

  private verifierDestination(dir: string): void {
    if (!isAbsolute(dir)) throw new Error('Choisissez un dossier avec son emplacement complet.')
    const cible = canonique(dir)
    if (this.memoire().travaux.some((t) => seRecouvrent(cible, canonique(t.dir)))) {
      throw new Error('Ce dossier est déjà utilisé par un corpus exemple. Choisissez un autre emplacement.')
    }
    if (existsSync(dir) && readdirSync(dir).length > 0) {
      throw new Error('Ce dossier contient déjà des fichiers. Choisissez un dossier vide pour ne rien remplacer.')
    }
  }

  /** Dossier des fichiers d'exercice d'un corpus exemple, ou null pour un corpus ordinaire. */
  dossierSources(dir: string): string | null {
    const racine = this.reconnaitre(dir)?.marqueur.racineSources
    return racine ? resolve(dir, racine) : null
  }

  etat(): EtatExemples {
    const memoire = this.memoire()
    const apprentissage = join(this.deps.documents, 'Sonal', 'Apprentissage')
    return {
      emplacementsApprentissage: {
        preparation: join(apprentissage, 'Preparer_et_suivre'),
        traitement: join(apprentissage, 'Importer_et_traiter'),
        analyse: join(apprentissage, 'Analyser_et_interpreter'),
        organisation: join(apprentissage, 'Organiser_et_exporter'),
      },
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
