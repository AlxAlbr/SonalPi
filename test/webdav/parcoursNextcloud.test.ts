import { describe, expect, it, vi } from 'vitest'
import {
  SessionsNextcloud,
  adresseDossier,
  listerContenuNextcloud,
  nomDossierDepuisCorpus,
  normaliserCheminNextcloud,
  type SessionNextcloud,
} from '../../src/main/webdav/parcoursNextcloud'
import {
  identifiantFichiersDepuisAdresseDav,
  siteDepuisAdresseDav,
} from '../../src/main/webdav/serveursNextcloud'

const session: SessionNextcloud = {
  id: 's1',
  urlServeur: 'https://nuage.example.org',
  identifiantFichiers: 'moi',
  utilisateur: 'moi@exemple.org',
  motDePasse: 'mdp-appli',
}

function entree(href: string, dossier: boolean): string {
  return `<d:response><d:href>${href}</d:href><d:propstat><d:prop>
    <d:resourcetype>${dossier ? '<d:collection/>' : ''}</d:resourcetype>
    <d:getetag>"e"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
}

function multistatus(...entrees: string[]): Response {
  return new Response(
    `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${entrees.join('')}</d:multistatus>`,
    { status: 207 },
  )
}

describe('chemins', () => {
  it('normalise sans barres de début ni de fin', () => {
    expect(normaliserCheminNextcloud('/Projets/Terrain/')).toBe('Projets/Terrain')
    expect(normaliserCheminNextcloud('')).toBe('')
  })

  it.each(['../secret', 'a/../b', 'a//b', 'a/./b', 'a\\b'])('refuse %j', (chemin) => {
    expect(() => normaliserCheminNextcloud(chemin)).toThrow()
  })

  it('construit l’adresse WebDAV avec l’identifiant des fichiers, pas le nom de connexion', () => {
    expect(adresseDossier(session, '')).toBe('https://nuage.example.org/remote.php/dav/files/moi')
    expect(adresseDossier(session, 'Études 2026/Terrain n°1')).toBe(
      'https://nuage.example.org/remote.php/dav/files/moi/%C3%89tudes%202026/Terrain%20n%C2%B01',
    )
  })

  it('nomme le dossier à partir du nom du corpus', () => {
    expect(nomDossierDepuisCorpus('  Terrain: été/hiver  ')).toBe('Terrain été hiver')
    expect(() => nomDossierDepuisCorpus(' /// ')).toThrow()
  })
})

describe('adresses enregistrées', () => {
  it('retrouve le site et l’identifiant des fichiers', () => {
    const adresse = 'https://hote.org/nextcloud/remote.php/dav/files/moi%40exemple.org/Corpus'
    expect(siteDepuisAdresseDav(adresse)).toBe('https://hote.org/nextcloud')
    expect(identifiantFichiersDepuisAdresseDav(adresse)).toBe('moi@exemple.org')
    expect(siteDepuisAdresseDav('https://hote.org/autre')).toBeNull()
  })
})

describe('listerContenuNextcloud', () => {
  it('liste les dossiers triés et repère un corpus', async () => {
    const faireRequete = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe('https://nuage.example.org/remote.php/dav/files/moi/Projets/')
      expect(init?.method).toBe('PROPFIND')
      return multistatus(
        entree('/remote.php/dav/files/moi/Projets/', true),
        entree('/remote.php/dav/files/moi/Projets/%C3%89t%C3%A9/', true),
        entree('/remote.php/dav/files/moi/Projets/Automne/', true),
        entree('/remote.php/dav/files/moi/Projets/corpus.crp', false),
        entree('/remote.php/dav/files/moi/Projets/notes.txt', false),
      )
    }) as unknown as typeof fetch

    const contenu = await listerContenuNextcloud(session, 'Projets', faireRequete)
    expect(contenu).toEqual({
      chemin: 'Projets',
      dossiers: [
        { nom: 'Automne', chemin: 'Projets/Automne' },
        { nom: 'Été', chemin: 'Projets/Été' },
      ],
      contientCorpus: true,
    })
  })

  it('ne confond pas un dossier nommé corpus.crp avec le fichier du corpus', async () => {
    const faireRequete = vi.fn(async () =>
      multistatus(
        entree('/remote.php/dav/files/moi/', true),
        entree('/remote.php/dav/files/moi/corpus.crp/', true),
      ),
    ) as unknown as typeof fetch
    const contenu = await listerContenuNextcloud(session, '', faireRequete)
    expect(contenu.contientCorpus).toBe(false)
  })
})

describe('SessionsNextcloud', () => {
  it('oublie une connexion inactive depuis trop longtemps', () => {
    let maintenant = 1_000
    const sessions = new SessionsNextcloud(() => maintenant)
    const creee = sessions.creer({
      urlServeur: session.urlServeur,
      identifiantFichiers: 'moi',
      utilisateur: 'moi',
      motDePasse: 'mdp',
    })
    expect(sessions.obtenir(creee.id)).toBe(creee)
    maintenant += 29 * 60_000
    expect(sessions.obtenir(creee.id)).toBe(creee)
    maintenant += 31 * 60_000
    expect(() => sessions.obtenir(creee.id)).toThrow('expiré')
  })
})
