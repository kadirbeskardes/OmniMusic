# 02 — Teknik Mimari

## 1. Teknoloji kararları

| Katman | Seçim | Gerekçe |
|---|---|---|
| Mobil UI | React Native + TypeScript | Tek Android kod tabanı, hızlı UI geliştirme |
| Expo | Expo Development Build | Expo ekosistemi; native modüllere izin verir |
| Navigasyon | React Navigation | Olgun navigasyon altyapısı |
| State | Zustand | Küçük ve sade global state |
| Yerel DB | Expo SQLite | Sunucusuz kalıcı veri |
| Dosya sistemi | Expo FileSystem güncel API | İndirme ve yerel dosya yönetimi |
| Arka plan ses | React Native Track Player | Android servis, bildirim ve medya oturumu |
| Native katman | Kotlin | PackageInstaller, izinler, Android entegrasyonu |
| Dağıtım | GitHub Releases | APK dağıtımı |
| Manifest hosting | GitHub Pages | Statik JSON; backend gerektirmez |
| CI | GitHub Actions | Public repo standard runner kullanımında ücretsiz |

Expo Go hedeflenmeyecektir; RNTP ve özel Kotlin modülleri için Development Build kullanılacaktır.

## 2. Katmanlı mimari

```text
React Native UI
  ├── Screens / Components
  ├── Zustand stores
  ├── Application services
  │     ├── LibraryService
  │     ├── PlaylistService
  │     ├── PlaybackService
  │     └── UpdateService
  └── Repository interfaces
        ├── SQLite repositories
        ├── File repository
        └── Provider adapters

Native Android (Kotlin)
  ├── UpdateInstallerModule
  ├── ApkDownload/verification helpers (gerekiyorsa)
  ├── Media permissions
  └── React Native Track Player native service

External free infrastructure
  ├── GitHub Pages: latest.json
  └── GitHub Releases: signed APK assets
```

## 3. Önerilen klasör yapısı

```text
OmniMusic/
├── app/
│   ├── navigation/
│   └── screens/
├── src/
│   ├── components/
│   ├── features/
│   │   ├── library/
│   │   ├── playlists/
│   │   ├── player/
│   │   └── updater/
│   ├── services/
│   ├── providers/
│   ├── database/
│   ├── store/
│   ├── hooks/
│   ├── types/
│   ├── utils/
│   └── theme/
├── android/
│   └── app/src/main/java/<package-path>/
│       └── updater/
├── public-update/
│   └── latest.json
├── docs/
├── .github/workflows/
├── app.json
├── package.json
└── README.md
```

Gerçek paket adı ve namespace ilk Android build öncesi tek bir yerde belirlenmelidir. Örnek `com.example.omnimusic` yalnızca placeholder'dır.

## 4. Servis sınırları

### UpdateService (TypeScript)
- Manifest kontrolünü başlatır.
- Yerel sürüm ve manifest sürümünü karşılaştırır.
- Kullanıcıya güncelleme durumunu sunar.
- İndirme/kurulum işini native katmana devreder.
- Ağ hatasını uygulamanın geri kalanından izole eder.

### UpdateInstallerModule (Kotlin)
- APK'yı uygulamanın özel cache/files alanına indirir.
- İndirme sırasında geçici `.part` dosyası kullanır.
- Boyut ve SHA-256 kontrolü yapar.
- İsteğe bağlı olarak APK package name, versionCode ve imza sertifikası bilgisini doğrular.
- Android `PackageInstaller` veya güvenli `content://` URI akışı ile sistem kurulum ekranını başlatır.
- Kullanıcı onayı olmadan sessiz kurulum yapmaya çalışmaz.

### Provider adapters
Her adapter ortak arayüzü uygular. Kaynak yetenekleri `canPlay`, `canOpenOfficialApp`, `canImportMetadata`, `canDownloadAuthorizedMedia` gibi capability alanlarıyla ifade edilir. Adapter desteklemediği özelliği varmış gibi göstermemelidir.

## 5. Veri akışı ilkeleri

- Ekranlar doğrudan SQLite sorgusu çalıştırmaz; repository/service katmanını kullanır.
- UI, sağlayıcıların özel response formatlarına bağlanmaz.
- Medya URL'leri kalıcı kimlik olarak saklanmaz; geçici URL'ler süreli olabilir.
- Track kimliği mümkünse yerel UUID veya sağlayıcı + sağlayıcı içerik ID birleşimidir.
- Hata tipleri kullanıcıya gösterilebilir, loglanabilir güvenli sınıflara ayrılır.
- Kullanıcı parolası, erişim token'ı veya imzalama anahtarı loglanmaz.

## 6. Platform ve build notları

- Android minimum SDK, kullanılan Expo SDK ve kütüphanelerin desteklediği sürüme göre sabitlenmelidir.
- RNTP kurulumunun güncel dokümanına göre custom entry point ve playback service yapılandırılmalıdır.
- Native modül ekleme/değiştirme sonrasında yeni Development Build gerekir.
- Expo Go ile native updater test edilmez.
- iOS bu projenin ilk sürümünde hedef değildir.
