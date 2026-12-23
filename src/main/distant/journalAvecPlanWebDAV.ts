import { existsSync, rmSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { synchroniserDossier } from '../synchronisationDossier'
import { ecrirePrive, empreinte, lirePrive, MAX_OCTETS_JOURNAL, versionFichier } from './fichiersSuiviWebDAV'

type ReferencePlan = { id: string; version: string; octets: number }
type Suivi = { version: string; plan?: ReferencePlan; envoi: boolean; cloture?: string }

/** Le plan contient les copies acceptées. Seule la progression est remplacée à chaque envoi. */
export abstract class JournalAvecPlanWebDAV<Lot extends object, Plan extends object, Progression> {
  readonly chemin: string
  private readonly suivis = new WeakMap<Lot, { suivi: Suivi; choix?: Plan }>()
  private dernier?: Suivi & { etatFinal?: Progression }
  constructor(private readonly dir: string, protected readonly destination: string,
    private readonly base: string, private readonly nom: string, private readonly plafond = MAX_OCTETS_JOURNAL) {
    this.chemin = join(dir, `${base}.json`)
  }
  protected abstract envoiEnAttente(j: Lot): boolean
  protected verifierAncien(_j: Lot): void {}
  protected abstract valider(j: Lot, verifierCopies: boolean): void
  protected abstract termine(j: Lot): boolean
  protected abstract creerPlan(j: Lot): Plan
  protected abstract verifierChoix(j: Lot, choix: Plan): void
  protected abstract progression(j: Lot, plan: string): Progression
  protected abstract restaurer(choix: Plan, etat: Progression): Lot

  private cheminPlan(id: string) {
    if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Référence de suivi invalide.')
    return join(this.dir, `${this.base}.plan-${id}.json`)
  }
  private verifierVersion(s: Suivi) {
    if (versionFichier(this.chemin) !== s.version || (s.plan && versionFichier(this.cheminPlan(s.plan.id)) !== s.plan.version)) {
      throw new Error(`Le suivi ${this.nom} a changé. Aucun nouvel envoi autorisé.`)
    }
  }
  /** Avant de rendre les droits, vérifier que les fichiers du dernier état durable sont toujours les mêmes. */
  envoiEnCours(): boolean {
    if (!this.dernier) this.lire()
    if (!this.dernier) return false
    this.verifierVersion(this.dernier)
    return this.dernier.envoi
  }
  get operationCloturee() { return this.dernier?.cloture }
  protected get etatFinal() { return this.dernier?.etatFinal }
  lire(): Lot | null {
    try {
      if (!existsSync(this.chemin) && !this.dernier) return null
      const version = versionFichier(this.chemin)
      const octetsSuivi = statSync(this.chemin).size
      if (octetsSuivi > this.plafond) throw new Error()
      const valeur = JSON.parse(lirePrive(this.chemin))
      let j: Lot, choix: Plan | undefined, plan: ReferencePlan | undefined
      if (valeur?.version === 1) {
        j = valeur
        this.verifierAncien(j)
      } else {
        const { controle, ...etat } = valeur
        if (etat.version !== 2 || etat.destination !== this.destination || empreinte(JSON.stringify(etat)) !== controle) throw new Error()
        if (etat.termine === true && !etat.envoi && etat.plan === '') {
          this.dernier = { version, envoi: false, cloture: etat.operationId, etatFinal: etat as Progression }
          this.verifierVersion(this.dernier)
          return null
        }
        const fichier = this.cheminPlan(etat.plan)
        plan = { id: etat.plan, version: versionFichier(fichier), octets: statSync(fichier).size }
        if (plan.octets + octetsSuivi > this.plafond) throw new Error()
        const contenu = lirePrive(fichier)
        if (empreinte(contenu) !== plan.id) throw new Error()
        choix = JSON.parse(contenu) as Plan
        j = this.restaurer(choix, etat as Progression)
      }
      this.valider(j, true)
      const suivi = { version, plan, envoi: this.envoiEnAttente(j) }
      this.verifierVersion(suivi)
      this.suivis.set(j, { suivi, choix })
      this.dernier = suivi
      return j
    } catch { throw new Error(`Le journal ${this.nom} WebDAV est invalide ou illisible. Aucun écrasement autorisé.`) }
  }
  private serialiser(objet: unknown, octetsPlan = 0): string {
    const contenu = JSON.stringify(objet)
    if (octetsPlan + Buffer.byteLength(contenu) > this.plafond) throw new Error(`Le journal ${this.nom} dépasse ${this.plafond / 1024 ** 2} Mio.`)
    return contenu
  }
  /** L’ancien plan reste utilisable jusqu’au remplacement du suivi après un nouvel accord. */
  ecrire(j: Lot, nouvelAccord = false): void {
    const actif = this.suivis.get(j)
    if (actif) this.verifierVersion(actif.suivi)
    else {
      const precedent = this.lire()
      if (precedent && !this.termine(precedent)) throw new Error(`Un autre suivi ${this.nom} reste à terminer.`)
    }
    if (nouvelAccord && (actif?.suivi.envoi || this.envoiEnAttente(j))) throw new Error(`Un envoi ${this.nom} reste à vérifier.`)
    const ancien = actif?.suivi.plan
    let plan = ancien, choix = actif?.choix
    this.valider(j, nouvelAccord || !choix)
    if (choix && !nouvelAccord) this.verifierChoix(j, choix)
    if (this.termine(j)) { plan = undefined; choix = undefined }
    else if (nouvelAccord || !choix) {
      choix = this.creerPlan(j)
      const contenu = this.serialiser(choix), id = empreinte(contenu)
      if (id !== ancien?.id) {
        const fichier = this.cheminPlan(id)
        ecrirePrive(fichier, contenu)
        plan = { id, version: versionFichier(fichier), octets: Buffer.byteLength(contenu) }
      }
    }
    try {
      const etat = this.progression(j, plan?.id ?? '')
      const controle = empreinte(this.serialiser(etat))
      const contenu = this.serialiser({ ...etat, controle }, plan?.octets)
      if (actif) this.verifierVersion(actif.suivi)
      else if (this.dernier) this.verifierVersion(this.dernier)
      else if (existsSync(this.chemin)) throw new Error('Une autre opération vient de commencer.')
      ecrirePrive(this.chemin, contenu)
    } catch (e) {
      if (plan && plan.id !== ancien?.id) {
        // Une erreur de synchronisation peut survenir après le remplacement du fichier.
        try {
          if (!existsSync(this.chemin) || JSON.parse(lirePrive(this.chemin)).plan !== plan.id) this.supprimerPlan(plan.id)
        } catch { /* En cas de doute, garder les deux plans. */ }
      }
      throw e
    }
    const suivi = { version: versionFichier(this.chemin), plan, envoi: this.envoiEnAttente(j) }
    this.suivis.set(j, { suivi, choix })
    this.dernier = suivi
    if (ancien && ancien.id !== plan?.id) this.supprimerPlan(ancien.id)
  }
  protected effacerSuivi(j: Lot) {
    const actif = this.suivis.get(j)
    if (!actif || actif.suivi.envoi) throw new Error('Vérifiez le suivi avant de l’effacer.')
    this.verifierVersion(actif.suivi)
    unlinkSync(this.chemin)
    synchroniserDossier(this.dir)
    this.dernier = undefined
    if (actif.suivi.plan) this.supprimerPlan(actif.suivi.plan.id)
  }
  private supprimerPlan(id: string) {
    try { rmSync(this.cheminPlan(id), { force: true }) }
    catch { /* Aucun suivi actif ne référence plus ce fichier. */ }
  }
}

type LotPseudos = {
  cibles: { id: string; avant: string; apres: string }[]
  envoi?: { chemin: string; avant: string; apres: string }
}

export abstract class JournalPseudosAvecPlanWebDAV<Lot extends LotPseudos, Plan extends object, Progression>
  extends JournalAvecPlanWebDAV<Lot, Plan, Progression> {
  protected envoiEnAttente(j: Lot) { return !!j.envoi }
  protected verifierAncien(j: Lot) {
    // L’ancien suivi rangeait les octets exacts de l’envoi aussi dans la cible.
    if (j.envoi && j.envoi.chemin !== 'corpus.crp') {
      const c = j.cibles.find(c => `entretiens/${c.id}.json` === j.envoi!.chemin)
      if (!c || c.avant !== j.envoi.avant || c.apres !== j.envoi.apres) throw new Error()
    }
  }
}
