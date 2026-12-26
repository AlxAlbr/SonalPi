import { corpusReference } from './corpusReference'

/** Les trois gestes doivent porter sur les mêmes entretiens, quel que soit le fournisseur. */
export function corpusRetrait(nombre: number, frequent: boolean) {
  const ref = corpusReference(nombre), ids = frequent ? ref.manifeste.cibles.enqueteur : ref.manifeste.cibles.temoin
  const regle = frequent ? ref.corpus.reglesAnon.ville : ref.corpus.reglesAnon.site
  if (!frequent) regle.pseudos.push('Site B')
  else for (const { id, data } of ref.entretiens) {
    if (ids.includes(id)) continue
    data.annotations = data.annotations.filter(a => a.regle !== regle.id)
    ref.fichiers.set(`entretiens/${id}.json`, JSON.stringify(data, null, 2))
  }
  ref.fichiers.set('corpus.crp', JSON.stringify(ref.corpus, null, 2))
  return { ref, ids, regle }
}
