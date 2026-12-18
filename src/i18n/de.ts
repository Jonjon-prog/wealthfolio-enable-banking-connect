import type { AddonTranslationBundle } from '@wealthfolio/addon-sdk';

// German. Words follow Wealthfolio's German interface (apps/frontend/src/i18n/locales/de).
export const de = {
  common: {
    copy: 'Kopieren',
    backToOverview: 'Zurück zur Übersicht',
    loading: 'Wird geladen…',
    toLink: 'Zu verknüpfen',
    notImported: 'Nicht importiert',
    dontImport: 'Nicht importieren',
    feeds: 'speist {{account}}',
    feedsUnnamed: 'speist ein Wealthfolio-Konto',
    syncThisAccount: 'Dieses Konto synchronisieren',
    editAccount: 'Konto bearbeiten',
    currencyAssumed: '{{currency}} (angenommen, die Bank sendet keine Währung)',
    unnamedAccount: 'Unbenanntes Konto',
    unnamedAccountNumbered: 'Unbenanntes Konto {{number}}',
    accountWithCurrency: '{{account}} · {{currency}}',
    twoSentences: '{{first}} {{next}}',
  },
  time: {
    never: 'nie',
    justNow: 'gerade eben',
    on: 'am {{date}}',
  },
  spending: {
    disabled: 'Ausgaben sind deaktiviert: Aktivieren Sie sie unter Einstellungen → Ausgaben-Tracker.',
    untracked:
      'Dieses Konto wird in Ausgaben nicht erfasst, daher erscheinen seine Transaktionen unter Investitionen. Aktivieren Sie es unter Einstellungen → Ausgaben-Tracker.',
    open: 'Ausgaben-Tracker öffnen',
  },
  sync: {
    imported_one: '{{count}} neue Transaktion importiert',
    imported_other: '{{count}} neue Transaktionen importiert',
    errors: '{{errors}}',
  },
  log: {
    manualSync: 'Manuelle Synchronisierung',
    manualSyncFailed: 'Manuelle Synchronisierung fehlgeschlagen',
    autoSync: 'Automatische Synchronisierung',
    autoSyncFailed: 'Automatische Synchronisierung fehlgeschlagen',
    bankConnected: 'Bank verbunden',
    bankRemoved: 'Bank entfernt',
    signInFailed: 'Bankanmeldung fehlgeschlagen',
    counts: 'Neu: {{imported}}, bereits in Wealthfolio: {{duplicates}}',
    countsLimited:
      'Neu: {{imported}}, bereits in Wealthfolio: {{duplicates}}. Die Bank begrenzt, wie weit sie zurückreicht, daher wurden die ältesten Transaktionen nicht abgerufen.',
    previousConsentOpen: '{{bank}}; vorherige Einwilligung nicht beendet: {{error}}',
    consentOpen: '{{bank}}; Einwilligung nicht beendet: {{error}}',
    byBank: '{{banks}}',
    bankNotSynced_one: '{{bank}}: {{accounts}} nicht synchronisiert.',
    bankNotSynced_other: '{{bank}}: {{accounts}} nicht synchronisiert.',
    bankNoneSynced: '{{bank}}: kein Konto synchronisiert.',
    bankNew_one: '{{bank}}: {{count}} neu.',
    bankNew_other: '{{bank}}: {{count}} neu.',
    accountNew_one: '{{account}}: {{count}} neu.',
    accountNew_other: '{{account}}: {{count}} neu.',
    credentialsRefused: 'Enable Banking hat die Zugangsdaten der Anwendung abgelehnt.',
    hostNotApproved:
      'Wealthfolio hat die Anfragen blockiert: api.enablebanking.com ist für dieses Add-on nicht freigegeben.',
    unreachable:
      'Nicht erreichbar: Enable Banking konnte nicht erreicht werden oder Wealthfolio hat die Anfrage abgelehnt.',
  },
  errors: {
    api: 'Enable Banking hat mit Fehler {{status}} geantwortet. Details: {{detail}}',
    apiExplained: '{{explanation}} Details: Fehler {{status}}, {{detail}}',
    apiNoDetail: 'Enable Banking hat mit Fehler {{status}} geantwortet.',
    apiExplainedNoDetail: '{{explanation}} Details: Fehler {{status}}.',
    apiProblem: {
      credentials: '{{problem}} Prüfen Sie die gespeicherten Zugangsdaten in den Einstellungen des Add-ons.',
      bank: 'Die Bank hat Enable Banking nicht geantwortet oder die Anfrage abgelehnt. Versuchen Sie es später erneut.',
      bankAccount:
        'Die Bank hat Enable Banking nicht geantwortet oder die Anfrage abgelehnt. Vielleicht ist sie vorübergehend nicht erreichbar, oder ihre Einwilligung wurde durch eine andere Verbindung zur selben Bank ersetzt. Versuchen Sie es später erneut; wenn der Fehler bleibt, erneuern Sie die Einwilligung dieser Bank.',
      session:
        'Die Einwilligung dieser Bank ist abgelaufen, wurde widerrufen oder besteht bei Enable Banking nicht mehr. Erneuern Sie die Einwilligung dieser Bank.',
      sessionOfABank:
        'Die Einwilligung einer Ihrer Banken ist abgelaufen, wurde widerrufen oder besteht bei Enable Banking nicht mehr. Prüfen Sie Ihre Banken und erneuern Sie die Einwilligung derjenigen, die nicht mehr funktionieren.',
      rateLimit:
        'Es wurden zu viele Anfragen an Enable Banking oder an die Bank gesendet. Versuchen Sie es später erneut.',
      unavailable: 'Enable Banking ist derzeit nicht verfügbar. Versuchen Sie es später erneut.',
    },
    syncFailed_one: '{{count}} Konto konnte nicht synchronisiert werden: {{accounts}}. {{problem}}',
    syncFailed_other: '{{count}} Konten konnten nicht synchronisiert werden: {{accounts}}. {{problem}}',
    bankAccounts: '{{bank}} ({{accounts}})',
    tooManyPages:
      'Die Bank hat mehr als {{pages}} Seiten Transaktionen gesendet, mehr als das Add-on auf einmal liest.',
    consentExpired: 'Die Bankeinwilligung für {{bank}} ist am {{date}} abgelaufen; verbinden Sie die Bank erneut',
    notConfigured: 'Die Enable-Banking-Zugangsdaten sind nicht eingerichtet',
    unreachable:
      'Enable Banking ist nicht erreichbar oder Wealthfolio hat die Anfrage abgelehnt. Prüfen Sie Ihre Verbindung und ob api.enablebanking.com angehakt ist: Öffnen Sie in den Wealthfolio-Einstellungen Erweiterungen, wählen Sie Enable Banking Connect, dann Berechtigungen anzeigen.',
    forBank: '{{bank}}: {{error}}',
  },
  hostApproval: {
    blocked:
      'Wealthfolio blockiert die Anfragen an Enable Banking, weil {{host}} für dieses Add-on nicht freigegeben ist. Öffnen Sie in den Wealthfolio-Einstellungen Erweiterungen, wählen Sie Enable Banking Connect, dann Berechtigungen anzeigen, und setzen Sie das Häkchen bei {{host}}.',
    blockedSignIn:
      'Wealthfolio kann die Anmeldeseite Ihrer Bank nicht öffnen, weil {{host}} für dieses Add-on nicht freigegeben ist. Öffnen Sie in den Wealthfolio-Einstellungen Erweiterungen, wählen Sie Enable Banking Connect, dann Berechtigungen anzeigen, und setzen Sie das Häkchen bei {{host}}.',
    request:
      'Wealthfolio hat diese Anfrage blockiert, weil {{host}} für dieses Add-on nicht freigegeben ist. Öffnen Sie in den Wealthfolio-Einstellungen Erweiterungen, wählen Sie Enable Banking Connect, dann Berechtigungen anzeigen, setzen Sie das Häkchen bei {{host}} und versuchen Sie es erneut.',
    page: 'Wealthfolio hat diese Seite blockiert, weil {{host}} für dieses Add-on nicht freigegeben ist. Öffnen Sie in den Wealthfolio-Einstellungen Erweiterungen, wählen Sie Enable Banking Connect, dann Berechtigungen anzeigen, setzen Sie das Häkchen bei {{host}} und öffnen Sie die Seite erneut.',
    sandboxPage:
      'Wealthfolio hat diese Seite blockiert, weil {{host}} für dieses Add-on nicht freigegeben ist. Dieser Host wird nur für eine Sandbox-Anwendung gebraucht. Öffnen Sie in den Wealthfolio-Einstellungen Erweiterungen, wählen Sie Enable Banking Connect, dann Berechtigungen anzeigen, setzen Sie das Häkchen bei {{host}} und öffnen Sie die Seite erneut.',
  },
  overview: {
    band: {
      upToDate: 'Alles auf dem neuesten Stand',
      points_one: '{{count}} Punkt braucht Aufmerksamkeit',
      points_other: '{{count}} Punkte brauchen Aufmerksamkeit',
      syncing: 'Wird synchronisiert',
      noBank: 'Keine Bank verbunden',
      nothingToSync: 'Nichts zu synchronisieren.',
      syncedAgo: 'Synchronisiert {{when}}',
      syncedJustNow: 'Gerade eben synchronisiert',
      syncedOn: 'Synchronisiert am {{date}}',
      neverSynced: 'Noch nicht synchronisiert',
      previousAgo: 'Letzte Synchronisierung {{when}}',
      previousJustNow: 'Letzte Synchronisierung gerade eben',
      previousOn: 'Letzte Synchronisierung am {{date}}',
      sync: 'Synchronisieren',
      syncBusy: 'Wird synchronisiert…',
    },
    title: 'Enable Banking Connect',
    allEntries: 'Alle Transaktionen',
    settings: 'Add-on-Einstellungen',
    auto: {
      every_one: 'Automatisch stündlich',
      every_other: 'Automatisch alle {{count}} Stunden',
      everyNext_one: 'Automatisch stündlich · nächste {{next}}',
      everyNext_other: 'Automatisch alle {{count}} Stunden · nächste {{next}}',
      off: 'Automatisch aus',
      paused: 'Automatisch pausiert',
    },
    bank: {
      manage: '{{bank}} verwalten',
      meta_one: '{{country}} · {{count}} Konto',
      meta_other: '{{country}} · {{count}} Konten',
      metaOf_one: '{{country}} · {{count}} von {{total}} Konten',
      metaOf_other: '{{country}} · {{count}} von {{total}} Konten',
    },
    consent: {
      title: 'Einwilligung',
      expired: 'Einwilligung abgelaufen',
      until: 'Bis {{date}}',
      untilSoon: 'Bis {{date}} · danach wird nichts mehr importiert',
      ended: 'Am {{date}} abgelaufen · es wird nichts mehr importiert',
      daysLeft_one: 'noch {{count}} Tag',
      daysLeft_other: 'noch {{count}} Tage',
      daysLeftOf_one: 'noch {{count}} von {{total}} Tagen',
      daysLeftOf_other: 'noch {{count}} von {{total}} Tagen',
      expiredSince_one: 'Seit {{count}} Tag abgelaufen',
      expiredSince_other: 'Seit {{count}} Tagen abgelaufen',
      renew: 'Erneuern',
      failed: 'Einwilligung abgelaufen oder widerrufen',
      failedNote: 'Bis zur Erneuerung wird nichts importiert.',
    },
    account: {
      transactions_one: '{{number}} Transaktion',
      transactions_other: '{{number}} Transaktionen',
      justImported: '+{{number}} · gerade importiert',
      sync: '{{account}} synchronisieren',
      openSpending: 'Ausgaben-Tracker von Wealthfolio öffnen, für {{account}}',
      edit: '{{account}} bearbeiten',
      unlinked: 'Kein Wealthfolio-Konto · seine Transaktionen werden nicht importiert',
      link: 'Verknüpfen',
      linkLabel: '{{account}} mit einem Wealthfolio-Konto verknüpfen',
    },
    tag: {
      untracked: 'Nicht in Ausgaben erfasst',
      paused: 'Pausiert',
    },
    addBank: 'Bank hinzufügen',
    empty: {
      title: 'Keine Bank verbunden',
      first: 'Verbinden Sie eine erste Bank, um ihre Transaktionen in Wealthfolio zu importieren.',
      again:
        'Bereits importierte Transaktionen bleiben in Wealthfolio. Verbinden Sie eine Bank, um den Import fortzusetzen.',
    },
    schedule: {
      title: 'Synchronisierungsplan',
      autoSyncLabel: 'Automatisch synchronisieren',
      interval: 'Häufigkeit',
      hours_one: '{{count}} Stunde',
      hours_other: '{{count}} Stunden',
      hint: 'Nur solange Wealthfolio geöffnet ist.',
      pausedNoBank: 'Pausiert: keine Bank verbunden.',
      pausedNoCredentials: 'Pausiert: Enable-Banking-Zugangsdaten fehlen.',
      pausedHostNotApproved: 'Pausiert: api.enablebanking.com nicht freigegeben.',
      pausedExpired_one: 'Pausiert: Einwilligung abgelaufen.',
      pausedExpired_other: 'Pausiert: Einwilligungen abgelaufen.',
    },
    failure: {
      title_one: '{{count}} Konto konnte nicht synchronisiert werden: {{accounts}}.',
      title_other: '{{count}} Konten konnten nicht synchronisiert werden: {{accounts}}.',
      sentence: {
        bank: 'Die Bank hat nicht geantwortet oder die Anfrage abgelehnt.',
        consent: 'Die Einwilligung ist abgelaufen oder wurde bei der Bank widerrufen.',
        rateLimit: 'Die Bank hat zu viele Anfragen erhalten. Versuchen Sie es später erneut.',
        unavailable: 'Enable Banking ist derzeit nicht verfügbar.',
        period: 'Die Bank lehnt den angefragten Verlaufszeitraum ab, selbst ihren Standardzeitraum.',
        other: 'Ein unerwarteter Fehler hat die Synchronisierung unterbrochen.',
      },
      line: {
        bank: 'Nicht synchronisiert: Die Bank hat nicht geantwortet',
        consent: 'Nicht synchronisiert: Einwilligung abgelaufen oder widerrufen',
        rateLimit: 'Nicht synchronisiert: zu viele Anfragen',
        unavailable: 'Nicht synchronisiert: Enable Banking nicht verfügbar',
        period: 'Nicht synchronisiert: Zeitraum von der Bank abgelehnt',
        other: 'Nicht synchronisiert: unerwarteter Fehler',
      },
      credentials: {
        title: 'Enable Banking lehnt Ihre Zugangsdaten ab',
        sentence:
          'Die Anwendungs-ID oder der private Schlüssel wird nicht mehr akzeptiert. Keine Bank kann synchronisiert werden.',
      },
      hostNotApproved: {
        title: 'Wealthfolio blockiert die Anfragen an Enable Banking',
        sentence:
          'Setzen Sie das Häkchen bei api.enablebanking.com: Öffnen Sie Erweiterungen, wählen Sie Enable Banking Connect, dann Berechtigungen anzeigen. Keine Bank kann synchronisiert werden.',
      },
      unreachableApproved: {
        title: 'Enable Banking ist nicht erreichbar',
        sentence: 'Prüfen Sie Ihre Verbindung.',
      },
      unreachable: {
        title: 'Enable Banking ist nicht erreichbar oder Wealthfolio hat die Anfrage abgelehnt.',
        sentence:
          'Prüfen Sie Ihre Verbindung und ob api.enablebanking.com angehakt ist: Öffnen Sie Erweiterungen, wählen Sie Enable Banking Connect, dann Berechtigungen anzeigen.',
      },
      noCredentials: {
        title: 'Enable-Banking-Zugangsdaten fehlen',
        sentence:
          'Speichern Sie die Anwendungs-ID und den privaten Schlüssel in den Einstellungen. Keine Bank kann synchronisiert werden.',
      },
      retryIn: 'Automatischer neuer Versuch {{when}}.',
      retrySoon: 'Automatischer neuer Versuch in Kürze.',
      others_one: '{{count}} weiteres Konto konnte nicht synchronisiert werden: Seine Zeile sagt, warum.',
      others_other: '{{count}} weitere Konten konnten nicht synchronisiert werden: Ihre Zeilen sagen, warum.',
      apiAnswer: 'Fehler {{status}}, {{text}}',
      apiStatus: 'Fehler {{status}}',
      details: 'Details',
      retry: 'Erneut versuchen',
      openAddons: 'Erweiterungen öffnen',
    },
    history: {
      title: 'Synchronisierungsverlauf',
      empty: 'Noch keine Synchronisierung.',
      more: 'Gesamter Verlauf',
      less: 'Weniger anzeigen',
      full_one: 'Nur der neueste wird aufbewahrt.',
      full_other: 'Nur die {{count}} neuesten werden aufbewahrt.',
    },
  },
  addBank: {
    title: 'Bank verbinden',
    subtitle:
      'Jede Bank, die Enable Banking unterstützt, in 30 Ländern. Wiederholen Sie dies für jede Bank, die Sie nutzen.',
    missingCredentials: 'Die Enable-Banking-Zugangsdaten fehlen.',
    missingReturnAddress: 'Die Enable-Banking-Rücksprungadresse fehlt.',
    openSettings: 'Einstellungen öffnen',
    choose: 'Bank auswählen',
    country: 'Land',
    search: 'Bank suchen…',
    list: 'Banken anzeigen',
    consentUpTo_one: 'Einwilligung bis zu {{count}} Tag',
    consentUpTo_other: 'Einwilligung bis zu {{count}} Tage',
    consentDefault: 'Einwilligung standardmäßig 90 Tage',
    consentHint:
      'Das Add-on fragt bei jeder Bank die längste Einwilligung an, die sie erlaubt, oder 90 Tage, wenn die Bank keine Angabe macht.',
    done: 'Fertig, zur Übersicht',
    link: {
      title: 'Konten verknüpfen',
      hint: 'Wählen Sie das Wealthfolio-Konto, das jedes Bankkonto speist. Neue Konten werden als Bargeldkonten angelegt, die Ausgaben auswertet.',
      label: 'Wealthfolio-Konto',
      placeholder: 'Mit Konto verknüpfen…',
      create: '+ Bargeldkonto anlegen',
      unnamed:
        '{{bank}} gibt einigen seiner Konten keinen Namen, daher werden sie in der Reihenfolge nummeriert, in der die Bank sie auflistet. Wenn Sie sie nicht unterscheiden können, lassen Sie eines vorerst unverknüpft: Seine Transaktionen erscheinen unter Alle Transaktionen, und Sie können es später verknüpfen.',
    },
  },
  auth: {
    waiting: 'Warten auf Ihre Bank… Sobald Sie dort zustimmen, bringt Wealthfolio Sie hierher zurück.',
    waitingWeb:
      'Warten auf Ihre Bank in einem anderen Tab… Sobald Sie dort zustimmen, bittet Sie der andere Tab, hierher zurückzukehren.',
    opening: 'Ihre Bank wird in einem neuen Tab geöffnet…',
    opened: 'Ihre Bank wurde im Browser geöffnet. Erteilen Sie dort den Zugriff.',
    manual: 'Öffnen Sie diesen Link im Browser und erteilen Sie den Zugriff bei Ihrer Bank.',
    openAgain: 'Meine Bank erneut öffnen',
    linkLabel: 'Autorisierungslink der Bank',
    linkCopied: 'Link kopiert',
    copyBlocked: 'Kopieren ist hier blockiert: Der Link ist markiert, drücken Sie Cmd+C oder Strg+C',
    pasteHint:
      'Wenn Sie nicht hierher zurückgeleitet werden, hat Ihre Bank Sie zu Ihrer Weiterleitungsseite geschickt. Fügen Sie die dort angezeigte vollständige Adresse ein.',
    keepTabHint:
      'Lassen Sie diesen Tab geöffnet und autorisieren Sie den Zugriff bei Ihrer Bank innerhalb von 10 Minuten: Die Verbindung wird hier abgeschlossen.',
    restartHint: 'Diese Anmeldung wurde nicht abgeschlossen. Öffnen Sie Ihre Bank erneut, um eine neue zu starten.',
    returnedLabel: 'Adresse, zu der die Bank zurückgeleitet hat',
    connecting: 'Verbindung wird hergestellt…',
    finish: 'Abschließen',
    declined:
      'Sie haben entschieden, Ihre Bank nicht zu öffnen. Um trotzdem zu verbinden, kopieren Sie den Link in Ihren Browser und fügen Sie dann die Adresse ein, zu der Ihre Bank zurückleitet.',
    stopped: '{{reason}}. Sie können weiterhin die Adresse einfügen, zu der Ihre Bank zurückgeleitet hat.',
    declinedRestart:
      'Sie haben entschieden, Ihre Bank nicht zu öffnen. Um trotzdem zu verbinden, öffnen Sie Ihre Bank erneut und bestätigen Sie.',
    stoppedRestart: '{{reason}}. Öffnen Sie Ihre Bank erneut, um eine neue Anmeldung zu starten.',
    stateMismatch: 'Die Antwort der Bank passt nicht zu dieser Anmeldung',
    noAnswer: 'Die Bank hat keine Antwort zurückgesendet',
    timedOut:
      'Die Anmeldung wurde nicht innerhalb von 10 Minuten abgeschlossen, daher wartet Wealthfolio nicht mehr. Wenn Ihre Bank Sie zu Ihrer Weiterleitungsseite geschickt hat, fügen Sie deren Adresse unten ein; andernfalls öffnen Sie Ihre Bank erneut.',
    timedOutRestart:
      'Die Anmeldung wurde nicht innerhalb von 10 Minuten abgeschlossen, daher wartet Wealthfolio nicht mehr. Öffnen Sie Ihre Bank erneut, um eine neue Anmeldung zu starten.',
    hostStopped:
      'Wealthfolio konnte die Antwort Ihrer Bank nicht zurückholen. Sie können weiterhin die Adresse einfügen, zu der Ihre Bank zurückgeleitet hat.',
    hostStoppedRestart:
      'Wealthfolio konnte die Antwort Ihrer Bank nicht zurückholen. Öffnen Sie Ihre Bank erneut, um eine neue Anmeldung zu starten.',
    browserFailed:
      'Wealthfolio konnte Ihre Bank nicht öffnen. Kopieren Sie den Link in Ihren Browser und fügen Sie dann die Adresse ein, zu der Ihre Bank zurückleitet.',
    refused: {
      accessDenied:
        'Der Zugriff wurde bei Ihrer Bank abgelehnt, daher wurde kein Konto verbunden. Öffnen Sie Ihre Bank erneut, sobald Sie zustimmen möchten.',
      unavailable:
        'Ihre Bank oder Enable Banking hat auf die Anmeldung nicht geantwortet, daher wurde nichts verbunden. Versuchen Sie es später erneut.',
      invalidRequest:
        'Ihre Bank hat die Anmeldeanfrage abgelehnt, daher wurde nichts verbunden. Öffnen Sie Ihre Bank erneut; wenn sie wieder ablehnt, versuchen Sie es später.',
      invalidRequestSandbox:
        'Die Sandbox-Bank hat die Anmeldeanfrage abgelehnt. Mock ASPSP tut das, wenn kein Testkonto hinzugefügt wurde: Fügen Sie eines hinzu, bevor Sie zustimmen, und öffnen Sie dann Ihre Bank erneut.',
      other:
        'Enable Banking oder Ihre Bank hat die Anmeldung abgebrochen, daher wurde nichts verbunden. Öffnen Sie Ihre Bank erneut; wenn sie wieder abbricht, versuchen Sie es später.',
    },
    details: 'Details',
    unknownState: 'Unbekannter Autorisierungsstatus; starten Sie die Verbindung erneut',
    answerRejected:
      'Enable Banking hat die Antwort von {{bank}} nicht angenommen: Sie wurde bereits verwendet oder ist abgelaufen. Öffnen Sie die Bank erneut, um eine neue Anmeldung zu starten.',
    notSaved:
      'Wealthfolio konnte {{bank}} nicht speichern, daher wurde nichts verbunden. Öffnen Sie die Bank erneut, um eine neue Anmeldung zu starten.',
    noAnswerInAddress:
      'Diese Adresse enthält keine Antwort der Bank. Fügen Sie die vollständige Adresse der Seite ein, auf die Sie zurückgekehrt sind.',
    connected: '{{bank}} verbunden. Verknüpfen Sie unten die Konten.',
  },
  editAccount: {
    title: 'Konto {{name}} bearbeiten',
    scope: '{{currency}} · diese Einstellungen gelten nur für dieses Konto, ab der nächsten Synchronisierung',
    feeds: 'Speist dieses Wealthfolio-Konto',
    createCash: 'Neues Bargeldkonto anlegen…',
    ignoredHidden: 'Dieses Konto erscheint weder in der Übersicht noch bei den Transaktionen.',
    ignoredUnread: 'Das Add-on liest nichts davon.',
    ignoredKept: 'Seine bereits importierten Transaktionen bleiben in Wealthfolio.',
    spendingOn: 'Die Ausgabenerfassung ist für dieses Konto aktiv.',
    importFrom: 'Transaktionen importieren, gebucht ab',
    importFromHint:
      'Leer lassen, um alles zu importieren, was die Bank liefert. Setzen Sie ein Datum, wenn das Konto bereits ältere, anders importierte Transaktionen enthält, etwa aus einer CSV, damit sie nicht doppelt importiert werden.',
    importFromSuggested_one:
      '{{account}} enthält bereits {{count}} anders importierte Transaktion vom {{date}}. Das vorgeschlagene Datum ist der Tag danach, um Duplikate zu vermeiden.',
    importFromSuggested_other:
      '{{account}} enthält bereits {{count}} anders importierte Transaktionen, die letzte vom {{date}}. Das vorgeschlagene Datum ist der Tag danach, um Duplikate zu vermeiden.',
    historyHint:
      'Jede Synchronisierung reicht so weit zurück, wie die Bank erlaubt. Ein anderes verknüpftes Konto wirkt nur auf künftige Importe: Bereits importierte Transaktionen bleiben, wo sie sind.',
    bank: 'Bank',
    sharedWith_one: 'geteilt mit {{count}} weiteren Konto',
    sharedWith_other: 'geteilt mit {{count}} weiteren Konten',
    manage: '{{bank}} verwalten…',
    cancel: 'Abbrechen',
    save: 'Änderungen speichern',
  },
  manageBank: {
    label: 'Bank verwalten',
    appliesTo_one: 'Bankverbindung · gilt für das Konto unten',
    appliesTo_other: 'Bankverbindung · gilt für alle {{count}} Konten unten',
    status: 'Status',
    active: 'Aktiv',
    endingSoon: 'Endet bald',
    expired: 'Abgelaufen',
    consentEnds: 'Einwilligung endet',
    daysLeft: 'Verbleibende Tage',
    lastSync: 'Letzte Synchronisierung',
    renew: 'Einwilligung erneuern',
    color: 'Farbe der Bank',
    colors: {
      olive: 'Oliv',
      blue: 'Blau',
      brown: 'Braun',
      red: 'Rot',
      purple: 'Violett',
      gray: 'Grau',
    },
    accounts: 'Konten bei dieser Bank',
    removeTitle: 'Diese Bank entfernen',
    removeEffect_one:
      'Beendet die Einwilligung bei der Bank, stoppt die Synchronisierung ihres Kontos und vergisst die Verbindung.',
    removeEffect_other:
      'Beendet die Einwilligung bei der Bank, stoppt die Synchronisierung aller ihrer Konten und vergisst die Verbindung.',
    removeKept_one: 'Die {{count}} importierte Transaktion bleibt in Wealthfolio.',
    removeKept_other: 'Die {{count}} importierten Transaktionen bleiben in Wealthfolio.',
    removeLater: 'Sie können die Bank später erneut verbinden.',
    confirmRemove: 'Ja, {{bank}} entfernen',
    revokeFailed: 'Die Einwilligung bei {{bank}} konnte nicht beendet werden. Widerrufen Sie sie über Ihre Bank.',
    renewedElsewhere:
      'Die Einwilligung für {{bank}} wurde in einem anderen Tab erneuert, daher wurde nichts entfernt. Prüfen Sie die neue Einwilligung und entfernen Sie die Bank dann erneut, wenn Sie das weiterhin möchten.',
    keep: 'Behalten',
    remove: '{{bank}} entfernen…',
    close: 'Schließen',
  },
  changedElsewhere: {
    renewed:
      'Die Einwilligung für {{bank}} wurde in einem anderen Tab erneuert, daher wurde nichts geändert: Prüfen Sie die neue Einwilligung und nehmen Sie die Änderung dann erneut vor, wenn Sie das weiterhin möchten.',
    removed: '{{bank}} wurde in einem anderen Tab entfernt, daher wurde nichts geändert.',
    accountGone: '{{account}} gehört nicht zur erneuerten Einwilligung für {{bank}}, daher wurde nichts geändert.',
    createdUnlinked:
      '{{account}} wurde in Wealthfolio angelegt, aber nicht verknüpft, da sich {{bank}} in einem anderen Tab geändert hat.',
    afterSave:
      '{{bank}} hat sich direkt nach dem Speichern Ihrer Änderung in einem anderen Tab geändert: Prüfen Sie, ob sie noch gilt.',
  },
  rewrite: {
    title: 'Beschreibungen umschreiben',
    subtitle: 'Suchen und Ersetzen im Text jeder Transaktion vor dem Import. Die Regeln laufen von oben nach unten.',
    rules_one: '{{count}} Regel',
    rules_other: '{{count}} Regeln',
    patternLabel: 'Muster von Regel {{n}}',
    patternPlaceholder: 'Zu suchender Text',
    replacementLabel: 'Ersetzung von Regel {{n}}',
    replacementPlaceholder: 'Ersetzen durch (leer entfernt ihn)',
    removeLabel: 'Regel {{n}} entfernen',
    invalid: 'Kein gültiges Muster, diese Regel wird übersprungen.',
    empty: 'Noch keine Regel. Importe behalten den Text der Bank unverändert.',
    add: '+ Regel hinzufügen',
    syntax:
      'Reguläre Ausdrücke, ohne Unterscheidung von Groß- und Kleinschreibung. Mit $1 behalten Sie einen erfassten Teil.',
    preview: 'Vorschau',
    unchanged: 'unverändert',
    scope:
      'Gilt nur für neue Importe. Transaktionen, die bereits in Wealthfolio sind, behalten ihren Text, und der Originaltext der Bank bleibt in den Transaktionsdetails.',
    save: 'Regeln speichern',
  },
  entries: {
    title: 'Transaktionen',
    subtitle:
      'Alles, was Ihre Banken liefern, neben dem, was bereits in Wealthfolio ist. Öffnen Sie eine Zeile, um die Rohdaten zur Fehlersuche zu sehen.',
    copied: 'Kopiert',
    copyBlocked: 'Kopieren ist hier blockiert; markieren Sie stattdessen den Text',
    copyVisible: 'Angezeigtes als JSON kopieren',
    reload: 'Neu von den Banken laden',
    statusLabel: 'Status',
    all: 'Alle',
    imported: 'Importiert',
    notImported: 'Nicht importiert',
    search: 'Beschreibung oder Bankreferenz suchen…',
    account: 'Konto',
    allAccounts: 'Alle Konten',
    period: 'Zeitraum',
    last30: 'Letzte 30 Tage',
    last90: 'Letzte 90 Tage',
    last365: 'Letzte 365 Tage',
    loadingEntries: 'Transaktionen werden von Ihren Banken geladen…',
    empty: 'Keine Transaktionen.',
    hide: 'Ausblenden',
    details: 'Details',
    raw: 'Von der Bank (roh)',
    inWealthfolio: 'In Wealthfolio',
    notImportedYet: 'Noch nicht importiert',
    copyRaw: 'Roh-JSON kopieren',
    openActivities: 'Aktivitäten öffnen',
    importEntry: 'Diese Transaktion importieren',
    linkFirst: 'Verknüpfen Sie dieses Bankkonto zuerst mit einem Wealthfolio-Konto',
    beforeStart: 'Diese Transaktion liegt vor dem Startdatum des Kontos ({{date}}) und wird daher nicht importiert.',
    entryImported: 'Transaktion importiert',
    alreadyImported: 'Bereits in Wealthfolio',
    type: {
      deposit: 'Einzahlung',
      withdrawal: 'Auszahlung',
    },
    field: {
      activityType: 'Aktivitätstyp',
      amount: 'Betrag',
      date: 'Datum',
      account: 'Konto',
      sourceRecordId: 'Quell-ID',
      activityId: 'Aktivitäts-ID',
      importRun: 'Importlauf',
      status: 'Status',
      wouldBe: 'Wäre',
    },
  },
  settings: {
    title: 'Einstellungen',
    subtitle: 'Ihre Enable-Banking-Zugangsdaten, die Rücksprungadresse und wie Beschreibungen umgeschrieben werden.',
    credentials: 'Enable-Banking-Zugangsdaten',
    appId: 'Anwendungs-ID',
    privateKey: 'Privater Schlüssel',
    chooseFile: '.pem-Datei auswählen…',
    keyPlaceholder: 'Wählen Sie die .pem-Datei von Enable Banking oder fügen Sie ihren Inhalt hier ein',
    keyValid: 'Der Schlüssel ist gültig.',
    keyConverted: 'Der Schlüssel ist gültig, aus dem RSA-Format umgewandelt.',
    save: 'Zugangsdaten speichern',
    saved: 'Anwendung geprüft und Zugangsdaten gespeichert',
    check: 'Jetzt prüfen',
    checkAgain: 'Erneut prüfen',
    checking: 'Wird geprüft…',
    keySaved: 'Ein privater Schlüssel ist gespeichert. Lassen Sie dieses Feld leer, um ihn zu behalten.',
    idFromFile: 'Anwendungs-ID aus dem Dateinamen übernommen.',
    appIdInvalid:
      'Das sieht nicht nach einer Anwendungs-ID aus, etwa {{example}}. Prüfen Sie auf fehlende oder überzählige Zeichen, oder wählen Sie die .pem-Datei, die nach ihr benannt ist.',
    status: {
      empty: 'Noch keine Zugangsdaten gespeichert.',
      unchecked: 'Gespeichert, noch nicht geprüft.',
      checked: 'Verbunden mit der Anwendung {{name}} ({{environment}}), geprüft am {{date}}.',
    },
    environment: {
      production: 'Produktion',
      sandbox: 'Sandbox',
    },
    inactive: 'Laut Enable Banking ist diese Anwendung inaktiv.',
    redirectNotDeclared:
      'Ihre gespeicherte Rücksprungadresse gehörte bei der letzten Prüfung nicht zu den Weiterleitungs-URLs dieser Anwendung. Enable Banking leitet nicht an eine unbekannte Adresse zurück: Registrieren Sie sie bei der Anwendung.',
    checkError: {
      refused:
        'Enable Banking hat diese Anwendungs-ID und diesen Schlüssel abgelehnt: Sie gehören nicht zusammen, etwa eine Produktions-ID mit einem Sandbox-Schlüssel oder umgekehrt, oder der Schlüssel wurde neu erzeugt. Verwenden Sie die .pem-Datei, die nach der Anwendungs-ID benannt ist.',
      unknownApplication:
        'Enable Banking kennt diese Anwendungs-ID nicht. Prüfen Sie, ob sie vollständig kopiert wurde, ohne fehlende oder überzählige Zeichen, oder verwenden Sie die ID aus dem Namen der .pem-Datei.',
      keyUnusable: 'Mit diesem Schlüssel ließ sich die Anfrage nicht signieren. Wählen Sie die .pem-Datei erneut aus.',
      other: 'Enable Banking hat die Prüfung abgelehnt ({{status}}): {{detail}}',
    },
    keyError: {
      empty: 'Der private Schlüssel ist leer.',
      certificate:
        'Das ist ein Zertifikat, nicht der private Schlüssel. Verwenden Sie die .pem-Datei, die Sie bei der Registrierung der Anwendung heruntergeladen haben.',
      encrypted:
        'Dieser Schlüssel ist mit einer Passphrase verschlüsselt. Entfernen Sie zuerst die Passphrase und verwenden Sie ihn dann hier.',
      notPem: 'Das ist kein privater PEM-Schlüssel. Er sollte mit „-----BEGIN PRIVATE KEY-----“ beginnen.',
    },
    vaultHint:
      'Der Schlüssel wird im Geheimnistresor von Wealthfolio aufbewahrt und nie wieder angezeigt. Die Datei wird in Ihrem Browser gelesen, und nur ihr Inhalt wird gespeichert.',
    controlPanel: {
      open: 'Enable-Banking-Kontrollpanel öffnen',
      manual: 'Wealthfolio kann es von hier aus nicht öffnen. Kopieren Sie diese Adresse in Ihren Browser:',
      label: 'Adresse des Enable-Banking-Kontrollpanels',
    },
    returnAddress: {
      title: 'Rücksprungadresse',
      label: 'Bei Enable Banking registrierte Weiterleitungs-URL',
      placeholder: 'z. B. {{example}}',
      hostWeb: 'Die Adresse, die Sie für dieses Wealthfolio bei Enable Banking registrieren:',
      hostDesktop:
        'Geben Sie die HTTPS-Adresse Ihrer Rücksprungseite ein. In der Desktop-App leitet diese Seite die Antwort der Bank weiter an:',
      hostLabel: 'Von Wealthfolio erwartete Adresse',
      use: 'Diese Adresse verwenden',
      differs:
        'Ihre gespeicherte Adresse ist eine andere, daher öffnet sich Ihre Bank in einem neuen Tab und kehrt zu dieser Adresse zurück. Damit es automatisch in diesen Tab zurückgeht, registrieren Sie die obige Adresse bei Enable Banking (die andere können Sie behalten) und speichern Sie sie dann hier.',
      save: 'Adresse speichern',
      saved: 'Rücksprungadresse gespeichert',
      hint: 'Enable Banking vergleicht sie Zeichen für Zeichen, einschließlich eines abschließenden Schrägstrichs.',
      copied: 'Adresse kopiert',
      copyBlocked: 'Kopieren ist hier blockiert: Die Adresse ist markiert, drücken Sie Cmd+C oder Strg+C',
      error: {
        desktop:
          'Dies ist die Adresse, an die Ihre Rücksprungseite die Antwort weiterleitet, nicht die, zu der Enable Banking Sie zurückschickt. Enable Banking akzeptiert nur https://-Adressen: Geben Sie die Adresse Ihrer Rücksprungseite ein.',
        invalid: 'Geben Sie eine vollständige Adresse ein, die mit https:// beginnt, ohne Leerzeichen.',
      },
    },
  },
} satisfies AddonTranslationBundle;
