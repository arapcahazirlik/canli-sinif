# Canlı Sınıf: tasarım

Durum: onaylandı (2026-12-27).

## Amaç
Tek öğretmen, en fazla 100 öğrenciye ücretsiz canlı ders verir. Öğretmen kamerasını açıp anlatır, ekranını veya bir dosyayı paylaşır. Öğrenci bağlantıya tıklayıp girer.

## Hedefler
- Öğretmen: şifreyle giriş; ad, saat ve isteğe bağlı giriş kodu ile ders açma; öğrencilere gönderilecek bağlantı.
- Ders: kamera, mikrofon, ekran paylaşımı (kamera köşede küçük), PDF/resim paylaşımı (herkes öğretmenin açtığı sayfayı görür), katılımcı listesi, öğrenci çıkarma, dersi bitirme.
- Öğrenci: hesapsız, yalnızca adla giriş; telefondan kullanım; ders başlamadıysa bekleme ekranı; izleme, sohbet, el kaldırma; izin verilirse mikrofon.
- Türkçe arayüz.

## Kapsam dışı
Ders kaydı, ödev, sınav, ödeme, birden fazla öğretmen, öğrenci kamerası, Word/PowerPoint gösterimi (ekran paylaşımı kullanılır).

## Olursa başarısızlık sayılacaklar
- Öğrencinin girmek için hesap açması veya uygulama kurması.
- İzin verilmemiş öğrencinin ses veya görüntü yayınlayabilmesi.
- 100 kişilik derste görüntünün çökmesi.

## Kısıtlar
- Tek kiralık sunucu, tek alan adı. Sunucuyu ve alan adını kullanıcı alır.
- Kamera ve ekran paylaşımı HTTPS ister.

## Yaklaşımlar
1. LiveKit Cloud: kurulumu kolay; ücretsiz kota 100 kişilik bir saatlik derse yetmez.
2. **Aynı sınıf, LiveKit kendi sunucuda (seçilen):** dakika kotası yok; sunucu kirası ve bakım var.
3. Takvim sitesi ve Google Meet: en az iş; ders kendi sitede geçmez, 60 dakika sınırı var.

## Kurallar
- Yetkiyi sunucu verir: öğrenci belirteci yayın iznini içermez; mikrofon izni öğretmen isteğiyle sunucudan açılır ve geri alınabilir.
- Çıkarılan öğrenci aynı tarayıcı oturumuyla aynı derse yeniden giremez.
- Kapasite sunucuda uygulanır: 100 öğrenci ve öğretmen.
- Dosya yalnızca PDF, PNG, JPEG, WebP; en çok 50 MB; tür içerikten doğrulanır; yalnızca derse girmiş kişi açabilir.
- Geç katılan öğrenci açık dosyayı ve sayfayı görür.

## Kabul
Bir saatlik derste 100 sahte izleyiciyle yük testi geçmeden "hazır" denmez. Son test gerçek sunucuda yapılır.

## Uygulayana bırakılanlar
Dil, kütüphaneler, veri saklama biçimi, görsel ayrıntılar.
