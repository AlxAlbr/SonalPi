import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { describe, test, expect } from 'vitest'
import { ClientWebDAV, ErreurHttp } from '../../src/main/webdav/client'
import { parentNextcloudLocal } from '../fixtures/nextcloudLocal'
import { corpusSuppressionDefinitions, entretienSuppressionDefinitions } from '../fixtures/suppressionDefinitions'

const statut = (p: Promise<unknown>) => p.then(() => 'accepté', e => {
  if (e instanceof ErreurHttp) return e.statut
  throw e
})

for (const port of [8080, 8081]) {
  const pret = await fetch(`http://localhost:${port}/status.php`, { signal: AbortSignal.timeout(800) }).then(r => r.ok).catch(() => false)
  describe.skipIf(!pret)(`Nextcloud :${port} : conditions de version`, () => {
    test.each(['avant', 'catalogue', 'entretien'])('changement : %s', { timeout: 60_000 }, cas => observer(port, cas))
  })
}

/** Retenir le dernier octet permet à l’autre poste de terminer une écriture avant la fin du transfert.
 *  Le moment où Nextcloud examine les conditions dépend notamment de la mise en mémoire du corps. */
async function observer(port: number, cas: string) {
  const parent = parentNextcloudLocal(port)
  const dossier = `sonde/condition-${randomUUID()}`
  await parent.creerDossier('sonde')
  await parent.creerDossier(dossier)
  try {
    const baseUrl = `${parent.config.baseUrl}/${dossier}`
    const c = new ClientWebDAV({ ...parent.config, baseUrl })
    const corpus = corpusSuppressionDefinitions()
    const ent = JSON.stringify(entretienSuppressionDefinitions())
    const initiale = await c.putTexte('corpus.crp', JSON.stringify(corpus), { ifNoneMatch: '*' })
    expect(initiale).toBeTruthy()
    const nom = 'e1.json'
    const etag = await c.putTexte(nom, ent, { ifNoneMatch: '*' })
    expect(etag).toBeTruthy()
    const condition = (version: string) => `<${baseUrl}/corpus.crp> (["${version}"]) <${baseUrl}/${nom}> (["${etag}"])`
    const supprimer = () => {
      delete corpus.codebook.theme
      return c.putTexte('corpus.crp', JSON.stringify(corpus), { ifMatch: initiale! })
    }
    if (cas === 'avant') {
      const courante = await supprimer()
      expect(courante).toBeTruthy()
      expect(courante).not.toBe(initiale)
      for (const version of [initiale!, courante!]) {
        const auteur = new ClientWebDAV(c.config, (url, init) => {
          const headers = new Headers(init?.headers)
          headers.set('If', condition(version))
          return fetch(url, { ...init, headers })
        })
        const resultat = await statut(auteur.putTexte(nom, ent + '\n', { ifMatch: etag! }))
        expect(resultat).toBe(version === initiale ? 412 : 'accepté')
        expect(await c.getTexte(nom)).toBe(version === initiale ? ent : ent + '\n')
      }
      return
    }
    const debut = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    const candidat = JSON.stringify(entretienSuppressionDefinitions('thème')) + ' '.repeat(128 * 1024) + '\n'
    const lent = new ClientWebDAV(c.config, (url, init) => {
      const headers = new Headers(init?.headers)
      if (cas === 'catalogue') headers.set('If', condition(initiale!))
      headers.set('Content-Length', String(Buffer.byteLength(candidat)))
      async function* transfert() {
        yield Buffer.from(candidat.slice(0, -1))
        debut.resolve()
        await suite.promise
        yield Buffer.from('\n')
      }
      const options = { ...init, headers, duplex: 'half', body: transfert() as unknown as BodyInit }
      return fetch(url, options)
    })
    const envoi = statut(lent.putTexte(nom, candidat, { ifMatch: etag!, memeVersionAcceptee: true }))
    let concurrent: number | string
    try {
      await Promise.race([debut.promise, envoi.then(() => { throw new Error('Transfert non observé.') })])
      await pause(2200)
      concurrent = await statut(cas === 'catalogue' ? supprimer() : c.putTexte(nom, ent + '\n', { ifMatch: etag!, memeVersionAcceptee: true }))
      expect(await c.getTexte(nom)).toBe(cas === 'entretien' && concurrent === 'accepté' ? ent + '\n' : ent)
    } finally { suite.resolve(); await envoi }
    const ancien = await envoi
    const resultat = await c.getTexte(nom)
    console.info('Transfert ralenti', { port, cas, concurrent, ancien })
    if (cas === 'catalogue') {
      // Les deux fichiers peuvent être acceptés : cette condition ne protège pas la fin du transfert.
      expect(concurrent).toBe('accepté')
      expect(['accepté', 412]).toContain(ancien)
      expect(resultat).toBe(ancien === 'accepté' ? candidat : ent)
    } else {
      // Sur le même fichier, les deux écritures concurrentes ne doivent jamais être acceptées ensemble.
      expect([[423, 'accepté'], ['accepté', 412]]).toContainEqual([concurrent, ancien])
      expect(resultat).toBe(ancien === 'accepté' ? candidat : ent + '\n')
    }
  } finally { await parent.supprimer(dossier) }
}
