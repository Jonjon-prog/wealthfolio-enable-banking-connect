import type { AddonTranslationBundle } from '@wealthfolio/addon-sdk';

// French. Words follow Wealthfolio's French interface (apps/frontend/src/i18n/locales/fr).
export const fr = {
  common: {
    copy: 'Copier',
    backToOverview: 'Retour à l’aperçu',
    loading: 'Chargement…',
    notLinked: 'Non lié',
    notLinkedInline: 'non lié',
    feeds: 'alimente {{account}}',
    feedsUnnamed: 'alimente un compte Wealthfolio',
    syncThisAccount: 'Synchroniser ce compte',
    editAccount: 'Modifier le compte',
    currencyAssumed: '{{currency}} (supposée, la banque n’envoie pas de devise)',
    unnamedAccount: 'Compte sans nom',
    unnamedAccountNumbered: 'Compte sans nom {{number}}',
    accountWithCurrency: '{{account}} · {{currency}}',
  },
  time: {
    never: 'jamais',
    justNow: 'à l’instant',
    on: 'le {{date}}',
  },
  spending: {
    disabled: 'Les dépenses sont désactivées : activez-les dans Paramètres → Suivi des dépenses.',
    untracked:
      'Ce compte n’est pas suivi dans Dépenses, ses transactions apparaissent donc dans Investissements. Activez-le dans Paramètres → Suivi des dépenses.',
  },
  sync: {
    imported_one: '{{count}} nouvelle transaction importée',
    imported_many: '{{count}} de nouvelles transactions importées',
    imported_other: '{{count}} nouvelles transactions importées',
    errors: '{{errors}}',
  },
  log: {
    manualSync: 'Synchronisation manuelle',
    manualSyncFailed: 'Échec de la synchronisation manuelle',
    autoSync: 'Synchronisation automatique',
    bankConnected: 'Banque connectée',
    bankRemoved: 'Banque supprimée',
    signInFailed: 'Échec de la connexion bancaire',
    counts: 'Nouvelles : {{imported}}, déjà dans Wealthfolio : {{duplicates}}',
    countsLimited:
      'Nouvelles : {{imported}}, déjà dans Wealthfolio : {{duplicates}}. La banque limite l’historique disponible, les transactions les plus anciennes n’ont donc pas été récupérées.',
    autoFailed: '{{errors}} (nouvelles : {{imported}})',
    previousConsentOpen: '{{bank}} ; consentement précédent non clôturé : {{error}}',
    consentOpen: '{{bank}} ; consentement non clôturé : {{error}}',
  },
  errors: {
    api: 'Enable Banking a répondu par l’erreur {{status}}. Détails : {{detail}}',
    apiExplained: '{{explanation}} Détails : erreur {{status}}, {{detail}}',
    apiNoDetail: 'Enable Banking a répondu par l’erreur {{status}}.',
    apiExplainedNoDetail: '{{explanation}} Détails : erreur {{status}}.',
    apiProblem: {
      credentials: '{{problem}} Vérifiez les identifiants enregistrés dans les paramètres de l’extension.',
      bank: 'La banque n’a pas répondu à Enable Banking, ou a refusé la demande. Réessayez plus tard.',
      bankAccount:
        'La banque n’a pas répondu à Enable Banking, ou a refusé la demande. Elle est peut-être indisponible pour un moment, ou son consentement a peut-être été remplacé par une autre connexion à la même banque. Réessayez plus tard ; si l’erreur persiste, renouvelez le consentement de cette banque.',
      session:
        'Le consentement de cette banque a expiré, a été révoqué ou n’existe plus chez Enable Banking. Renouvelez le consentement de cette banque.',
      sessionOfABank:
        'Le consentement d’une de vos banques a expiré, a été révoqué ou n’existe plus chez Enable Banking. Vérifiez vos banques et renouvelez le consentement de celles qui ne fonctionnent plus.',
      rateLimit: 'Trop de requêtes ont été envoyées à Enable Banking ou à la banque. Réessayez plus tard.',
      unavailable: 'Enable Banking est indisponible pour le moment. Réessayez plus tard.',
    },
    syncFailed_one: 'Impossible de synchroniser {{count}} compte : {{accounts}}. {{problem}}',
    syncFailed_many: 'Impossible de synchroniser {{count}} de comptes : {{accounts}}. {{problem}}',
    syncFailed_other: 'Impossible de synchroniser {{count}} comptes : {{accounts}}. {{problem}}',
    bankAccounts: '{{bank}} ({{accounts}})',
    tooManyPages:
      'La banque a envoyé plus de {{pages}} pages de transactions, plus que ce que l’extension lit en une fois.',
    consentExpired: 'Le consentement bancaire de {{bank}} a expiré le {{date}} ; reconnectez la banque',
    notConfigured: 'Les identifiants Enable Banking ne sont pas configurés',
    unreachable:
      'Impossible de joindre Enable Banking, ou Wealthfolio a refusé la requête. Vérifiez votre connexion et que api.enablebanking.com est coché : dans les paramètres de Wealthfolio, ouvrez Extensions, choisissez Enable Banking Connect, puis Voir les permissions.',
    forBank: '{{bank}} : {{error}}',
  },
  hostApproval: {
    request:
      'Wealthfolio a bloqué cette requête, car {{host}} n’est pas approuvé pour cette extension. Dans les paramètres de Wealthfolio, ouvrez Extensions, choisissez Enable Banking Connect, puis Voir les permissions, cochez {{host}} et réessayez.',
    page: 'Wealthfolio a bloqué cette page, car {{host}} n’est pas approuvé pour cette extension. Dans les paramètres de Wealthfolio, ouvrez Extensions, choisissez Enable Banking Connect, puis Voir les permissions, cochez {{host}} et rouvrez la page.',
    sandboxPage:
      'Wealthfolio a bloqué cette page, car {{host}} n’est pas approuvé pour cette extension. Cet hôte ne sert qu’à une application Sandbox. Dans les paramètres de Wealthfolio, ouvrez Extensions, choisissez Enable Banking Connect, puis Voir les permissions, cochez {{host}} et rouvrez la page.',
  },
  overview: {
    band: {
      upToDate: 'Tout est à jour',
      points_one: '{{count}} point à régler',
      points_many: '{{count}} de points à régler',
      points_other: '{{count}} points à régler',
      syncing: 'Synchronisation en cours',
      noBank: 'Aucune banque connectée',
      nothingToSync: 'Rien à synchroniser.',
      syncedAgo: 'Synchronisé {{when}}',
      syncedJustNow: 'Synchronisé à l’instant',
      syncedOn: 'Synchronisé le {{date}}',
      neverSynced: 'Pas encore synchronisé',
      previousAgo: 'Précédente {{when}}',
      previousJustNow: 'Précédente à l’instant',
      previousOn: 'Précédente le {{date}}',
      sync: 'Synchroniser',
      syncBusy: 'Synchronisation…',
    },
    title: 'Enable Banking Connect',
    allEntries: 'Toutes les transactions',
    settings: 'Paramètres de l’extension',
    auto: {
      every_one: 'Automatique toutes les heures',
      every_many: 'Automatique toutes les {{count}} heures',
      every_other: 'Automatique toutes les {{count}} heures',
      everyNext_one: 'Automatique toutes les heures · prochaine {{next}}',
      everyNext_many: 'Automatique toutes les {{count}} heures · prochaine {{next}}',
      everyNext_other: 'Automatique toutes les {{count}} heures · prochaine {{next}}',
      off: 'Automatique désactivée',
      paused: 'Automatique en pause',
    },
    bank: {
      manage: 'Gérer {{bank}}',
      meta_one: '{{country}} · {{count}} compte',
      meta_many: '{{country}} · {{count}} de comptes',
      meta_other: '{{country}} · {{count}} comptes',
    },
    consent: {
      title: 'Consentement',
      expired: 'Consentement expiré',
      until: 'Jusqu’au {{date}}',
      untilSoon: 'Jusqu’au {{date}} · ensuite, plus rien n’est importé',
      ended: 'A pris fin le {{date}} · plus rien n’est importé',
      daysLeft_one: '{{count}} jour restant',
      daysLeft_many: '{{count}} de jours restants',
      daysLeft_other: '{{count}} jours restants',
      daysLeftOf_one: '{{count}} jour restant sur {{total}}',
      daysLeftOf_many: '{{count}} de jours restants sur {{total}}',
      daysLeftOf_other: '{{count}} jours restants sur {{total}}',
      expiredSince_one: 'Expiré depuis {{count}} jour',
      expiredSince_many: 'Expiré depuis {{count}} de jours',
      expiredSince_other: 'Expiré depuis {{count}} jours',
      renew: 'Renouveler',
    },
    account: {
      transactions_one: '{{number}} transaction',
      transactions_many: '{{number}} de transactions',
      transactions_other: '{{number}} transactions',
      justImported: '+{{number}} · importé à l’instant',
      sync: 'Synchroniser {{account}}',
      edit: 'Modifier {{account}}',
      unlinked: 'Aucun compte Wealthfolio · ses transactions ne sont pas importées',
      link: 'Lier',
      linkLabel: 'Lier {{account}} à un compte Wealthfolio',
    },
    tag: {
      untracked: 'Non suivi dans Dépenses',
      paused: 'En pause',
    },
    addBank: 'Ajouter une banque',
    empty: {
      title: 'Aucune banque connectée',
      first: 'Connectez une première banque pour importer ses transactions dans Wealthfolio.',
      again: 'Les transactions déjà importées restent dans Wealthfolio. Connectez une banque pour reprendre l’import.',
    },
    schedule: {
      title: 'Planification',
      autoSyncLabel: 'Synchroniser automatiquement',
      interval: 'Fréquence',
      hours_one: '{{count}} heure',
      hours_many: '{{count}} d’heures',
      hours_other: '{{count}} heures',
      hint: 'Seulement quand Wealthfolio est ouvert.',
      pausedNoBank: 'En pause : aucune banque connectée.',
      pausedExpired_one: 'En pause : consentement expiré.',
      pausedExpired_many: 'En pause : consentements expirés.',
      pausedExpired_other: 'En pause : consentements expirés.',
    },
    history: {
      title: 'Historique de synchronisation',
      empty: 'Aucune synchronisation pour l’instant.',
      more: 'Tout l’historique',
      less: 'Réduire',
      full_one: 'L’entrée la plus récente.',
      full_many: 'Les {{count}} entrées les plus récentes.',
      full_other: 'Les {{count}} entrées les plus récentes.',
    },
  },
  addBank: {
    title: 'Connecter une banque',
    subtitle:
      'Toute banque prise en charge par Enable Banking, dans 30 pays. Recommencez pour chaque banque que vous utilisez.',
    missingCredentials: 'Les identifiants Enable Banking manquent.',
    missingReturnAddress: 'L’adresse de retour Enable Banking manque.',
    openSettings: 'Ouvrir les paramètres',
    choose: 'Choisir une banque',
    country: 'Pays',
    search: 'Rechercher une banque…',
    list: 'Lister les banques',
    consentUpTo_one: 'consentement jusqu’à {{count}} jour',
    consentUpTo_many: 'consentement jusqu’à {{count}} de jours',
    consentUpTo_other: 'consentement jusqu’à {{count}} jours',
    consentDefault: 'consentement de 90 jours par défaut',
    consentHint:
      'L’addon demande à chaque banque le consentement le plus long qu’elle autorise, ou 90 jours si elle ne l’indique pas.',
    done: 'Terminé, aller à l’aperçu',
    link: {
      title: 'Liez vos comptes',
      hint: 'Choisissez le compte Wealthfolio qu’alimente chaque compte bancaire. Les nouveaux comptes sont créés comme comptes espèces, ceux que lit Dépenses.',
      label: 'Compte Wealthfolio',
      placeholder: 'Lier à un compte…',
      create: '+ Créer un compte espèces',
      unnamed:
        '{{bank}} ne donne pas de nom à certains de ses comptes : ils sont numérotés dans l’ordre où la banque les liste. Si vous ne savez pas lequel est lequel, laissez-en un non lié pour l’instant : ses transactions apparaissent dans Toutes les transactions, et vous pourrez le lier plus tard.',
    },
  },
  auth: {
    waiting: 'En attente de votre banque… Une fois l’accès autorisé, Wealthfolio vous ramène ici.',
    waitingWeb:
      'En attente de votre banque dans un autre onglet… Une fois l’accès autorisé, l’autre onglet vous demandera de revenir ici.',
    opening: 'Ouverture de votre banque dans un nouvel onglet…',
    opened: 'Votre banque s’est ouverte dans votre navigateur. Autorisez l’accès là-bas.',
    manual: 'Ouvrez ce lien dans votre navigateur et autorisez l’accès auprès de votre banque.',
    openAgain: 'Rouvrir ma banque',
    linkLabel: 'Lien d’autorisation bancaire',
    linkCopied: 'Lien copié',
    copyBlocked: 'La copie est bloquée ici : le lien est sélectionné, appuyez sur Cmd+C ou Ctrl+C',
    pasteHint:
      'Si vous n’êtes pas ramené ici, votre banque vous a envoyé vers votre page de redirection. Collez l’adresse complète qui s’y affiche.',
    keepTabHint:
      'Gardez cet onglet ouvert et autorisez l’accès auprès de votre banque dans les 10 minutes : la connexion se termine ici.',
    restartHint: 'Cette connexion n’a pas abouti. Rouvrez votre banque pour en lancer une nouvelle.',
    returnedLabel: 'Adresse vers laquelle la banque vous a renvoyé',
    connecting: 'Connexion…',
    finish: 'Terminer',
    declined:
      'Vous avez choisi de ne pas ouvrir votre banque. Pour vous connecter quand même, copiez le lien dans votre navigateur, puis collez l’adresse vers laquelle votre banque vous renvoie.',
    stopped: '{{reason}}. Vous pouvez encore coller l’adresse vers laquelle votre banque vous a renvoyé.',
    declinedRestart:
      'Vous avez choisi de ne pas ouvrir votre banque. Pour vous connecter quand même, rouvrez votre banque et confirmez.',
    stoppedRestart: '{{reason}}. Rouvrez votre banque pour lancer une nouvelle connexion.',
    stateMismatch: 'La réponse de la banque ne correspond pas à cette connexion',
    noAnswer: 'La banque n’a renvoyé aucune réponse',
    timedOut:
      'La connexion n’a pas abouti dans les 10 minutes, Wealthfolio a donc cessé d’attendre. Si votre banque vous a envoyé vers votre page de redirection, collez son adresse ci-dessous ; sinon, rouvrez votre banque.',
    timedOutRestart:
      'La connexion n’a pas abouti dans les 10 minutes, Wealthfolio a donc cessé d’attendre. Rouvrez votre banque pour lancer une nouvelle connexion.',
    hostStopped:
      'Wealthfolio n’a pas pu récupérer la réponse de votre banque. Vous pouvez encore coller l’adresse vers laquelle votre banque vous a renvoyé.',
    hostStoppedRestart:
      'Wealthfolio n’a pas pu récupérer la réponse de votre banque. Rouvrez votre banque pour lancer une nouvelle connexion.',
    browserFailed:
      'Wealthfolio n’a pas pu ouvrir votre banque. Copiez le lien dans votre navigateur, puis collez l’adresse vers laquelle votre banque vous renvoie.',
    refused: {
      accessDenied:
        'L’accès a été refusé auprès de votre banque, aucun compte n’a donc été connecté. Rouvrez votre banque lorsque vous souhaitez autoriser l’accès.',
      unavailable:
        'Votre banque ou Enable Banking n’a pas répondu à la connexion, rien n’a donc été connecté. Réessayez plus tard.',
      invalidRequest:
        'Votre banque a refusé la demande de connexion, rien n’a donc été connecté. Rouvrez votre banque ; si elle refuse encore, réessayez plus tard.',
      invalidRequestSandbox:
        'La banque Sandbox a refusé la demande de connexion. Mock ASPSP le fait quand aucun compte de test n’a été ajouté : ajoutez-en un avant d’autoriser l’accès, puis rouvrez votre banque.',
      other:
        'Enable Banking ou votre banque a interrompu la connexion, rien n’a donc été connecté. Rouvrez votre banque ; si elle s’interrompt encore, réessayez plus tard.',
    },
    details: 'Détails',
    unknownState: 'État d’autorisation inconnu ; relancez la connexion',
    answerRejected:
      'Enable Banking n’a pas accepté la réponse de {{bank}} : elle a déjà servi ou a expiré. Rouvrez la banque pour relancer la connexion.',
    notSaved:
      'Wealthfolio n’a pas pu enregistrer {{bank}} : rien n’a été connecté. Rouvrez la banque pour relancer la connexion.',
    noAnswerInAddress:
      'Cette adresse ne contient aucune réponse de la banque. Collez l’adresse complète de la page sur laquelle vous êtes revenu.',
    connected: '{{bank}} est connectée. Liez ses comptes ci-dessous.',
  },
  editAccount: {
    title: 'Modifier le compte {{name}}',
    scope: '{{currency}} · ces réglages ne s’appliquent qu’à ce compte, dès la prochaine synchronisation',
    feeds: 'Alimente ce compte Wealthfolio',
    createCash: 'Créer un nouveau compte espèces…',
    spendingOn: 'Le suivi des dépenses est activé pour ce compte.',
    importFrom: 'Importer les transactions comptabilisées à partir du',
    importFromHint:
      'Laissez vide pour importer tout ce que renvoie la banque. Renseignez-le quand le compte contient déjà des transactions plus anciennes importées autrement, par exemple depuis un CSV, pour ne pas les importer deux fois.',
    importFromSuggested_one:
      '{{account}} contient déjà {{count}} transaction importée autrement, datée du {{date}}. La date proposée est le lendemain, pour éviter les doublons.',
    importFromSuggested_many:
      '{{account}} contient déjà {{count}} de transactions importées autrement, la dernière datée du {{date}}. La date proposée est le lendemain, pour éviter les doublons.',
    importFromSuggested_other:
      '{{account}} contient déjà {{count}} transactions importées autrement, la dernière datée du {{date}}. La date proposée est le lendemain, pour éviter les doublons.',
    historyHint:
      'Chaque synchronisation remonte aussi loin que la banque le permet. Changer le compte lié n’agit que sur les prochains imports : les transactions déjà importées restent où elles sont.',
    bank: 'Banque',
    sharedWith_one: 'partagée avec {{count}} autre compte',
    sharedWith_many: 'partagée avec {{count}} d’autres comptes',
    sharedWith_other: 'partagée avec {{count}} autres comptes',
    manage: 'Gérer {{bank}}…',
    cancel: 'Annuler',
    save: 'Enregistrer les modifications',
  },
  manageBank: {
    label: 'Gérer la banque',
    appliesTo_one: 'Connexion bancaire · s’applique à {{count}} compte ci-dessous',
    appliesTo_many: 'Connexion bancaire · s’applique aux {{count}} de comptes ci-dessous',
    appliesTo_other: 'Connexion bancaire · s’applique aux {{count}} comptes ci-dessous',
    status: 'Statut',
    active: 'Actif',
    endingSoon: 'Bientôt échu',
    expired: 'Expiré',
    consentEnds: 'Fin du consentement',
    daysLeft: 'Jours restants',
    lastSync: 'Dernière synchronisation',
    renew: 'Renouveler le consentement',
    color: 'Couleur de la banque',
    colors: {
      olive: 'Olive',
      blue: 'Bleu',
      brown: 'Brun',
      red: 'Rouge',
      purple: 'Violet',
      gray: 'Gris',
    },
    accounts: 'Comptes dans cette banque',
    removeTitle: 'Supprimer cette banque',
    removeEffect_one: 'Clôture le consentement auprès de la banque, arrête la synchronisation et oublie la connexion.',
    removeEffect_many:
      'Clôture le consentement auprès de la banque, arrête la synchronisation de tous ses comptes et oublie la connexion.',
    removeEffect_other:
      'Clôture le consentement auprès de la banque, arrête la synchronisation de tous ses comptes et oublie la connexion.',
    removeKept_one: '{{count}} transaction importée reste dans Wealthfolio.',
    removeKept_many: 'Les {{count}} de transactions importées restent dans Wealthfolio.',
    removeKept_other: 'Les {{count}} transactions importées restent dans Wealthfolio.',
    removeLater: 'Vous pourrez reconnecter la banque plus tard.',
    confirmRemove: 'Oui, supprimer {{bank}}',
    revokeFailed: 'Le consentement auprès de {{bank}} n’a pas pu être clôturé. Révoquez-le depuis votre banque.',
    renewedElsewhere:
      'Le consentement pour {{bank}} a été renouvelé dans un autre onglet, donc rien n’a été supprimé. Vérifiez le nouveau consentement, puis supprimez de nouveau la banque si vous le souhaitez toujours.',
    keep: 'La garder',
    remove: 'Supprimer {{bank}}…',
    close: 'Fermer',
  },
  changedElsewhere: {
    renewed:
      'Le consentement pour {{bank}} a été renouvelé dans un autre onglet, donc rien n’a été modifié : vérifiez le nouveau consentement, puis refaites votre modification si vous le souhaitez toujours.',
    removed: 'La banque {{bank}} a été supprimée dans un autre onglet, donc rien n’a été modifié.',
    accountGone:
      'Le compte {{account}} ne fait pas partie du consentement renouvelé pour {{bank}}, donc rien n’a été modifié.',
    createdUnlinked:
      'Le compte {{account}} a été créé dans Wealthfolio mais pas lié, car la banque {{bank}} a changé dans un autre onglet.',
    afterSave:
      'La banque {{bank}} a changé dans un autre onglet juste après l’enregistrement de votre modification : vérifiez qu’elle s’applique toujours.',
  },
  rewrite: {
    title: 'Réécriture des descriptions',
    subtitle:
      'Rechercher et remplacer dans le texte de chaque transaction avant son import. Les règles s’appliquent de haut en bas.',
    rules_one: '{{count}} règle',
    rules_many: '{{count}} de règles',
    rules_other: '{{count}} règles',
    patternLabel: 'Motif de la règle {{n}}',
    patternPlaceholder: 'Texte à trouver',
    replacementLabel: 'Remplacement de la règle {{n}}',
    replacementPlaceholder: 'Remplacer par (vide pour supprimer)',
    removeLabel: 'Supprimer la règle {{n}}',
    invalid: 'Motif non valide, cette règle est ignorée.',
    empty: 'Aucune règle. Les imports gardent le texte de la banque tel quel.',
    add: '+ Ajouter une règle',
    syntax: 'Expressions régulières, sans distinction de casse. Utilisez $1 pour garder une partie capturée.',
    preview: 'Aperçu',
    unchanged: 'inchangé',
    scope:
      'S’applique aux nouveaux imports uniquement. Les transactions déjà dans Wealthfolio gardent leur texte, et le texte d’origine de la banque reste consultable dans les détails.',
    save: 'Enregistrer les règles',
  },
  entries: {
    title: 'Transactions',
    subtitle:
      'Tout ce que renvoient vos banques, à côté de ce qui est déjà dans Wealthfolio. Ouvrez une ligne pour voir les données brutes, pour le débogage.',
    copied: 'Copié',
    copyBlocked: 'La copie est bloquée ici ; sélectionnez plutôt le texte',
    copyVisible: 'Copier l’affichage en JSON',
    reload: 'Recharger depuis les banques',
    statusLabel: 'Statut',
    all: 'Toutes',
    imported: 'Importées',
    notImported: 'Non importées',
    search: 'Rechercher une description ou une référence bancaire…',
    account: 'Compte',
    allAccounts: 'Tous les comptes',
    period: 'Période',
    last30: '30 derniers jours',
    last90: '90 derniers jours',
    last365: '365 derniers jours',
    loadingEntries: 'Chargement des transactions de vos banques…',
    empty: 'Aucune transaction.',
    hide: 'Masquer',
    details: 'Détails',
    raw: 'De la banque (brut)',
    inWealthfolio: 'Dans Wealthfolio',
    notImportedYet: 'Pas encore importée',
    copyRaw: 'Copier le JSON brut',
    openActivities: 'Ouvrir les activités',
    importEntry: 'Importer cette transaction',
    linkFirst: 'Liez d’abord ce compte bancaire à un compte Wealthfolio',
    beforeStart:
      'Cette transaction est antérieure à la date de début du compte ({{date}}), elle n’est donc pas importée.',
    entryImported: 'Transaction importée',
    alreadyImported: 'Déjà dans Wealthfolio',
    type: {
      deposit: 'Dépôt',
      withdrawal: 'Retrait',
    },
    field: {
      activityType: 'Type d’activité',
      amount: 'Montant',
      date: 'Date',
      account: 'Compte',
      sourceRecordId: 'Identifiant source',
      activityId: 'Identifiant de l’activité',
      importRun: 'Import',
      status: 'Statut',
      wouldBe: 'Serait',
    },
  },
  settings: {
    title: 'Paramètres',
    subtitle: 'Vos identifiants Enable Banking, l’adresse de retour et la réécriture des descriptions.',
    credentials: 'Identifiants Enable Banking',
    appId: 'Identifiant de l’application',
    privateKey: 'Clé privée',
    chooseFile: 'Choisir un fichier .pem…',
    keyPlaceholder: 'Choisissez le fichier .pem fourni par Enable Banking, ou collez son contenu ici',
    keyValid: 'La clé est valide.',
    keyConverted: 'La clé est valide, convertie depuis le format RSA.',
    save: 'Enregistrer les identifiants',
    saved: 'Application vérifiée et identifiants enregistrés',
    check: 'Vérifier maintenant',
    checkAgain: 'Vérifier à nouveau',
    checking: 'Vérification…',
    keySaved: 'Une clé privée est enregistrée. Laissez ce champ vide pour la conserver.',
    idFromFile: 'Identifiant de l’application repris du nom du fichier.',
    appIdInvalid:
      'Cela ne ressemble pas à un identifiant d’application, comme {{example}}. Vérifiez qu’il ne manque aucun caractère et qu’il n’y en a pas en trop, ou choisissez le fichier .pem, qui porte son nom.',
    status: {
      empty: 'Aucun identifiant enregistré pour l’instant.',
      unchecked: 'Enregistrés, pas encore vérifiés.',
      checked: 'Connecté à l’application {{name}} ({{environment}}), vérifiée le {{date}}.',
    },
    environment: {
      production: 'Production',
      sandbox: 'Sandbox',
    },
    inactive: 'Enable Banking indique que cette application est inactive.',
    redirectNotDeclared:
      'Votre adresse de retour enregistrée ne fait pas partie des URL de redirection déclarées sur cette application lors de la dernière vérification. Enable Banking refuse de vous renvoyer vers une adresse qu’il ne connaît pas : déclarez-la sur l’application.',
    checkError: {
      refused:
        'Enable Banking a refusé cet identifiant d’application et cette clé : ils ne vont pas ensemble, par exemple un identifiant de production avec une clé Sandbox ou l’inverse, ou la clé a été régénérée. Utilisez le fichier .pem qui porte le nom de l’identifiant de l’application.',
      unknownApplication:
        'Enable Banking ne connaît pas cet identifiant d’application. Vérifiez qu’il a été copié en entier, sans caractère manquant ni en trop, ou utilisez l’identifiant qui figure dans le nom du fichier .pem.',
      keyUnusable: 'Cette clé n’a pas pu servir à signer la requête. Choisissez de nouveau le fichier .pem.',
      other: 'Enable Banking a refusé la vérification ({{status}}) : {{detail}}',
    },
    keyError: {
      empty: 'La clé privée est vide.',
      certificate:
        'Ceci est un certificat, pas la clé privée. Utilisez le fichier .pem téléchargé lors de l’enregistrement de l’application.',
      encrypted:
        'Cette clé est chiffrée par une phrase secrète. Retirez d’abord la phrase secrète, puis utilisez-la ici.',
      notPem: 'Ceci n’est pas une clé privée PEM. Elle doit commencer par « -----BEGIN PRIVATE KEY----- ».',
    },
    vaultHint:
      'La clé est gardée dans le coffre à secrets de Wealthfolio et n’est plus jamais affichée. Le fichier est lu dans votre navigateur et seul son contenu est enregistré.',
    controlPanel: {
      open: 'Ouvrir le panneau de contrôle d’Enable Banking',
      manual: 'Wealthfolio ne peut pas l’ouvrir d’ici. Copiez cette adresse dans votre navigateur :',
      label: 'Adresse du panneau de contrôle d’Enable Banking',
    },
    returnAddress: {
      title: 'Adresse de retour',
      label: 'URL de redirection déclarée chez Enable Banking',
      placeholder: 'par ex. {{example}}',
      hostWeb: 'L’adresse à déclarer chez Enable Banking pour ce Wealthfolio :',
      hostDesktop:
        'Saisissez l’adresse HTTPS de votre page de retour. Dans l’application de bureau, cette page transmet la réponse de la banque à :',
      hostLabel: 'Adresse attendue par Wealthfolio',
      use: 'Utiliser cette adresse',
      differs:
        'L’adresse enregistrée est différente : votre banque s’ouvre donc dans un nouvel onglet et revient à cette adresse. Pour revenir automatiquement dans cet onglet, déclarez l’adresse ci-dessus chez Enable Banking (vous pouvez aussi garder l’autre), puis enregistrez-la ici.',
      save: 'Enregistrer l’adresse',
      saved: 'Adresse de retour enregistrée',
      hint: 'Enable Banking la compare caractère par caractère, barre oblique finale comprise.',
      copied: 'Adresse copiée',
      copyBlocked: 'La copie est bloquée ici : l’adresse est sélectionnée, appuyez sur Cmd+C ou Ctrl+C',
      error: {
        desktop:
          'C’est l’adresse à laquelle votre page de retour transmet la réponse, pas celle où Enable Banking vous renvoie. Enable Banking n’accepte que des adresses https:// : saisissez l’adresse de votre page de retour.',
        invalid: 'Saisissez une adresse complète commençant par https://, sans espace.',
      },
    },
  },
} satisfies AddonTranslationBundle;
