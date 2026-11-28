export const DEBUG_STRINGS = {
  screenTitle: 'Test Geliştirici Menüsü',
  bannerTitle: 'Yalnızca Test Ortamı (main)',
  bannerDescription:
    'Bu modül yalnızca APP_VARIANT=test derlemelerinde bulunur; production paketinin bağımlılık grafiğine dahil edilmez.',
  unlockHint: (remaining: number) => `Geliştirici menüsü için ${remaining} dokunuş kaldı`,
  generalSectionTitle: 'Genel Durum',
  labels: {
    appLabel: 'Uygulama Etiketi',
    applicationId: 'Application ID',
    version: 'Sürüm',
    variant: 'Ortam',
    database: 'SQLite Dosyası',
    logLevel: 'Log Seviyesi',
    platform: 'Platform',
  },
  databaseInspectorTitle: 'Database Inspector (Faz 1)',
  databaseRefreshButton: 'Veritabanını Yenile',
  databaseSchemaVersionLabel: 'Şema Sürümü (user_version)',
  databaseRecentTracksLabel: 'Son Güncellenen Parçalar',
  databaseEmptyTracks: 'Henüz kayıtlı parça yok.',
  databaseLoadError: 'Veritabanı inceleme verisi okunamadı.',
  upcomingSectionTitle: 'Sonraki Fazlarda Eklenecek Tanılama Araçları',
  upcomingTools: [
    {
      title: 'Log Viewer',
      description: 'Kategori/seviye filtreli ve maskeli dışa aktarım destekli günlük izleyici.',
    },
    {
      title: 'Playback & Provider Inspector',
      description: 'Faz 2–5 oynatıcı durumu, kuyruk ve adaptör tanılama verileri.',
    },
    {
      title: 'Hata ve Ağ Simülasyonu',
      description: 'Faz 4 updater ve ağ/izin senaryoları için kontrollü test simülasyonu.',
    },
  ],
} as const;
