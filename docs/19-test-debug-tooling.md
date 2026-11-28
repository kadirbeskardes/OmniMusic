# Test Ortamı Debug Araçları

## 1. Kapsam

Debug araçları yalnızca `main` branch'inden üretilen test uygulamasında bulunur. Test uygulaması, gerçek kullanıma yakın bir QA/release derlemesi olabilir; ancak test araçları açıkça etkin olmalıdır. Production paketinde bu araçlar bulunmaz.

## 2. Test paneli

Test uygulamasında gizli bir geliştirici menüsü bulunmalıdır. Menü örneğin Ayarlar ekranında sürüm bilgisine birkaç kez dokunarak açılabilir. Açılma yöntemi dokümante edilmeli, normal kullanıcı akışında yanlışlıkla görünmemelidir.

Önerilen bölümler:

### Genel durum

- Uygulama sürümü, versionCode ve environment.
- Git commit SHA/build numarası.
- Android sürümü, cihaz modeli ve ABI.
- Uygulama izinlerinin durumu.
- Çalışan build flavor ve log seviyesi.

### Log Viewer

- Kategorilere göre filtreleme: app, database, playback, provider, updater.
- Seviye filtresi: debug, info, warning, error.
- Zaman damgası ve korelasyon/işlem ID'si.
- Logları dışa aktarma; dışa aktarmadan önce hassas alanları maskeleme.
- Log boyutu ve saklama süresi için limit.

### Database Inspector

- SQLite tabloları ve şema sürümünü salt okunur inceleme.
- Satır sayılarını gösterme.
- Kontrollü test verisi oluşturma ve temizleme.
- Migration durumunu gösterme.
- Ham kullanıcı verisini varsayılan olarak göstermeme; hassas alanları maskeleme.

### Network / Provider Inspector

- Kullanılan provider ve yeteneklerinin durumu.
- Bağlantı süresi, HTTP status ve hata kategorileri.
- İstek/yanıt metaverisi; token, cookie ve kişisel verileri maskeleme.
- Timeout, çevrimdışı veya hata yanıtı simülasyonu.
- Gerçek kaynakların kullanım şartlarını veya erişim kontrollerini atlatan araçlar oluşturulmamalıdır.

### Playback Inspector

- Aktif kaynak türü ve sağlayıcı adı.
- Player state, buffer durumu ve oynatma hatası.
- Queue eleman sayısı ve mevcut indeks.
- Audio focus, background playback ve servis durumu.
- Lock screen/Bluetooth medya kontrol durumları.
- Kullanıcıya ait özel medya URL'lerini veya token'ları logda açık göstermeme.

### Hata ve durum simülasyonu

- Ağ yok, timeout, 4xx/5xx, bozuk metadata.
- Dosya okunamıyor veya depolama alanı yetersiz.
- Playback başlatma/decoder hatası.
- Güncelleme indirme veya hash doğrulama hatası.
- Bildirim/izin reddi senaryoları.

Simülasyonlar yalnızca test ortamı servisleri üzerinden uygulanır; production davranışını değiştiremez.

## 3. Production'dan fiziksel ayrım

Production uygulamasında:

- Debug menüsü bulunmaz.
- Debug ekranları ve inspector kodları bundle'a dahil edilmez.
- Mock data ve hata simülasyonu kodları dahil edilmez.
- Debug-only bağımlılıklar production paketine eklenmez.
- Ayrıntılı log görüntüleme veya test verisi sıfırlama işlevi bulunmaz.

Yalnızca kullanıcıya gerekli hata mesajları, güvenli hata yönetimi ve üretim için zorunlu minimum tanılama kalır.

## 4. Güvenlik ve veri koruma

- Loglardan Authorization header, token, cookie, API key, e-posta, kişisel dosya yolu ve özel URL parametreleri temizlenmelidir.
- Debug dışa aktarma kullanıcı tarafından başlatılmalıdır ve önizleme/maskeleme sunmalıdır.
- Database reset sadece test application ID altında çalışmalıdır.
- Herhangi bir debug komutu uzaktan, kimlik doğrulamasız olarak tetiklenmemelidir.
- Debug menüsü production'da yalnızca gizli değil, derleme bağımlılık ağacının dışında olmalıdır.

## 5. Kabul kriterleri

- Test APK'sında debug menüsü kullanılabilir.
- Log, database, provider, playback ve updater tanılamaları çalışır.
- Test senaryoları kontrollü olarak simüle edilebilir.
- Debug verileri ve işlemleri yalnızca test uygulamasını etkiler.
- Production APK'sında debug menüsü veya debug-only sınıfları/modülleri bulunmaz.
- Otomatik build kontrolleri production paketinde test endpoint'i, debug modülü ve mock data kalıntılarını arar.
