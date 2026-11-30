# CI/CD ve Branch Tetikleyicileri

## 1. Amaç

GitHub Actions iki bağımsız dağıtım hattı çalıştırır. Tetikleyici, merge edilmiş PR'ın hedef branch'ine göre belirlenir.

## 2. Workflow ayrımı

Önerilen workflow dosyaları:

- `.github/workflows/test-build.yml`
- `.github/workflows/production-build.yml`
- `.github/workflows/pr-validation.yml` (isteğe bağlı ortak PR doğrulama)

## 3. PR doğrulama

`pull_request` olayında hedef branch `main` veya `release` ise şu kontroller çalışabilir:

- TypeScript typecheck.
- Lint ve format kontrolü.
- Unit testler.
- Android/Gradle yapılandırma kontrolü.
- Gerekli statik güvenlik ve secret taraması.
- Değişikliğin hedef ortama uygunluğu.

Bu workflow APK'yı kullanıcılara dağıtmaz ve GitHub Release yayımlamaz.

## 4. Test build tetikleyicisi

`test-build.yml` yalnızca `main` branch'ine yapılan `push` ile çalışır. Branch koruması nedeniyle bu push'ların PR merge'inden gelmesi beklenir.

İşler:

1. Merge commit'ini checkout et.
2. Lockfile'a uygun bağımlılıkları kur.
3. Test environment yapılandırmasını seç.
4. Test flavor APK'sını derle.
5. Test application ID, test label, test imzası ve test güncelleme kanalı gömülü değerlerini doğrula.
6. Debug araçlarının test paketinde bulunduğunu smoke test veya paket kontrolüyle doğrula.
7. APK'yı GitHub Actions Artifact ve ayrı `test-latest` GitHub Pre-release (`--prerelease`) varlığı olarak yükle.
8. Test manifestini (`updates/test/update-manifest.json`) `test-latest` pre-release varlığına ve (etkinse) GitHub Pages (`Source: GitHub Actions`) veya `UPDATES_REPO` test yoluna yayınla.

Bu workflow:

- Production keystore kullanmaz.
- Production `v*` release oluşturmaz ve `releases/latest` işaretçisine dokunmaz.
- Production `latest.json` dosyasını güncellemez.
- `release` branch'ine commit/merge yapmaz.

## 5. Production build tetikleyicisi

`production-build.yml` yalnızca `release` branch'ine yapılan `push` ile çalışır.

İşler:

1. Merge commit'ini checkout et.
2. Lockfile'a uygun bağımlılıkları kur.
3. Production environment yapılandırmasını seç.
4. Production flavor APK'sını production signing secrets ile imzala.
5. Production application ID, versionCode ve sertifika parmak izini doğrula.
6. Test/debug modüllerinin, mock verilerin ve test yapılandırmalarının pakette bulunmadığını doğrula.
7. APK SHA-256 değerini ve dosya boyutunu hesapla.
8. Tüm kontroller başarılıysa GitHub Release oluştur/yayınla.
9. Yalnızca başarılı yayından sonra production `latest.json` dosyasını güncelle.

Production workflow `main` branch'ini checkout etmemeli ve oradan kod taşımamalıdır. Yalnızca `release` commit'ini derler.

## 6. Tetikleyici örneği

Aşağıdaki örnek yalnızca tetikleyici mantığını gösterir; tam workflow değildir:

```yaml
on:
  push:
    branches:
      - main
```

Production workflow için branch adı `release` olur. Workflow'ları `pull_request: closed` ile tetiklemek yerine branch'e merge sonrası oluşan `push` üzerinden çalıştırmak tercih edilir. Böylece workflow doğrudan hedef branch'in gerçek merge edilmiş commit'ini derler.

## 7. Branch protection zorunluluğu

`push` filtresi tek başına "yalnızca PR merge edildi" garantisi vermez. GitHub repository ayarlarında `main` ve `release` için doğrudan push engellenmelidir. Aksi halde yetkili bir doğrudan push da build başlatabilir.

## 8. Hata davranışı

- Build veya test başarısızsa dağıtım adımları çalışmaz.
- Production APK imza/hash doğrulaması başarısızsa Release ve `latest.json` güncellenmez.
- Önceki production Release ve manifest korunur.
- Aynı commit için tekrar çalıştırma idempotent olmalıdır; duplicate release/asset oluşturma güvenli şekilde ele alınmalıdır.
- Test build hatası production akışını etkilemez; production build hatası test kanalını etkilemez.

## 9. Sürüm yönetimi

- Android `versionCode` artan bir tam sayıdır ve production'da geriye gitmez.
- `versionName` kullanıcıya gösterilen sürüm etiketidir.
- Test ve production `applicationId` farklı olduğundan iki uygulama yan yana kurulabilir; yine de test sürüm numaralarının kendi içinde tutarlı artırılması gerekir.
- Aynı production sürüm numarasıyla farklı APK yayımlanmamalıdır. Yeni binary için yeni versionCode ve tercihen yeni release tag kullanılmalıdır.

## 10. Secret ayrımı

- Test ve production imzalama sırları farklı GitHub Actions secrets olarak saklanır.
- Production secrets yalnızca production workflow'a verilir.
- Secret'lar PR kaynak koduna, loglara, artifact'lere veya uygulama kaynaklarına yazılmaz.
- Fork PR'larına production secret verilmez.
