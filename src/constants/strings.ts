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
    scanMediaButton: 'Cihazdaki ses dosyalarını tara',
    pickAudioFilesButton: 'Cihazdan ses dosyası seç',
    requestPermissionButton: 'Medya erişim izni ver',
    searchInput: 'Kütüphanede parça, sanatçı veya albüm ara',
    trackRow: (title: string, artist: string) => `${title}, ${artist}`,
    playPauseButton: (playing: boolean) => (playing ? 'Oynatmayı duraklat' : 'Oynatmayı başlat'),
    previousTrackButton: 'Önceki parça',
    nextTrackButton: 'Sonraki parça',
  },
  common: {
    unknownArtist: 'Bilinmeyen Sanatçı',
    unknownAlbum: 'Bilinmeyen Albüm',
    unknownDuration: '--:--',
    trackCount: (count: number) => `${count} parça`,
    loading: 'Yükleniyor...',
    retry: 'Tekrar Dene',
  },
  home: {
    title: 'Ana Sayfa',
    subtitle: 'Yerel öncelikli müzik deneyiminiz için başlangıç merkezi.',
    librarySummaryTitle: 'Yerel Kütüphane Özeti',
    librarySummaryStats: (tracks: number, artists: number, albums: number) =>
      `${tracks} parça · ${artists} sanatçı · ${albums} albüm`,
    librarySummaryAction: 'Kütüphaneyi Tara',
    recentTitle: 'Son Çalınanlar',
    recentDescription:
      'Parça çaldığınızda son dinledikleriniz burada listelenecek. Kütüphane veya Ara / Ekle sekmesinden başlayabilirsiniz.',
    favoritesTitle: 'Favoriler ve Hızlı Erişim',
    favoritesDescription:
      'Favori parçalarınız ve hızlı erişim kartlarınız Faz 3 aşamasında aktif edilecek.',
  },
  searchAdd: {
    title: 'Ara ve Kaynak Ekle',
    subtitle: 'Yerel ses dosyaları ve kütüphane içi arama için tek giriş noktası.',
    searchPlaceholder: 'Parça, sanatçı veya albüm ara...',
    searchResultsTitle: 'Eşleşen Parçalar',
    searchEmptyTitle: 'Eşleşen Parça Bulunamadı',
    searchEmptyDescription:
      'Farklı bir arama terimi deneyin veya cihazınızdan ses dosyası ekleyin.',
    localImportTitle: 'Yerel Ses Dosyası Seç',
    localImportDescription:
      'Cihazınızdaki ses dosyalarını seçerek uygulamanın yerel kütüphanesine doğrudan ekleyebilirsiniz.',
    pickFilesButton: 'Dosya Seç ve Ekle',
    pickingFilesButton: 'Dosyalar Ekleniyor...',
    scanMediaButton: 'Cihaz Medyasını Tara',
    scanningMediaButton: 'Taranıyor...',
    importSuccess: (imported: number, skipped: number) =>
      skipped > 0
        ? `${imported} ses dosyası kütüphaneye eklendi (${skipped} dosya atlandı).`
        : `${imported} ses dosyası kütüphaneye eklendi.`,
    importNone: 'Seçilen dosyalardan uygun bir ses dosyası içe aktarılamadı.',
    scanSuccess: (saved: number) => `Tarama tamamlandı: ${saved} yerel ses kaydı güncellendi.`,
    urlPolicyTitle: 'Kaynak Bağlantısı Politikası',
    urlPolicyDescription:
      'Her platform kendi izinli adaptörü ile Faz 5 kapsamında desteklenecektir; kullanım şartlarını aşan indirme yapılmaz.',
  },
  library: {
    title: 'Kütüphane',
    subtitle: 'Cihazınızdaki müzik arşivi çevrimdışı olarak burada düzenlenir.',
    filters: {
      tracks: 'Parçalar',
      artists: 'Sanatçılar',
      albums: 'Albümler',
    },
    scanButton: 'Cihazı Tara',
    scanningButton: 'Taranıyor...',
    importButton: 'Dosya Seç',
    permissionTitle: 'Medya Erişim İzni Gerekli',
    permissionPendingDescription:
      'Cihazınızdaki müzik dosyalarını otomatik taramak için ses medya iznine ihtiyaç vardır. İzin vermeden de dosya seçiciyle parça ekleyebilirsiniz.',
    permissionDeniedDescription:
      'Medya erişim izni verilmedi. Tekrar izin verebilir veya dosya seçici ile tek tek ses dosyası ekleyebilirsiniz.',
    permissionBlockedDescription:
      'Medya erişim izni kalıcı olarak kapatılmış görünüyor. Sistem ayarlarından ses iznini açabilir veya dosya seçiciyi kullanabilirsiniz.',
    permissionGrantButton: 'İzin Ver ve Tara',
    openSettingsHint: 'Sistem ayarlarından uygulama ses iznini etkinleştirip tekrar deneyin.',
    emptyTitle: 'Kütüphane Henüz Boş',
    emptyDescription:
      'Cihazınızdaki ses dosyalarını taramak için izin verin veya "Dosya Seç" ile müzik dosyalarınızı ekleyin.',
    dbErrorTitle: 'Yerel Veritabanı Başlatılamadı',
  },
  playlists: {
    title: 'Çalma Listeleri',
    subtitle: 'Tamamen cihazınızda saklanan kişisel listeler.',
    emptyTitle: 'Henüz Çalma Listesi Yok',
    emptyDescription: 'Çalma listesi oluşturma ve sıralama özellikleri Faz 3 aşamasında eklenecek.',
  },
  player: {
    noTrackSelected: 'Parça seçilmedi',
    playingStatus: 'Çalıyor',
    pausedStatus: 'Duraklatıldı',
    loadingStatus: 'Yükleniyor',
    localFileMissing: 'Seçilen ses dosyasının yerel konumu bulunamadı.',
    playbackFailed: 'Ses dosyası oynatılırken bir hata oluştu.',
  },
  errors: {
    databaseMigrationFailed:
      'Yerel veritabanı sürümü yükseltilemedi. Mevcut verileriniz silinmedi; lütfen tekrar deneyin.',
    databaseUnsupportedVersion:
      'Yerel veritabanı bu uygulama sürümünden daha yeni bir şema içeriyor.',
    mediaScanFailed: 'Cihaz ses dosyaları taranırken bir hata oluştu.',
    documentImportFailed: 'Seçilen ses dosyaları içe aktarılırken bir hata oluştu.',
  },
  settings: {
    title: 'Ayarlar',
    subtitle: 'Uygulama kimliği, medya izinleri ve sürüm bilgileri.',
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
    permissionGranted: 'İzin Verildi (Ses)',
    permissionDenied: 'Reddedildi',
    permissionBlocked: 'Ayarlardan Engellendi',
    permissionUnknown: 'Henüz İstenmedi',
    permissionActionGrant: 'Ses İzni İste',
    permissionActionRefresh: 'Durumu Yenile',
    updatesLabel: 'Uygulama Güncellemeleri',
    updatesValue: 'Faz 4 kapsamında yapılandırılacak',
  },
} as const;
