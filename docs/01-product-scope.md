# 01 — Ürün Kapsamı

## 1. Ürün tanımı

OmniMusic, kullanıcının müzik kaynaklarını ve kendi yerel ses dosyalarını tek bir Android arayüzünde düzenlemesini sağlayan, yerel öncelikli bir müzik uygulamasıdır. Spotify benzeri kütüphane, favoriler, çalma listeleri, oynatma kuyruğu ve arka plan oynatma deneyimi hedeflenir.

OmniMusic bir müzik kataloğu veya içerik lisans sağlayıcısı değildir. Kaynakların sağladığı erişim ve kullanım koşullarını aşmaya çalışmaz.

## 2. Ürün ilkeleri

1. **Ücretsiz işletim:** Uygulama için sürekli çalışan özel backend zorunlu olmayacak.
2. **Yerel öncelik:** Kütüphane, çalma listeleri, favoriler ve geçmiş cihazda tutulacak.
3. **Kaynak bağımsızlığı:** Her medya sağlayıcısı ayrı adapter ile temsil edilecek.
4. **Güvenli güncelleme:** APK imzası ve manifest doğrulanmadan kurulum başlatılmayacak.
5. **Açık hata davranışı:** Kaynak desteklenmiyorsa kullanıcıya sebep gösterilecek; sessizce başarısız olmayacak.
6. **Kullanıcı kontrolü:** İndirme/kurulum ve izinli dış kaynak işlemleri kullanıcı tarafından başlatılacak.

## 3. MVP özellikleri

### Dahil

- Android uygulama kabuğu ve tema.
- Ana sayfa, arama/URL ekleme alanı, kütüphane, favoriler, çalma listeleri.
- Cihazdaki yerel ses dosyalarını listeleme ve oynatma.
- Oynatma kuyruğu, önceki/sonraki, karıştır, tekrar.
- Kilit ekranı ve bildirim medya kontrolleri.
- Yerel SQLite kayıtları.
- Ayarlar ve uygulama sürümü bilgisi.
- Güncelleme kontrolü, indirme ilerlemesi, SHA-256 kontrolü ve Android kurulum ekranı.
- Manuel güncelleme kontrolü.
- Ağ yokken uygulamanın temel özelliklerle çalışması.

### Sonraki sürümler

- Resmi API/SDK koşulları uygun olan sağlayıcı entegrasyonları.
- İzinli doğrudan medya URL'leri için oynatma.
- Kullanıcı tarafından seçilen yerel medya dosyalarını içe aktarma.
- Yerel dosya dönüştürme (yalnızca kullanıcının hak sahibi olduğu veya dönüştürme izni bulunan dosyalarda).
- Yedekleme/dışa aktarma (dosyaya JSON/CSV gibi yerel format).

## 4. Kapsam dışı / yasak tasarım varsayımları

- Herhangi bir URL'den mutlaka MP3 çıkarılacağı vaadi.
- Platformların erişim kontrolünü, DRM'ini, imza/oturum gereksinimlerini aşmak.
- YouTube içeriklerini API/politika koşullarına aykırı şekilde indirmek, ses ve videoyu ayırmak, önbelleğe almak veya arka planda oynatmak.
- Kullanıcı izni olmadan arka planda dosya indirmek.
- Gizli sunucu, ücretli proxy veya kullanıcı hesabı parolası toplamak.
- Sağlayıcıların HTML yapısını regex ile kazıyıp kalıcı entegrasyon olarak sunmak.

## 5. Kullanıcı senaryoları

### Yerel müzik
1. Kullanıcı cihazındaki ses dosyalarına erişim verir.
2. Uygulama izin verilen medya koleksiyonunu tarar.
3. Parça metadata'sı okunur ve yerel veritabanına kaydedilir.
4. Kullanıcı parçayı kuyruğa ekler ve çalar.

### Desteklenen kaynak bağlantısı
1. Kullanıcı bir URL yapıştırır.
2. URL normalleştirilir ve sağlayıcı tespit edilir.
3. Sağlayıcı adapter'ı bu kullanım senaryosunun desteklenip desteklenmediğini belirler.
4. Uygun resmi oynatıcı/SDK veya izinli akış varsa kullanılır.
5. Aksi durumda neden desteklenmediği açıklanır.

### Uygulama güncellemesi
1. Uygulama belirlenen kontrol zamanında manifesti alır.
2. `versionCode` yerel sürümden büyükse güncelleme sunulur.
3. Kullanıcı indirir.
4. Dosya boyutu, SHA-256 ve APK imza sertifikası kontrol edilir.
5. Android paket yükleyicisi açılır; son onay kullanıcıya aittir.

## 6. Başarı ölçütleri

- Uygulama internet olmadan yerel müzik kütüphanesini açabilmeli.
- Uygulama çökmeden temel oynatma akışını sürdürebilmeli.
- Güncelleme yoksa kullanıcıya gereksiz modal gösterilmemeli.
- Bozuk veya imzası yanlış APK kurulum akışına ulaşmamalı.
- Uygulama güncelleme kontrolü başarısız olduğunda müzik kütüphanesi kullanılabilir kalmalı.
