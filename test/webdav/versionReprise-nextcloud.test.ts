import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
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
      const version = async () => {
        const lu = await client.getTexteAvecEtag(chemin)
        expect(lu.contenu).toBe(source)
        expect(lu.etag).toBeTruthy()
        return lu.etag!
      }
      const initiale = await version()
      const identite = await client.verrouiller(chemin)
      expect(!!identite).toBe(true)
      const prise = await version()
      const droit = await client.etatVerrouNatif(chemin, true)
      expect(droit?.empreintePrise === identite).toBe(true)
      expect(droit?.etagFichier).toBe(prise)
      expect(droit?.time).toBeGreaterThan(0)
      await pause(2100)
      expect(await client.verrouiller(chemin) === identite).toBe(true)
      const battement = await version()
      const renouvele = await client.etatVerrouNatif(chemin, true)
      expect(renouvele?.empreintePrise === identite).toBe(true)
      const tardif = (ifMatch = battement) => client.putTexte(chemin, JSON.stringify(entretienSuppressionDefinitions('thème')), { ifMatch })
      await expect(tardif(initiale)).rejects.toMatchObject({ statut: 412 })
      await client.deverrouiller(chemin)
      const liberee = await version()
      await expect(tardif()).rejects.toMatchObject({ statut: 412 })
      const suivante = await client.verrouiller(chemin)
      expect(!!suivante && suivante !== identite).toBe(true)
      const reprise = await version()
      console.info('Changement de version native', { prise: initiale !== prise, battement: battement !== prise,
        liberation: liberee !== battement, reprise: reprise !== liberee, timeout: droit?.timeout,
        dateRenouvelee: droit?.time !== renouvele?.time })
      expect(prise).not.toBe(initiale)
      expect(liberee).not.toBe(battement)
      expect(reprise).not.toBe(liberee)
      await expect(client.verrouiller(chemin, battement)).rejects.toMatchObject({ statut: 412 })
      await expect(client.deverrouiller(chemin, battement)).rejects.toMatchObject({ statut: 412 })
      expect((await client.etatVerrouNatif(chemin, true))?.empreintePrise === suivante).toBe(true)
      await expect(tardif(liberee)).rejects.toMatchObject({ statut: 412 })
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
        // En natif, deux écritures rapprochées peuvent partager un numéro malgré le changement de taille.
        // Espacer les écritures de cette sonde, distincte du contrôle de prise sans écriture ci-dessus.
        if (natif) await pause(1100)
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
          if (natif) await pause(1100)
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
