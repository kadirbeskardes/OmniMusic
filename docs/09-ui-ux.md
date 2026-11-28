# 09 — UI/UX Gereksinimleri

## 1. Görsel yaklaşım

- Sade, modern, müzik odaklı.
- Koyu tema varsayılan olabilir; açık tema sonraki aşama.
- Turuncu/vurgu rengi kontrollü kullanılabilir.
- Büyük albüm kapakları, okunabilir tipografi.
- Erişilebilir kontrast ve dokunma alanları.

## 2. Ana ekranlar

1. Home: son çalınanlar, favoriler, hızlı erişim.
2. Search/Add: URL yapıştırma ve yerel dosya ekleme.
3. Library: tüm parçalar, sanatçılar, albümler.
4. Playlists: çalma listeleri.
5. Player: artwork, başlık, sanatçı, seekbar, kontroller.
6. Settings: tema, medya izinleri, sürüm, güncelleme kontrolü.

## 3. Player davranışı

- Play/pause.
- Previous/next.
- Seek.
- Shuffle/repeat.
- Queue.
- Background playback.
- Android medya bildirimi ve kilit ekranı kontrolleri.
- Kulaklık/Bluetooth olaylarına uygun tepki.
- Audio focus kaybında pause/duck davranışı.

## 4. Güncelleme UI

Ayarlar ekranında:
- Mevcut sürüm.
- Son kontrol tarihi.
- “Güncellemeleri kontrol et” butonu.

Güncelleme varsa modal/sayfa:
- Yeni sürüm adı.
- Release notes.
- Dosya boyutu.
- İndir / sonra hatırlat.
- Zorunluysa zorunlu etiketi ve gerekçe.

İndirme:
- İlerleme yüzdesi (biliniyorsa).
- İptal.
- Ağ hatasında tekrar dene.

Doğrulama:
- “Dosya doğrulanıyor…” durumu.
- Doğrulama başarısızsa kurulum butonu gösterme.

Kurulum:
- “Android kurulum ekranı açılacak” açıklaması.
- Kullanıcı sistem ekranında onay verir.

## 5. Erişilebilirlik

- Butonların screen reader label'ları olmalı.
- Yalnızca renkle durum anlatılmamalı.
- Büyük yazı ölçeğinde layout bozulmamalı.
- İndirme progress'i erişilebilir biçimde duyurulmalı.

## 6. Hata UX

Kullanıcıya stack trace gösterilmez. Hata kodu ve anlaşılır mesaj sunulur. Teknik detay yalnızca debug loglarında, hassas bilgi maskelenerek tutulur.
