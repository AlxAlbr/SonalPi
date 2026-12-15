import { Menu, BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import type { EntreeRecent } from '../shared/format'
import { INTERLIGNES, TAILLE_MAX, TAILLE_MIN } from '../shared/affichageTexte'
import { MENU_ACCUEIL, type EtatMenuApplication } from '../shared/menuApplication'

/** Les commandes de travail passent par le renderer.
 *  L’aide ouvre simplement les pages locales hors de l’application.
 *  Le menu suit l’écran de travail et les corpus récents.
 */
export function appliquerMenu(
  recents: EntreeRecent[],
  ouvrirAide?: (entree: 'guide' | 'faq') => void,
  etat: EtatMenuApplication = MENU_ACCUEIL,
): void {
  const envoyer = (canal: string, ...args: unknown[]): void => {
    for (const fenetre of BrowserWindow.getAllWindows()) {
      fenetre.webContents.send(canal, ...args)
    }
  }

  const menuCorpus: MenuItemConstructorOptions = {
    label: 'Corpus',
    submenu: [
      {
        label: 'Nouveau corpus…',
        enabled: etat.naviguer,
        accelerator: 'CmdOrCtrl+N',
        click: () => envoyer('menu:action', 'nouveau-corpus'),
      },
      {
        label: 'Ouvrir corpus…',
        enabled: etat.naviguer,
        accelerator: 'CmdOrCtrl+O',
        click: () => envoyer('menu:action', 'ouvrir-corpus'),
      },
      {
        label: 'Corpus récents',
        enabled: etat.naviguer,
        submenu: recents.length
          ? recents.map((recent): MenuItemConstructorOptions => ({
              label: `${recent.type === 'distant' ? '🌐 ' : ''}${recent.nom}`,
              click: () => envoyer('menu:ouvrirRecent', recent),
            }))
          : [{ label: 'Aucun fichier récent', enabled: false }],
      },
      {
        label: 'Ouvrir un corpus distant…',
        enabled: etat.naviguer,
        click: () => envoyer('menu:action', 'ouvrir-distant'),
      },
      { type: 'separator' },
      {
        label: 'Renommer le corpus…',
        enabled: etat.renommer,
        click: () => envoyer('menu:action', 'renommer-corpus'),
      },
      {
        label: 'Convertir en corpus distant…',
        enabled: etat.convertirDistant,
        click: () => envoyer('menu:action', 'convertir-distant'),
      },
      {
        label: 'Convertir en corpus local…',
        enabled: etat.convertirLocal,
        click: () => envoyer('menu:action', 'convertir-local'),
      },
      { type: 'separator' },
      {
        label: 'Enregistrer',
        enabled: etat.enregistrer,
        click: () => envoyer('menu:action', 'enregistrer'),
      },
      { type: 'separator' },
      {
        label: 'Faire une copie de sauvegarde du corpus (ZIP)…',
        enabled: etat.sauvegarder,
        click: () => envoyer('menu:action', 'sauvegarde-zip'),
      },
      {
        label: 'Exporter le corpus…',
        enabled: etat.exporter,
        click: () => envoyer('menu:action', 'exporter-corpus'),
      },
      { type: 'separator' },
      { label: 'Quitter', role: 'quit' },
    ],
  }

  const menuEdition: MenuItemConstructorOptions = {
    label: 'Édition',
    submenu: [
      { label: 'Annuler', accelerator: 'CmdOrCtrl+Z', click: () => envoyer('menu:action', 'annuler-frappe') },
      { label: 'Rétablir', accelerator: 'CmdOrCtrl+Shift+Z', click: () => envoyer('menu:action', 'retablir-frappe') },
      { label: 'Rétablir', accelerator: 'CmdOrCtrl+Y', visible: false, click: () => envoyer('menu:action', 'retablir-frappe') },
      { type: 'separator' },
      { role: 'cut', label: 'Couper' },
      { role: 'copy', label: 'Copier' },
      { role: 'paste', label: 'Coller' },
      { role: 'selectAll', label: 'Tout sélectionner' },
    ],
  }

  const affichage = etat.affichageTexte
  const menuEntretiens: MenuItemConstructorOptions = {
    label: 'Entretiens',
    enabled: etat.travail,
    submenu: [
      {
        label: 'Ajouter un entretien…',
        enabled: etat.ajouter,
        click: () => envoyer('menu:action', 'ajouter-entretien'),
      },
      {
        label: 'Trier les entretiens',
        enabled: etat.trier,
        submenu: [
          {
            label: 'Par ordre alphabétique',
            enabled: etat.trier,
            click: () => envoyer('menu:action', 'trier-entretiens', 'alpha'),
          },
          {
            label: 'Par ordre d’ajout',
            enabled: etat.trier,
            click: () => envoyer('menu:action', 'trier-entretiens', 'ajout'),
          },
          {
            label: 'Par date de modification',
            enabled: etat.trierContenu,
            click: () => envoyer('menu:action', 'trier-entretiens', 'modif'),
          },
          {
            label: 'Par longueur',
            enabled: etat.trierContenu,
            click: () => envoyer('menu:action', 'trier-entretiens', 'longueur'),
          },
        ],
      },
      { type: 'separator' },
      {
        label: 'Exporter cet entretien…',
        enabled: etat.exporterEntretien,
        click: () => envoyer('menu:action', 'exporter-entretien'),
      },
      { type: 'separator' },
      {
        label: 'Choisir les onglets de l’entretien…',
        enabled: etat.ongletsEntretien,
        click: () => envoyer('menu:action', 'choisir-onglets-entretien'),
      },
      {
        label: affichage ? `Taille du texte (${affichage.taille} %)` : 'Taille du texte',
        enabled: affichage !== null,
        submenu: [
          {
            label: 'Agrandir le texte',
            enabled: affichage !== null && affichage.taille < TAILLE_MAX,
            click: () => envoyer('menu:action', 'agrandir-texte'),
          },
          {
            label: 'Réduire le texte',
            enabled: affichage !== null && affichage.taille > TAILLE_MIN,
            click: () => envoyer('menu:action', 'reduire-texte'),
          },
        ],
      },
      {
        label: 'Interligne',
        enabled: affichage !== null,
        submenu: INTERLIGNES.map((choix): MenuItemConstructorOptions => ({
          label: choix.libelle,
          type: 'radio',
          enabled: affichage !== null,
          checked: (affichage?.interligne ?? 'normal') === choix.id,
          click: () => envoyer('menu:action', `interligne-${choix.id}`),
        })),
      },
      {
        label: 'Revenir à l’affichage normal du texte',
        enabled: affichage !== null && (affichage.taille !== 100 || affichage.interligne !== 'normal'),
        click: () => envoyer('menu:action', 'affichage-texte-normal'),
      },
    ],
  }

  const template: MenuItemConstructorOptions[] =
    process.platform === 'darwin'
      ? [
          // macOS exige un menu d'application en première position.
          { role: 'appMenu' as const },
          menuCorpus,
          menuEntretiens,
          menuEdition,
        ]
      : [menuCorpus, menuEntretiens, menuEdition]

  if (ouvrirAide) {
    template.push({
      label: 'Aide',
      submenu: [
        { label: 'Documentation utilisateur', click: () => ouvrirAide('guide') },
        { label: 'FAQ', click: () => ouvrirAide('faq') },
      ],
    })
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
