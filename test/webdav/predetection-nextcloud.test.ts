import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { preparerContexteNextcloud, type ContexteCorpusDistant } from '../../src/main/distant/contexte'
import { ServicePredetection } from '../../src/main/predetection/service'
import { enregistrerReglesPredetection } from '../../src/main/predetection/application'
import { ReglagesPredetection } from '../../src/main/predetection/reglages'
import { CONFIGURATION_PREDETECTION_INITIALE } from '../../src/shared/predetection/types'
import { fixturePredetection } from '../fixtures/predetection'

for (const port of [8080, 8081]) {
  const base = `http://localhost:${port}`
  const pret = await fetch(`${base}/status.php`, { signal: AbortSignal.timeout(800) }).then((r) => r.ok).catch(() => false)
  describe.skipIf(!pret)(`prédétection : règles sur Nextcloud réel :${port}`, () => {
    test('lit les transcriptions publiées et applique les cas clairs sans réécrire le texte', { timeout: 120000 }, async () => {
      const f = fixturePredetection(), contenu = JSON.stringify(f.data)
      const identifiants = { utilisateur: 'max', motDePasse: 'max-max-1234' }
      const parent = new ClientWebDAV({ baseUrl: `${base}/remote.php/dav/files/max/MonCorpus`, identifiants })
      const dossier = `sonde/predetection-${randomUUID()}`
      const dir = mkdtempSync(join(tmpdir(), 'predetection-nextcloud-'))
      let contexte: ContexteCorpusDistant | undefined
      try {
        await parent.creerDossier('sonde'); await parent.creerDossier(dossier)
        const origin = new ClientWebDAV({ baseUrl: `${parent.config.baseUrl}/${dossier}`, identifiants })
        await origin.creerDossier('entretiens'); await origin.creerDossier('verrous')
        await origin.putTexte('corpus.crp', JSON.stringify(f.corpus), { ifNoneMatch: '*' })
        await origin.putTexte('entretiens/e1.json', contenu, { ifNoneMatch: '*' })
        const ecritures: string[] = []
        const client = new ClientWebDAV(origin.config, async (url, init) => {
          const r = await fetch(url, init)
          const chemin = decodeURIComponent(new URL(String(url)).pathname)
          if (r.ok && init?.method === 'PUT' && (chemin.endsWith('/corpus.crp') || chemin.includes('/entretiens/'))) ecritures.push(chemin)
          return r
        })
        contexte = (await preparerContexteNextcloud({ id: 'predetection-synthetique', dirLocal: dir, client, verrouNatif: port === 8080,
          identite: () => ({ userId: 'max', machineId: 'predetection-test', sessionId: 'session-synthetique' }),
        })).contexte
        const c = contexte
        const reglages = new ReglagesPredetection(join(dir, 'reglages-test.json'), { disponible: () => false, chiffre: () => '', dechiffre: () => '' })
        reglages.enregistrer({ ...CONFIGURATION_PREDETECTION_INITIALE, modele: 'synthétique' }, 'cle-synthetique')
        const textes: string[] = []
        const service = new ServicePredetection({ reglages,
          client: () => ({ analyser: async (texte) => { textes.push(texte); return f.propositions }, testerConnexion: async () => {} }),
          contexte: () => ({ verifier: () => {},
            lire: (ids) => c.instantaneCorrespondances(ids),
            enregistrer: async (lignes, empreinte, verifier) => c.executerDefinitions(() =>
              enregistrerReglesPredetection(c.store, lignes, empreinte, verifier)),
            appliquer: (id, mutation, verifier) => c.appliquerPredetection(id, mutation, verifier),
          }),
        })
        const preparation = await service.preparer(1)
        // Le miroir périmé ne doit pas devenir la source envoyée au modèle.
        writeFileSync(join(dir, 'entretiens/e1.json'), JSON.stringify({ ...f.data, corpsTexte: { type: 'doc', content: [] } }))
        const bilan = await service.lancer(1, { preparationId: preparation.id, revisionReglages: service.reglages().revision, entretiens: ['e1'], confirme: true }, () => {})
        expect(bilan.reglesCreees).toBe(2)
        expect(textes[0]).toContain('seul vétérinaire du canton')
        expect(ecritures).toHaveLength(2)
        expect(ecritures[0]).toMatch(/corpus\.crp$/u)
        expect(ecritures[1]).toMatch(/entretiens\/e1\.json$/u)
        expect(bilan.occurrencesAppliquees).toBe(1)
        expect(bilan.occurrencesAVerifier).toBe(1)
        const entretien = JSON.parse(await origin.getTexte('entretiens/e1.json'))
        expect(entretien.corpsTexte).toEqual(f.data.corpsTexte)
        expect(entretien.annotations).toHaveLength(1)
        expect(entretien.annotations[0]).toMatchObject({ pseudo: 'Paul', etat: 'anonymise' })
        expect(Object.values(JSON.parse(await origin.getTexte('corpus.crp')).reglesAnon)).toHaveLength(2)
        await c.fermer()
      } finally {
        contexte?.sessions.dispose(); contexte?.arreterPresence()
        await parent.supprimer(dossier).catch(() => undefined)
        rmSync(dir, { recursive: true, force: true })
      }
    })
  })
}
