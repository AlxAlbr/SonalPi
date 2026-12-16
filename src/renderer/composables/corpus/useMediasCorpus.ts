import { computed, ref, type Ref } from 'vue'
import { importerFichier } from '../../formatSonal/sas'
import type { ResultatImport } from '../../formatSonal/importSonal'
import { urlMediaAudio, urlMediaWaveform, genererEtEcrireWaveform } from '../../audio/waveform'
import { choisirSrtAvantMutation } from '../../couturesApplication'
import { texteDuCorps } from '../../../shared/entretien/entretien'
import { referenceMediaDistant, type EntretienRef, type ReferenceMediaDistant } from '../../../shared/format'
import type { DetailsSelectionCorpus } from './useSelectionCorpus'
import type { MotifLectureMediaDistante } from '../../../shared/distant'
import { afficherErreurGlobale, infoGlobale } from '../../erreurs'

type InventaireMedias = Record<string, { audio: string | null; waveform: string | null }>
type AudiosManquants = Record<string, 'manquant'>

interface SelectionMediaCorpus {
  corpusSelId: Ref<string | null>
  corpusSelMeta: Ref<DetailsSelectionCorpus | null>
  rafraichirMetaSelection: () => Promise<void>
}

interface EntretienMediaCorpus {
  ouvertId: Ref<string | null>
  meta: {
    audioRef: string | null
    audioDistant?: ReferenceMediaDistant | null
  }
  sauver: () => Promise<void>
  reouvrir: (id: string, sessionExistante?: boolean) => Promise<boolean>
}

