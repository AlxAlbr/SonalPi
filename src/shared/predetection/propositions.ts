import { occurrencesDe, plageVersPM, type TextePlat } from '../entretien/anon/anonymisation'
import { aliasesCommuns, validerDefinitionAnon, type DefinitionAnon } from '../corpus/definitionsAnon'
import type { RegleAnon } from '../format'
import {
  ErreurPredetection, type FragmentPredetection, type PropositionModele,
  type PropositionVerifiee, type PreuvePredetection,
} from './types'

function objet(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function chaine(v: unknown, maximum: number): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= maximum && !v.includes('\u0000')
}

/** Le JSON du modèle ne fournit ni identité métier, ni position faisant autorité. */
export function lirePropositionsPredetection(contenu: string): PropositionModele[] {
  if (typeof contenu !== 'string' || contenu.length > 524288) throw new ErreurPredetection('reponse')
  // Certains modèles entourent le JSON d’un unique bloc Markdown.
  const bloc = /^```(?:json)?[\t ]*\r?\n([\s\S]*?)\r?\n```$/iu.exec(contenu.trim())
  let brut: unknown
  try { brut = JSON.parse(bloc ? bloc[1] : contenu) } catch { throw new ErreurPredetection('reponse') }
  if (!objet(brut) || Object.keys(brut).some((k) => k !== 'propositions') ||
    !Array.isArray(brut.propositions) || brut.propositions.length > 100) throw new ErreurPredetection('reponse')
  return brut.propositions.map((p: unknown) => {
    if (!objet(p) || !['regle', 'signalement', 'ecarte'].includes(p.type as string) ||
      !['a-remplacer', 'a-examiner', 'non-retenu'].includes(p.classement as string) ||
      Object.keys(p).some((k) => !['type', 'classement', 'extraits', 'categorie', 'remplacement', 'raison'].includes(k)) ||
      !Array.isArray(p.extraits) || p.extraits.length < 1 || p.extraits.length > 8 ||
      !p.extraits.every((e) => chaine(e, 2048)) || !chaine(p.categorie, 80) || !chaine(p.raison, 2000)) {
      throw new ErreurPredetection('reponse')
    }
    if (p.type === 'regle' && (p.extraits.length !== 1 || !chaine(p.remplacement, 2048) ||
      p.extraits[0].trim().normalize('NFC').toLocaleLowerCase('fr') ===
      p.remplacement.trim().normalize('NFC').toLocaleLowerCase('fr'))) throw new ErreurPredetection('reponse')
    if ((p.type !== 'regle' && p.remplacement !== undefined) ||
      (p.type === 'regle' && p.classement === 'non-retenu') ||
      (p.type === 'signalement' && p.classement !== 'a-examiner') ||
      (p.type === 'ecarte' && p.classement !== 'non-retenu')) throw new ErreurPredetection('reponse')
    return {
      type: p.type as PropositionModele['type'], classement: p.classement as PropositionModele['classement'],
      extraits: p.extraits.map((e: string) => e.trim()),
      categorie: p.categorie.trim(), raison: p.raison.trim(),
      ...(p.type === 'regle' ? { remplacement: (p.remplacement as string).trim() } : {}),
    }
  })
}

