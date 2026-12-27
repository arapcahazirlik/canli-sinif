# Canlı Sınıf

Tek öğretmenin en fazla 100 öğrenciye ücretsiz canlı ders verdiği site. Öğretmen kamerasını, ekranını, PDF'ini veya resmini paylaşır. Öğrenci bağlantıya tıklar, adını yazar ve girer.

## Kurulum

Gerekenler:

- Ubuntu 24.04 veya Debian 12 çalışan bir sunucu: en az 4 işlemci çekirdeği, 8 GB bellek, 1 Gbit/sn bağlantı. 100 kişilik bir ders saatte yaklaşık 90 GB trafik kullanır.
- Bir alan adı. Alan adının A kaydı sunucunun IP adresini göstermeli.

Sağlayıcının ayrı bir güvenlik duvarı varsa şu portları aç: `80/tcp`, `443/tcp`, `443/udp`, `7881/tcp`, `7882/udp`.

Bu klasörü sunucuya kopyala, içine gir ve çalıştır:

```bash
sudo bash kur.sh
```

Alan adını ve öğretmen şifreni sorar, gerisini kendisi kurar.

## Kullanım

1. Alan adını aç, öğretmen şifrenle gir ve dersi oluştur.
2. Öğrenci bağlantısını kopyalayıp gönder.
3. "Sınıfa gir", ardından "Dersi başlat" düğmesine bas.

Ekran paylaşımı bilgisayar ister, telefon tarayıcıları desteklemez.

## Bakım

Güncelleme (yeni dosyaları kopyaladıktan sonra):

```bash
sudo bash kur.sh
```

Şifreyi değiştirme: `.env` içindeki `TEACHER_PASSWORD` satırını düzenle, sonra `sudo bash kur.sh` çalıştır. Açık oturumların hepsi kapanır.

Kayıtlar:

```bash
sudo docker compose logs --tail 100
```

Dersler ve dosyalar `data` adlı Docker biriminde durur. Yedekleme:

```bash
sudo docker compose cp app:/data ./yedek
```

## Bilinen sınırlar

- Bazı okul ve iş yeri ağları görüntü portlarını engeller. O ağdaki öğrenci mobil internetle bağlanmalı.
- Dersten çıkarılan öğrenci başka bir tarayıcıyla yeniden girebilir. Önlemek için giriş kodu kullan ve kodu yalnızca öğrencilerine ver.
- Sohbet geçmişi ders bitince silinir.

## Geliştirme

`npm ci`, `npm run build`, `npm test`. Uçtan uca test için `livekit-server` ve Playwright gerekir: `LIVEKIT_BIN=/yol/livekit-server npm run e2e`.