/** Gère les médias disponibles sur la machine et les transcriptions importées. */
export function useMediasCorpus(deps: {
  membership: Ref<Record<string, EntretienRef>>
  selection: SelectionMediaCorpus
  entretien: EntretienMediaCorpus
  chargerLecteur: (audio: string | null, waveform: string | null) => void
  /** Affiche une forme d'onde dans le lecteur, sans recharger l'audio en cours. */
  afficherOndeLecteur?: (waveform: string | null) => void
  perimerScanAnon: () => void
  choisirSrt: () => Promise<{ nom: string; contenu: string } | null>
  distantActif: () => boolean
  fournisseurDistant: () => 'webdav' | 'gitlab' | null
  etatBaseMedia: () => 'sans-objet' | 'configuree' | 'non-configuree' | 'secret-indisponible'
  actualiserDistant: (silencieux?: boolean) => Promise<boolean>
  /** Vrai si le corpus en ligne accepte qu'on y dépose des médias depuis ce poste. */
  televersementPossible?: () => boolean
}) {
  const audiosCorpus = ref<InventaireMedias>({})
  const audiosManquants = ref<AudiosManquants>({})
  const audiosInaccessibles = ref<{ chemin: string; raison: string }[]>([])
  const srtASurEcrire = ref<string | null>(null)
  const srtMessage = ref<string | null>(null)
  const designationAudioId = ref<string | null>(null)
  const preparationLectureDistante = ref(false)
  const lectureDistanteActive = ref(false)
  const lectureDistanteDemandee = ref(false)
  const mediaDistantDesigne = computed(() =>
    deps.fournisseurDistant() === 'gitlab' && Boolean(deps.entretien.meta.audioDistant),
  )
  const audioLocalDisponible = computed(() => {
    const id = deps.entretien.ouvertId.value
    return Boolean(id && audiosCorpus.value[id]?.audio)
  })
  const verificationMediaDistant = ref<{
    id: string
    chemin: string
    motif: MotifLectureMediaDistante | null
  } | null>(null)

  const etatAudioOuvert = computed(() => {
    const id = deps.entretien.ouvertId.value
    if (!id || !deps.distantActif()) return { etat: 'sans-objet' as const }
    if (audiosCorpus.value[id]?.audio && !lectureDistanteDemandee.value) {
      return { etat: 'ok' as const }
    }
    const designation = deps.entretien.meta.audioDistant
    if (!designation) return { etat: 'hors-designation' as const }
    if (deps.fournisseurDistant() === 'gitlab') {
      const verification = verificationMediaDistant.value?.id === id &&
        verificationMediaDistant.value.chemin === designation.chemin
        ? verificationMediaDistant.value
        : null
      if (verification?.motif === 'fichier-absent') return { etat: 'media-absent' as const }
      if (verification?.motif === 'droits') return { etat: 'media-droits' as const }
      if (verification?.motif === 'indisponible') return { etat: 'media-indisponible' as const }
      if (verification?.motif === 'plages-non-prises-en-charge') {
        return { etat: 'plages-non-prises-en-charge' as const }
      }
      if (verification?.motif === 'format-non-pris-en-charge') {
        return { etat: 'format-non-pris-en-charge' as const }
      }
      if (verification && verification.motif === null) return { etat: 'distant-gitlab' as const }
      if (designation.fournisseur === 'gitlab') {
        const inaccessible = audiosInaccessibles.value.find((audio) => audio.chemin === designation.chemin)
        return inaccessible
          ? { etat: 'inaccessible' as const, raison: inaccessible.raison }
          : { etat: 'media-absent' as const }
      }
      const base = deps.etatBaseMedia()
      if (base === 'non-configuree' || verification?.motif === 'non-configuree') {
        return { etat: 'base-non-configuree' as const }
      }
      if (base === 'secret-indisponible' || verification?.motif === 'secret-indisponible') {
        return { etat: 'base-secret-indisponible' as const }
      }
      if (verification?.motif) return { etat: 'media-indisponible' as const }
      return { etat: 'distant-gitlab' as const }
    }
    const inaccessible = audiosInaccessibles.value.find(
      (audio) => audio.chemin === designation.chemin,
    )
    return inaccessible
      ? { etat: 'inaccessible' as const, raison: inaccessible.raison }
      : { etat: 'distant' as const }
  })

  function majAudiosInaccessibles(liste: { chemin: string; raison: string }[]): void {
    audiosInaccessibles.value = liste
  }

  async function rafraichirAudios(): Promise<void> {
    audiosCorpus.value = await window.sonal.corpus.audios()
  }

  async function verifierIntegriteAudios(): Promise<AudiosManquants> {
    const resultat = await window.sonal.corpus.verifierAudios()
    const manquants: AudiosManquants = {}
    for (const [id, statut] of Object.entries(resultat)) {
      if (statut === 'manquant') manquants[id] = 'manquant'
    }
    return manquants
  }

  async function rafraichirIntegriteAudios(): Promise<void> {
    audiosManquants.value = await verifierIntegriteAudios()
  }

  /** Formes d'onde en cours de calcul, ou impossibles à produire pendant cette session.
   *  Un audio que le poste ne sait pas décoder n'est ainsi relu qu'une fois,
   *  et non à chaque ouverture de son entretien. */
  const ondesEnCours = new Map<string, Promise<boolean>>()
  const ondesImpossibles = new Set<string>()
  /** Un seul audio est décodé à la fois : un long entretien occupe beaucoup de mémoire. */
  let fileOndes: Promise<unknown> = Promise.resolve()

  /** Calcule la forme d'onde manquante d'un entretien ; un calcul déjà lancé est partagé, jamais refait. */
  function completerOnde(id: string, audioRef: string): Promise<boolean> {
    const cle = `${id}\n${audioRef}`
    if (ondesImpossibles.has(cle)) return Promise.resolve(false)
    const enCours = ondesEnCours.get(cle)
    if (enCours) return enCours
    const calcul = fileOndes
      .then(() => genererEtEcrireWaveform(id, audioRef))
      .then((chemin) => {
        if (!chemin) ondesImpossibles.add(cle)
        return Boolean(chemin)
      })
      .finally(() => ondesEnCours.delete(cle))
    ondesEnCours.set(cle, calcul)
    fileOndes = calcul.catch(() => {})
    return calcul
  }

  /** Calcule la forme d'onde d'un entretien, puis l'affiche dans la liste du corpus. */
  async function genererOnde(id: string, audioRef: string): Promise<void> {
    if (await completerOnde(id, audioRef)) await rafraichirAudios()
  }

  async function regenererOndesManquantes(): Promise<void> {
    const cibles = Object.entries(audiosCorpus.value).filter(([, media]) => media.audio && !media.waveform)
    if (cibles.length === 0) return
    let produites = 0
    for (const [id, media] of cibles) {
      if (await completerOnde(id, media.audio!)) produites++
    }
    if (produites) await rafraichirAudios()
  }

  function urlWaveform(id: string): string | null {
    const waveform = audiosCorpus.value[id]?.waveform
    return waveform
      ? urlMediaWaveform(id, deps.membership.value[id]?.lastModified ?? '')
      : null
  }

  async function majAudioEntretien(id: string): Promise<void> {
    lectureDistanteActive.value = false
    lectureDistanteDemandee.value = false
    await rafraichirAudios()
    const media = audiosCorpus.value[id]
    const audioRef = media?.audio ?? deps.entretien.meta.audioRef
    verificationMediaDistant.value = null
    if (!audioRef || !media?.audio) {
      deps.chargerLecteur(null, null)
      const designation = deps.entretien.meta.audioDistant
      if (designation && deps.fournisseurDistant() === 'gitlab') {
        const chemin = designation.chemin
        const resultat = await window.sonal.distant.verifierMedia(chemin)
        if (
          deps.entretien.ouvertId.value === id &&
          deps.entretien.meta.audioDistant?.chemin === chemin
        ) {
          verificationMediaDistant.value = {
            id,
            chemin,
            motif: resultat.ok ? null : (resultat.raison ?? 'indisponible'),
          }
        }
      } else {
        verificationMediaDistant.value = null
      }
      return
    }
    verificationMediaDistant.value = null
    deps.chargerLecteur(
      urlMediaAudio(audioRef),
      media.waveform ? urlMediaWaveform(id, Date.now()) : null,
    )
    // Le calcul d'une forme d'onde lit tout l'audio : il ne retarde pas l'ouverture de l'entretien,
    // la forme d'onde apparaît dans le lecteur dès qu'elle est prête.
    if (!media.waveform) void completerOndeOuverte(id, audioRef)
  }

  async function completerOndeOuverte(id: string, audioRef: string): Promise<void> {
    if (!(await completerOnde(id, audioRef))) return
    await rafraichirAudios()
    if (deps.entretien.ouvertId.value === id && audiosCorpus.value[id]?.waveform) {
      deps.afficherOndeLecteur?.(urlMediaWaveform(id, Date.now()))
    }
  }

  /** Dossier du serveur où sont déposés les audios importés depuis ce poste. */
  const DOSSIER_MEDIAS = 'medias'

  /** Sur un corpus en ligne, un audio importé est aussi envoyé sur le serveur puis désigné pour l'entretien :
   *  les autres membres le reçoivent à leur prochaine actualisation.
   *  Un fichier déjà présent sous ce nom n'est jamais écrasé : l'envoi prend le nom libre proposé.
   *  L'envoi se fait en arrière-plan ; un échec est signalé sans toucher à l'audio local. */
  async function partagerAudio(id: string, source: string): Promise<void> {
    if (!deps.distantActif() || deps.fournisseurDistant() !== 'webdav' || !deps.televersementPossible?.()) return
    const nom = source.split(/[\\/]/).pop() ?? source
    let cible = `${DOSSIER_MEDIAS}/${nom}`
    infoGlobale.value = `Envoi de l’audio « ${nom} » sur le serveur… Vous pouvez continuer à travailler.`
    try {
      let envoi = await window.sonal.distant.televerserAudio(source, cible)
      if (!envoi.ok && envoi.raison === 'existe' && envoi.suggere) {
        cible = envoi.suggere
        envoi = await window.sonal.distant.televerserAudio(source, cible)
      }
      if (!envoi.ok) {
        const raisons: Record<string, string> = {
          'lecture-impossible': 'le fichier est illisible sur ce poste',
          '413': 'le serveur refuse un fichier de cette taille',
          '507': 'l’espace de stockage du serveur est plein',
        }
        throw new Error(raisons[envoi.raison ?? ''] ?? 'le serveur ne l’a pas accepté (réseau ou droits)')
      }
      if (deps.entretien.ouvertId.value === id) {
        deps.entretien.meta.audioDistant = referenceMediaDistant(cible)
        await deps.entretien.sauver()
      } else {
        const designation = await window.sonal.distant.designerAudio(id, cible)
        if (!designation.ok) throw new Error(`le fichier est sur le serveur, mais l’entretien n’a pas pu y être relié (${designation.raison ?? 'refus'})`)
      }
      // La copie du serveur est déjà sur ce poste : les prochaines lectures la prennent.
      await rafraichirAudios()
      infoGlobale.value = `L’audio « ${nom} » est envoyé sur le serveur : les autres membres le recevront à leur prochaine actualisation.`
    } catch (e) {
      afficherErreurGlobale(e, `L’audio « ${nom} » reste sur ce poste seulement`)
    }
  }

  async function assignerAudioSelection(): Promise<void> {
    const id = deps.selection.corpusSelId.value
    if (!id) return
    const source = await window.sonal.dialog.choisirAudio()
    if (!source) return
    const audio = await window.sonal.corpus.assignerAudio(id, source)
    if (!audio) return
    void partagerAudio(id, source)
    await genererEtEcrireWaveform(id, audio.audioRef)
    await rafraichirAudios()
    await rafraichirIntegriteAudios()
    if (deps.selection.corpusSelMeta.value) {
      deps.selection.corpusSelMeta.value = {
        ...deps.selection.corpusSelMeta.value,
        audio: true,
      }
    }
    if (deps.entretien.ouvertId.value === id) {
      deps.entretien.meta.audioRef = audio.audioRef
      await majAudioEntretien(id)
    }
  }

  async function effacerAudioSelection(): Promise<void> {
    const id = deps.selection.corpusSelId.value
    if (!id) return
    if (deps.entretien.ouvertId.value === id) {
      deps.entretien.meta.audioRef = null
      deps.entretien.meta.audioDistant = null
      await deps.entretien.sauver()
    }
    await window.sonal.corpus.effacerAudio(id)
    await rafraichirAudios()
    await rafraichirIntegriteAudios()
    await deps.selection.rafraichirMetaSelection()
    if (deps.entretien.ouvertId.value === id) await majAudioEntretien(id)
  }

  async function demanderSrt(): Promise<void> {
    const id = deps.selection.corpusSelId.value
    if (!id) return
    if (deps.entretien.ouvertId.value === id) await deps.entretien.sauver()
    const lecture = await window.sonal.corpus.lireEntretien(id)
    if (!lecture.ok) return
    srtMessage.value = null
    if (texteDuCorps(lecture.data.corpsTexte).trim() !== '') {
      srtASurEcrire.value = id
      return
    }
    await importerSrtDans(id)
  }

  function confirmerSrt(): void {
    const id = srtASurEcrire.value
    srtASurEcrire.value = null
    if (id) void importerSrtDans(id)
  }

  async function importerSrtDans(id: string): Promise<void> {
    await choisirSrtAvantMutation(deps.choisirSrt, async (fichier) => {
      srtMessage.value = await appliquerSrt(id, fichier)
    })
  }

  /** Remplace le texte d'un entretien par un SRT ; renvoie le message d'erreur, ou null. */
  async function appliquerSrt(id: string, fichier: { nom: string; contenu: string }): Promise<string | null> {
    let importe: ResultatImport
    try {
      importe = importerFichier(fichier.nom, fichier.contenu, (html) =>
        new DOMParser().parseFromString(html, 'text/html'),
      )
    } catch (erreur) {
      return erreur instanceof Error ? erreur.message : String(erreur)
    }
    const ouvert = deps.entretien.ouvertId.value === id
    if (ouvert) await deps.entretien.sauver()
    try {
      await window.sonal.corpus.remplacerTranscription(id, {
        corpsTexte: importe.payload.corpsTexte,
        annotations: importe.payload.annotations,
        ancres: importe.payload.ancres,
        participations: importe.payload.participations,
      })
      deps.perimerScanAnon()
    } catch (erreur) {
      return erreur instanceof Error ? erreur.message : String(erreur)
    }
    if (ouvert) await deps.entretien.reouvrir(id, true)
    await deps.selection.rafraichirMetaSelection()
    return null
  }

  /** Vrai si l'entretien contient déjà du texte, enregistrements en cours compris. */
  async function texteEntretienPresent(id: string): Promise<boolean> {
    if (deps.entretien.ouvertId.value === id) await deps.entretien.sauver()
    const lecture = await window.sonal.corpus.lireEntretien(id)
    return lecture.ok && texteDuCorps(lecture.data.corpsTexte).trim() !== ''
  }

  async function reassignerAudioEntretienOuvert(): Promise<void> {
    const id = deps.entretien.ouvertId.value
    if (!id) return
    const source = await window.sonal.dialog.choisirAudio()
    if (!source) return
    const audio = await window.sonal.corpus.assignerAudio(id, source)
    if (!audio) return
    void partagerAudio(id, source)
    await genererEtEcrireWaveform(id, audio.audioRef)
    if (deps.entretien.ouvertId.value === id) {
      deps.entretien.meta.audioRef = audio.audioRef
      await majAudioEntretien(id)
    }
    // Le bandeau des médias introuvables et les cartes du corpus suivent le nouvel audio.
    await rafraichirAudios()
    await rafraichirIntegriteAudios()
  }

  async function associerAudioEntretienOuvert(): Promise<void> {
    const id = deps.entretien.ouvertId.value
    if (!id) return
    const source = await window.sonal.dialog.choisirAudio()
    if (!source) return
    const audio = await window.sonal.corpus.associerAudioLocal(id, source)
    if (!audio) return
    await genererEtEcrireWaveform(id, audio.audioRef)
    if (deps.entretien.ouvertId.value === id) await majAudioEntretien(id)
    await rafraichirIntegriteAudios()
  }

  async function rapatrierAudioMaintenant(): Promise<void> {
    await deps.actualiserDistant(true)
    await rafraichirAudios()
    const id = deps.entretien.ouvertId.value
    if (id) await majAudioEntretien(id)
  }

  async function lireAudioDistant(): Promise<void> {
    const id = deps.entretien.ouvertId.value
    const chemin = deps.entretien.meta.audioDistant?.chemin
    if (!id || !chemin || deps.fournisseurDistant() !== 'gitlab') return
    lectureDistanteDemandee.value = true
    preparationLectureDistante.value = true
    try {
      const resultat = await window.sonal.distant.preparerLectureMedia(id)
      if (
        deps.entretien.ouvertId.value !== id ||
        deps.entretien.meta.audioDistant?.chemin !== chemin
      ) return
      if (!resultat.ok) {
        verificationMediaDistant.value = { id, chemin, motif: resultat.raison }
        deps.chargerLecteur(null, null)
        return
      }
      verificationMediaDistant.value = { id, chemin, motif: null }
      lectureDistanteActive.value = true
      deps.chargerLecteur(resultat.url, null)
    } finally {
      preparationLectureDistante.value = false
    }
  }

  async function lireAudioLocal(): Promise<void> {
    const id = deps.entretien.ouvertId.value
    if (id) await majAudioEntretien(id)
  }

  window.sonal.distant.surEtatLectureMedia((id, motif) => {
    const chemin = deps.entretien.meta.audioDistant?.chemin
    if (deps.entretien.ouvertId.value !== id || !chemin || !lectureDistanteDemandee.value) return
    if (motif === 'version-changee') {
      lectureDistanteActive.value = false
      deps.chargerLecteur(null, null)
      void lireAudioDistant()
      return
    }
    lectureDistanteActive.value = false
    verificationMediaDistant.value = { id, chemin, motif }
    deps.chargerLecteur(null, null)
  })

  async function creerEntretienVideDistant(titre: string): Promise<string | null> {
    if (!titre.trim()) return null
    const resultat = await window.sonal.corpus.creerEntretienVide(titre.trim())
    deps.membership.value = resultat.corpus.membership
    deps.perimerScanAnon()
    await rafraichirAudios()
    return resultat.id
  }

  function ouvrirDesignationAudio(id: string): void {
    designationAudioId.value = id
  }

  function fermerDesignationAudio(): void {
    designationAudioId.value = null
  }

  async function confirmerDesignationAudio(chemin: string): Promise<void> {
    const id = designationAudioId.value
    if (!id) return
    const verification = await window.sonal.distant.verifierMedia(chemin)
    if (!verification.ok) throw new Error(verification.raison ?? 'refus')
    if (deps.entretien.ouvertId.value === id) {
      deps.entretien.meta.audioDistant = referenceMediaDistant(chemin)
      await deps.entretien.sauver()
      designationAudioId.value = null
      await majAudioEntretien(id)
    } else {
      const resultat = await window.sonal.distant.designerAudio(id, chemin)
      if (!resultat.ok) throw new Error(resultat.raison ?? 'refus')
      designationAudioId.value = null
    }
    await deps.actualiserDistant(true)
    await rafraichirAudios()
    await rafraichirIntegriteAudios()
  }

  return {
    audiosCorpus,
    audiosManquants,
    srtASurEcrire,
    srtMessage,
    designationAudioId,
    preparationLectureDistante,
    lectureDistanteActive,
    mediaDistantDesigne,
    audioLocalDisponible,
    etatAudioOuvert,
    majAudiosInaccessibles,
    rafraichirAudios,
    rafraichirIntegriteAudios,
    genererOnde,
    regenererOndesManquantes,
    urlWaveform,
    majAudioEntretien,
    assignerAudioSelection,
    effacerAudioSelection,
    demanderSrt,
    confirmerSrt,
    appliquerSrt,
    texteEntretienPresent,
    reassignerAudioEntretienOuvert,
    associerAudioEntretienOuvert,
    rapatrierAudioMaintenant,
    lireAudioDistant,
    lireAudioLocal,
    creerEntretienVideDistant,
    ouvrirDesignationAudio,
    fermerDesignationAudio,
    confirmerDesignationAudio,
    partagerAudio,
  }
}