export function verifierPropositionsPredetection(
  propositions: PropositionModele[],
  source: { entretienId: string; empreinteSource: string; plat: TextePlat },
  fragment: FragmentPredetection,
  nouvelId: () => string,
): PropositionVerifiee[] {
  if (!Number.isSafeInteger(fragment.debut) || !Number.isSafeInteger(fragment.fin) || fragment.debut < 0 ||
    fragment.fin <= fragment.debut || fragment.fin > source.plat.texte.length ||
    fragment.texte !== source.plat.texte.slice(fragment.debut, fragment.fin)) throw new ErreurPredetection('reponse')
  return propositions.map((p) => {
    const preuves = new Map<string, PreuvePredetection>()
    const avertissements = new Set<PropositionVerifiee['avertissements'][number]>()
    for (const extrait of p.extraits) {
      const correspondances = occurrencesDe(fragment.texte, extrait).filter((m) =>
        fragment.texte.slice(m.from, m.to).normalize('NFC') === extrait.normalize('NFC'))
      if (!correspondances.length) avertissements.add('preuve-absente')
      if (correspondances.length > 512) throw new ErreurPredetection('limite')
      for (const m of correspondances) {
        const debut = fragment.debut + m.from
        const fin = fragment.debut + m.to
        if (!plageVersPM(source.plat, debut, fin)) avertissements.add('hors-bloc')
        preuves.set(`${debut}:${fin}`, {
          debut, fin, texte: source.plat.texte.slice(debut, fin),
          avant: source.plat.texte.slice(Math.max(0, debut - 80), debut),
          apres: source.plat.texte.slice(fin, fin + 80),
        })
      }
    }
    if (p.type === 'regle') {
      try {
        const definition = validerDefinitionAnon(p.extraits, [p.remplacement], p.categorie)
        // Le séparateur d’alias ne doit pas transformer un extrait en plusieurs alias implicites.
        if (definition.entite.length !== 1 || definition.entite[0] !== p.extraits[0].normalize('NFC')) {
          avertissements.add('alias-incompatible')
        }
      } catch { avertissements.add('alias-incompatible') }
    }
    return {
      ...p, extraits: [...p.extraits], id: nouvelId(), entretienId: source.entretienId,
      empreinteSource: source.empreinteSource, fragments: [{ debut: fragment.debut, fin: fragment.fin }],
      preuves: [...preuves.values()], avertissements: [...avertissements],
      creable: p.type === 'regle' && avertissements.size === 0 && preuves.size > 0,
    }
  })
}

/** Seules des observations partageant une preuve source sont des doublons techniques. */
export function dedupliquerPropositionsPredetection(propositions: PropositionVerifiee[]): PropositionVerifiee[] {
  const resultat: PropositionVerifiee[] = []
  const groupes = new Map<string, PropositionVerifiee[]>()
  for (const p of propositions) {
    const cle = JSON.stringify([p.entretienId, p.empreinteSource, p.type, p.classement, p.extraits, p.remplacement, p.categorie])
    const groupe = groupes.get(cle) ?? []
    const existante = groupe.find((q) => p.preuves.some((a) => q.preuves.some((b) => a.debut === b.debut && a.fin === b.fin)))
    if (!existante) {
      const copie = {
        ...p, extraits: [...p.extraits], fragments: [...p.fragments],
        preuves: [...p.preuves], avertissements: [...p.avertissements],
      }
      resultat.push(copie)
      groupe.push(copie)
      groupes.set(cle, groupe)
    } else {
      const preuves = new Map([...existante.preuves, ...p.preuves].map((v) => [`${v.debut}:${v.fin}`, v]))
      existante.preuves = [...preuves.values()].sort((a, b) => a.debut - b.debut)
      existante.fragments = [...new Map([...existante.fragments, ...p.fragments]
        .map((f) => [`${f.debut}:${f.fin}`, f])).values()]
      existante.avertissements = [...new Set([...existante.avertissements, ...p.avertissements])]
      existante.creable &&= p.creable
    }
  }
  return resultat
}

export interface RapprochementPredetection {
  etat: 'nouvelle' | 'existante' | 'conflit-corpus' | 'conflit-local' | 'a-examiner'
  regles: string[]
  collisionsPseudos: string[]
}

/** La comparaison n’ajoute aucun alias et ne choisit pas un remplacement concurrent. */
export function rapprocherPropositionPredetection(
  proposition: PropositionVerifiee,
  regles: RegleAnon[],
  definitionsLocales: DefinitionAnon[],
): RapprochementPredetection {
  const collisions = regles.filter((r) => aliasesCommuns(r.entite, proposition.extraits))
  const cle = (s: string) => s.trim().normalize('NFC').toLocaleLowerCase('fr')
  const collisionsPseudos = regles.filter((r) => !collisions.includes(r) &&
    r.pseudos.some((p) => proposition.remplacement && cle(p) === cle(proposition.remplacement))).map((r) => r.id)
  const base = { regles: collisions.map((r) => r.id), collisionsPseudos }
  if (!proposition.creable) return { ...base, etat: 'a-examiner' }
  if (definitionsLocales.some((d) => aliasesCommuns(d.entite, proposition.extraits))) return { ...base, etat: 'conflit-local' }
  if (!collisions.length) return { ...base, etat: 'nouvelle' }
  return {
    ...base,
    etat: collisions.length === 1 && collisions[0].pseudos.some((p) => cle(p) === cle(proposition.remplacement!))
      ? 'existante' : 'conflit-corpus',
  }
}
