export const STRINGS = {
  app: {
    name: 'OmniMusic',
    testEnvironmentBadge: 'Test Ortamı',
    productionEnvironmentBadge: 'Production Ortamı',
  },
  tabs: {
    home: 'Ana Sayfa',
    searchAdd: 'Ara / Ekle',
    library: 'Kütüphane',
    playlists: 'Listeler',
    settings: 'Ayarlar',
  },
  accessibility: {
    homeTab: 'Ana Sayfa sekmesi',
    searchAddTab: 'Arama ve kaynak ekleme sekmesi',
    libraryTab: 'Müzik kütüphanesi sekmesi',
    playlistsTab: 'Çalma listeleri sekmesi',
    settingsTab: 'Ayarlar sekmesi',
    libraryFilterTab: (label: string) => `${label} filtresi`,
    versionInfoCard: 'Uygulama sürüm bilgisi kartı',
  },
  home: {
    title: 'Ana Sayfa',
    subtitle: 'Yerel öncelikli müzik deneyiminiz için başlangıç merkezi.',
    recentTitle: 'Son Çalınanlar',
    recentDescription:
      'Yerel ses dosyaları ve oynatma geçmişi Faz 1 ve Faz 3 ile burada görünecek.',
    favoritesTitle: 'Favoriler ve Hızlı Erişim',
    favoritesDescription:
      'Favori parçalarınız ve hızlı erişim kartlarınız yerel veritabanı hazırlandığında listelenecek.',
  },
  searchAdd: {
    title: 'Ara ve Kaynak Ekle',
    subtitle: 'Yerel dosyalar ve izinli platform adaptörleri için tek giriş noktası.',
    localImportTitle: 'Yerel Müzik Tarama',
    localImportDescription:
      'Cihazdaki ses dosyalarına erişim ve dosya seçici entegrasyonu Faz 1 kapsamında eklenecek.',
    urlPolicyTitle: 'Kaynak Bağlantısı Politikası',
    urlPolicyDescription:
      'Her sağlayıcı kendi izinli adaptörü ile desteklenir; kullanım şartlarını aşan indirme yapılmaz.',
  },
  library: {
    title: 'Kütüphane',
    subtitle: 'Cihazınızdaki müzik arşivi çevrimdışı olarak burada düzenlenir.',
    filters: {
      tracks: 'Parçalar',
      artists: 'Sanatçılar',
      albums: 'Albümler',
    },
    emptyTitle: 'Kütüphane Henüz Boş',
    emptyDescription:
      'Faz 1 ile yerel medya izinleri, metadata okuma ve SQLite kütüphane listesi aktif edilecek.',
  },
  playlists: {
    title: 'Çalma Listeleri',
    subtitle: 'Tamamen cihazınızda saklanan kişisel listeler.',
    emptyTitle: 'Henüz Çalma Listesi Yok',
    emptyDescription: 'Çalma listesi oluşturma ve sıralama özellikleri Faz 3 aşamasında eklenecek.',
  },
  settings: {
    title: 'Ayarlar',
    subtitle: 'Uygulama kimliği, tema ve sürüm bilgileri.',
    appSectionTitle: 'Uygulama Bilgileri',
    appNameLabel: 'Uygulama Adı',
    versionLabel: 'Sürüm',
    buildNumberLabel: 'Build Kodu (versionCode)',
    packageIdLabel: 'Uygulama Kimliği (applicationId)',
    environmentLabel: 'Çalışma Ortamı',
    databaseLabel: 'Yerel Veritabanı',
    themeSectionTitle: 'Görünüm ve Altyapı',
    themeModeLabel: 'Tema',
    themeModeValue: 'Koyu Tema (Varsayılan)',
    permissionsLabel: 'Medya İzinleri',
    permissionsValue: 'Faz 1 kapsamında yapılandırılacak',
    updatesLabel: 'Uygulama Güncellemeleri',
    updatesValue: 'Faz 4 kapsamında yapılandırılacak',
  },
} as const;
