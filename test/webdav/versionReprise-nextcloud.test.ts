import { randomUUID } from 'node:crypto'
import { expect, test } from 'vitest'
import { parentNextcloudLocal } from '../fixtures/nextcloudLocal'
import { entretienSuppressionDefinitions } from '../fixtures/suppressionDefinitions'

// Expérience sur le transport seul, sans changer les règles de reprise de SonalPi.
for (const port of [8080, 8081]) {
  const pret = await fetch(`http://localhost:${port}/status.php`, { signal: AbortSignal.timeout(800) }).then(r => r.ok).catch(() => false)
  if (port === 8080) test.skipIf(!pret)('Nextcloud :8080 : libération et nouvelle prise natives sans écriture de données', { timeout: 45_000 }, async () => {
    const client = parentNextcloudLocal(port)
    const chemin = `sonde/reprise-native-${randomUUID()}.json`
    await client.creerDossier('sonde')
    const source = JSON.stringify(entretienSuppressionDefinitions())
    await client.putTexte(chemin, source, { ifNoneMatch: '*' })
    try {
      await client.verrouiller(chemin)
      const ancien = await client.getTexteAvecEtag(chemin)
      expect(ancien.etag).toBeTruthy()
      const tardif = () => client.putTexte(chemin, JSON.stringify(entretienSuppressionDefinitions('thème')), { ifMatch: ancien.etag! })
      await client.deverrouiller(chemin)
      await expect(tardif()).rejects.toMatchObject({ statut: 412 })
      await client.verrouiller(chemin)
      await expect(tardif()).rejects.toMatchObject({ statut: 412 })
      expect(await client.getTexte(chemin)).toBe(source)
    } finally {
      await client.deverrouiller(chemin).catch(() => {})
      await client.supprimer(chemin)
    }
  })
  test.skipIf(!pret).each(['avant', 'après'] as const)(`Nextcloud :${port} : ancien codage reçu %s le changement de version sans modification métier`,
    { timeout: 60_000 }, async ordre => {
      const client = parentNextcloudLocal(port)
      const chemin = `sonde/reprise-version-${randomUUID()}.json`
      const natif = port === 8080
      await client.creerDossier('sonde')
      const original = entretienSuppressionDefinitions()
      const codage = JSON.stringify(entretienSuppressionDefinitions('thème'))
      await client.putTexte(chemin, JSON.stringify(original), { ifNoneMatch: '*' })
      try {
        if (natif) await client.verrouiller(chemin)
        const actuel = await client.getTexteAvecEtag(chemin)
        expect(actuel.etag).toBeTruthy()
        const tardif = () => client.putTexte(chemin, codage, { ifMatch: actuel.etag!, memeVersionAcceptee: true })
        const renouveler = () => client.putTexte(chemin, actuel.contenu + '\n', { ifMatch: actuel.etag!, memeVersionAcceptee: true })
        if (ordre === 'avant') {
          await tardif()
          await expect(renouveler()).rejects.toMatchObject({ statut: 412 })
          expect(await client.getTexte(chemin)).toBe(codage)
        } else {
          const annonce = await renouveler()
          const relu = await client.getTexteAvecEtag(chemin)
          expect(relu.etag).toBeTruthy()
          expect(relu.etag).toBe(annonce)
          expect(relu.etag).not.toBe(actuel.etag)
          expect(relu.contenu).toBe(actuel.contenu + '\n')
          expect(JSON.parse(relu.contenu)).toEqual(original)
          await expect(tardif()).rejects.toMatchObject({ statut: 412 })
          const suivant = relu.contenu + '\n'
          const version = await client.putTexte(chemin, suivant, { ifMatch: relu.etag!, memeVersionAcceptee: true })
          expect(version).toBeTruthy()
          expect(version).not.toBe(relu.etag)
          await expect(tardif()).rejects.toMatchObject({ statut: 412 })
          await expect(client.putTexte(chemin, codage, { ifMatch: relu.etag! })).rejects.toMatchObject({ statut: 412 })
          expect(await client.getTexte(chemin)).toBe(suivant)
        }
      } finally {
        if (natif) await client.deverrouiller(chemin).catch(() => {})
        await client.supprimer(chemin)
      }
    })
}
