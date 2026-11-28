# 03 — Uygulama İçi APK Güncelleme Sistemi

## 1. Hedef

Uygulama açıldığında yeni sürüm olup olmadığını kontrol etmek; yeni sürüm varsa kullanıcıya bilgi vermek; APK'yı güvenli biçimde indirmek ve Android sistem kurulum ekranını açmak.

**Sistem sessiz kurulum yapmaz.** Normal üçüncü taraf Android uygulaması, özel cihaz sahibi/kurumsal yönetim yetkileri olmadan kullanıcı onayını atlayamaz.

## 2. Ücretsiz dağıtım modeli

- `latest.json`: GitHub Pages üzerinde herkese açık statik JSON.
- APK: GitHub Releases üzerinde sürümlenmiş Release Asset.
- Uygulama: Manifesti HTTPS üzerinden okur.
- Backend/API sunucusu: Yok.
- Kullanıcı hesabı: Gerekmez.

Örnek URL biçimleri:

```text
Manifest:
https://<owner>.github.io/<update-repo>/latest.json

APK:
https://github.com/<owner>/<app-repo>/releases/download/v1.0.1/OmniMusic-1.0.1.apk
```

Bu URL'ler örnektir. Gerçek GitHub kullanıcı adı ve repo adıyla değiştirilmelidir.

## 3. Kontrol zamanlaması

Önerilen davranış:
- İlk uygulama açılışında kontrol.
- Son başarılı kontrol üzerinden 24 saat geçtiyse tekrar kontrol.
- Ayarlar ekranında manuel kontrol.
- Uygulama arka plana gidip döndüğünde her defasında kontrol etme.
- Başarısız kontrolü kısa aralıklarla tekrar ederek kullanıcıyı rahatsız etme.

Yerel olarak `lastUpdateCheckAt` saklanabilir. Manifest `Cache-Control` davranışı ve GitHub Pages gecikmeleri hesaba katılmalıdır.

## 4. Sürüm karşılaştırması

Android'in gerçek karşılaştırma anahtarı `versionCode` olmalıdır.

- `remote.versionCode > local.versionCode`: Yeni sürüm.
- Eşitse: Güncel.
- Küçükse: Downgrade; normal kullanıcı akışında sunma.
- Aynı `versionCode` ile farklı APK: Yayın hatası kabul et.
- `versionName` yalnızca kullanıcıya gösterim içindir.

Her yayınlamada `versionCode` artırılmalıdır. `versionCode` taşma/limit sınırlarına yaklaşmayacak şekilde yönetilmelidir.

## 5. Zorunlu ve isteğe bağlı güncelleme

Manifest alanı `mandatory` olabilir. Ancak zorunlu güncelleme kötüye kullanılmamalıdır.

- `mandatory=false`: Kullanıcı şimdi indir veya sonra hatırlat seçebilir.
- `mandatory=true`: Kritik uyumsuzluk/güvenlik düzeltmesi gibi gerekçelerle uygulamanın ana işlevleri sınırlandırılabilir.
- Kullanıcıya sürüm notu ve gerekçe gösterilmelidir.
- Acil durum için `minimumSupportedVersionCode` alanı önerilir. Yerel sürüm bu değerin altındaysa güncelleme zorunlu kabul edilir.

Zorunlu güncelleme kontrolü de internet yokken uygulamanın sonsuza kadar açılmamasına yol açmamalıdır. Çevrimdışı politika açıkça tanımlanmalıdır.

## 6. İndirme akışı

1. Kullanıcı güncellemeyi başlatır.
2. APK URL'si yalnızca HTTPS olmalıdır.
3. Native indirme yöneticisi APK'yı app-private alana indirir.
4. Dosya `.part` uzantısıyla geçici tutulur.
5. İndirme tamamlanınca dosya boyutu kontrol edilir.
6. SHA-256 hesaplanır ve manifestle karşılaştırılır.
7. APK package name, versionCode ve imza sertifikası beklenen değerlerle kontrol edilir.
8. Kontroller başarılıysa dosya final adına taşınır.
9. Android sistem kurulum akışı açılır.
10. Kurulum iptal edilirse uygulama bunu normal bir sonuç olarak ele alır.

İndirme yarıda kalırsa geçici dosya temizlenmeli veya güvenli resume desteği uygulanmalıdır. Resume desteklenmiyorsa dosya baştan indirilmelidir.

## 7. Kurulum yöntemi

Kotlin katmanında Android `PackageInstaller` veya uygun Android sürümlerinde `FileProvider` üzerinden `content://` URI ile sistem yükleyicisi kullanılabilir.

Tercih:
- Uygulamanın özel dosya alanına indirme.
- `file://` URI paylaşmama.
- Android'in sistem kurulum ekranını başlatma.
- Gerekli Android sürümlerinde `REQUEST_INSTALL_PACKAGES` ve `canRequestPackageInstalls()` kontrolü.
- Kullanıcı izin vermemişse uygulama ayarlarına yönlendiren açıklama.
- Install result / activity result durumlarını ele alma.

Uygulamanın kendisi kurulum iznini otomatik açamaz. Kullanıcı sistem ayarından bu uygulama için izin vermelidir.

## 8. Güncelleme kontrolü başarısız olursa

- Timeout: sessizce geç; ana uygulamayı aç.
- DNS/bağlantı yok: çevrimdışı kullanım devam etsin.
- 404 veya bozuk JSON: manifest hatası; kurulum başlatma.
- SHA-256 uyuşmazlığı: dosyayı sil, kurulum başlatma.
- İmza uyuşmazlığı: dosyayı sil, kritik güvenlik hatası göster.
- Android yükleyici iptali: uygulama normal çalışmaya devam etsin.
- Disk yetersiz: kullanıcıya depolama alanı uyarısı göster.

## 9. İmza doğrulama

SHA-256, indirilen dosyanın manifestte belirtilen dosyayla aynı olduğunu kontrol eder; ancak manifest ve APK aynı kaynaktan ele geçirilirse tek başına bağımsız güven kökü değildir.

Güçlü tasarım:
- APK Android signing certificate ile imzalanır.
- Uygulama ilk sürümde beklenen imza sertifikası SHA-256 fingerprint değerini güvenilir sabit olarak içerir.
- Güncelleme APK'sının imza sertifikası bu fingerprint ile karşılaştırılır.
- Manifest ayrıca APK SHA-256 değerini içerir.
- İmza anahtarı kaybolursa mevcut kurulumların güncellenmesi zorlaşır; anahtar yedeklenmelidir.

İmza sertifikası rotasyonu gerekiyorsa ayrıca tasarlanmalıdır; ilk sürümde rastgele anahtar değiştirmek yasaktır.

## 10. Kullanıcı arayüzü durumları

`idle`, `checking`, `upToDate`, `updateAvailable`, `downloading`, `verifying`, `installReady`, `installing`, `failed`, `cancelled`.

UI, bu durumları tek bir updater store üzerinden göstermelidir. Aynı anda birden fazla indirme başlatılmamalıdır.

## 11. Güncelleme güvenliği için kesin yasaklar

- APK'yı doğrulamadan kurulum ekranı açma.
- HTTP bağlantısından APK indirme.
- Manifestteki key/secret değerlerini uygulamaya gömme.
- APK imza sertifikası değişimini normal güncelleme kabul etme.
- `versionName` string karşılaştırmasıyla sürüm kararı verme.
- Kullanıcı onayı olmadan sessiz kurulum iddiasında bulunma.
