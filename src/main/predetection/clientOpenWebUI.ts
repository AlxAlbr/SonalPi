import {
  budgetEntreePredetection, estimerTokensMessages, messagesPredetection,
  validerConfigurationPredetection, type MessagePredetection,
} from '../../shared/predetection/fenetres'
import { lirePropositionsPredetection } from '../../shared/predetection/propositions'
import {
  ErreurPredetection, type ConfigurationPredetection, type PropositionModele,
} from '../../shared/predetection/types'

const MAX_REPONSE_OCTETS = 1048576

/** Client sans outils ; la clé ne fait jamais partie de la configuration publique. */
export class ClientOpenWebUI {
  private readonly configuration: ConfigurationPredetection
  readonly #cle: string

  constructor(configuration: unknown, cle: string, private readonly fetchImpl: typeof fetch = globalThis.fetch) {
    this.configuration = validerConfigurationPredetection(configuration)
    if (typeof cle !== 'string' || !cle.trim() || cle.length > 8192 || /[\u0000-\u0020\u007f]/u.test(cle)) {
      throw new ErreurPredetection('configuration')
    }
    this.#cle = cle
  }

  async analyser(texte: string, signal?: AbortSignal): Promise<PropositionModele[]> {
    if (typeof texte !== 'string' || !texte.trim() ||
      estimerTokensMessages(texte) > budgetEntreePredetection(this.configuration)) throw new ErreurPredetection('budget')
    return lirePropositionsPredetection(await this.completer(messagesPredetection(texte), signal))
  }

  /** Ne transmet qu’un message synthétique, sans donnée de corpus. */
  async testerConnexion(signal?: AbortSignal): Promise<void> {
    await this.completer([
      { role: 'system', content: 'Réponds uniquement par OK.' },
      { role: 'user', content: 'Test de connexion synthétique SonalPi, sans donnée de recherche.' },
    ], signal, true)
  }

  private async completer(messages: MessagePredetection[], signal?: AbortSignal, testConnexion = false): Promise<string> {
    if (signal?.aborted) throw new ErreurPredetection('annulee')
    const controleur = new AbortController()
    const annuler = () => controleur.abort()
    signal?.addEventListener('abort', annuler, { once: true })
    let delaiDepasse = false
    const timer = setTimeout(() => { delaiDepasse = true; controleur.abort() }, this.configuration.delaiMs)
    try {
      const reponse = await this.fetchImpl(`${this.configuration.urlApi}/chat/completions`, {
        method: 'POST', redirect: 'error', signal: controleur.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.#cle}` },
        body: JSON.stringify({
          model: this.configuration.modele, messages, stream: false,
          max_tokens: this.configuration.sortieTokens,
        }),
      })
      if (controleur.signal.aborted) throw new ErreurPredetection(delaiDepasse ? 'delai' : 'annulee')
      if (!reponse.ok) {
        await reponse.body?.cancel().catch(() => undefined)
        if ([401, 403].includes(reponse.status)) throw new ErreurPredetection('authentification')
        if (reponse.status === 404) throw new ErreurPredetection('modele')
        if ([400, 413, 422].includes(reponse.status)) {
          if (testConnexion) throw new ErreurPredetection('test-refuse', reponse.status)
          throw new ErreurPredetection('contexte')
        }
        if (reponse.status === 429) throw new ErreurPredetection('quota')
        throw new ErreurPredetection('serveur')
      }
      if (!reponse.body) throw new ErreurPredetection('reponse')
      const lecteur = reponse.body.getReader()
      let taille = 0
      const decoder = new TextDecoder('utf-8', { fatal: true })
      let texte = ''
      try {
        while (true) {
          const morceau = await lecteur.read()
          if (morceau.done) break
          taille += morceau.value.byteLength
          if (taille > MAX_REPONSE_OCTETS) throw new ErreurPredetection('reponse')
          texte += decoder.decode(morceau.value, { stream: true })
        }
        texte += decoder.decode()
      } catch (erreur) {
        if (controleur.signal.aborted) throw erreur
        throw new ErreurPredetection('reponse')
      } finally {
        await lecteur.cancel().catch(() => undefined)
        lecteur.releaseLock()
      }
      let enveloppe: unknown
      try { enveloppe = JSON.parse(texte) } catch { throw new ErreurPredetection('reponse') }
      const e = enveloppe as { choices?: Array<{ finish_reason?: unknown; message?: { content?: unknown; tool_calls?: unknown; function_call?: unknown } }> } | null
      if (!e || !Array.isArray(e.choices) || e.choices.length !== 1) throw new ErreurPredetection('reponse')
      const choix = e.choices[0]
      if (!choix || typeof choix !== 'object') throw new ErreurPredetection('reponse')
      if (['length', 'max_tokens'].includes(choix.finish_reason as string)) throw new ErreurPredetection('tronquee')
      if (choix.finish_reason !== 'stop' || typeof choix.message?.content !== 'string' ||
        choix.message.tool_calls != null || choix.message.function_call != null) throw new ErreurPredetection('reponse')
      if (controleur.signal.aborted) throw new ErreurPredetection(delaiDepasse ? 'delai' : 'annulee')
      return choix.message.content
    } catch (erreur) {
      if (signal?.aborted) throw new ErreurPredetection('annulee')
      if (delaiDepasse) throw new ErreurPredetection('delai')
      if (erreur instanceof ErreurPredetection) throw erreur
      throw new ErreurPredetection('connexion')
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', annuler)
    }
  }
}
