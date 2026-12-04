ZENO — Fitur yang sudah diimplementasikan
=========================================

Buka /app untuk mengelola aset dan /dashboard untuk menggunakan konsol
protokol. Keduanya memakai sesi dompet yang sama.

1. Dompet dan jaringan

- Hubungkan dompet EVM melalui Privy dan masuk dengan menandatangani pesan
  sekali pakai yang terikat ke situs, alamat dompet, dan jaringan.
- Sesi berlaku delapan jam dan dapat dipulihkan saat halaman dimuat ulang.
  Perubahan akun atau jaringan memerlukan tanda tangan baru.
- Di /dashboard/settings, periksa alamat aktif, masa berlaku sesi, koneksi
  RPC, dan blok terakhir pada jaringan yang tersedia.

2. Pengelolaan aset — /app

- Faucet membagikan 1.000 mock USDC sekali per alamat pada setiap instalasi.
  Token uji ini memakai enam angka desimal.
- Dengan Shield, pengguna menyetor mock USDC ke kontrak. Saldo rahasia
  bertambah setelah operator menyelesaikan setoran. Send mengirim token ke
  dompet lain pada jaringan yang sama. Unshield menariknya kembali sebagai
  mock USDC. Pemilik dapat melihat saldo rahasia melalui Reveal balance.
- Ketiga operasi tersedia pada instalasi Robinhood Mainnet (4663) atau
  Testnet (46630) yang telah diverifikasi, untuk dompet yang diizinkan dan
  dengan operator yang siap. Setiap instalasi memiliki token dan saldo sendiri.
- Bridge memindahkan saldo dua arah antara jaringan lokal 31337 dan 31338.
  Pada pasangan ini, pengguna melakukan Shield dan Unshield di jaringan 31337.
- Di /app/activity, pengguna dapat memfilter riwayat, memeriksa transaksi,
  dan melanjutkan proses yang tertunda. Untuk setoran Shield yang masih
  menunggu penyelesaian, pengirim dapat membatalkan permintaan dan
  mendapatkan kembali seluruh setoran.
- Pengirim dapat memberi dompet lain izin berjangka untuk melihat nominal
  satu transfer yang telah selesai, lalu mencabut izin tersebut. Nominal Send
  terenkripsi, sedangkan alamat peserta serta nominal Shield dan Unshield
  terlihat di blockchain. Layanan kunci tepercaya dapat membaca nominal.

3. Konsol pengembang — /dashboard

- Overview merangkum pesan, eksekusi, kontrak, permintaan tertunda, dan
  aktivitas terakhir milik dompet yang sedang masuk.
- Engine (/dashboard/engine) mengenkripsi dua bilangan bulat 0–255 di browser
  dengan skema BFV dari Microsoft SEAL. Server menjumlahkan, mengurangkan,
  atau mengalikan keduanya dalam keadaan terenkripsi, satu operasi per
  eksekusi. Pengguna dapat memeriksa riwayat dan membuka hasil di tab asal.
  Memuat ulang tab menghapus kunci dekripsi dari memori.
- Gateway (/dashboard/gateway) mengirim pesan terenkripsi atau permintaan
  komputasi dari jaringan lokal 31337 ke 31338. Pengguna meninjau estimasi
  gas dan menandatangani transaksi sumber. Konsol melacak konfirmasi sumber,
  pengiriman ke tujuan, dan pencatatan hash hasil komputasi. Pengiriman yang
  terputus dapat dilanjutkan. Penerima yang didukung adalah dompet pengirim.
- Contracts (/dashboard/contracts) menyediakan dua kontrak yang dapat
  dipasang dan diperiksa di jaringan tujuan lokal. CrossChainReceiver
  mencatat pesan dan hash hasil. EncryptedCounter dapat diperbarui dengan
  hasil penjumlahan terenkripsi yang telah terdaftar.
- SDK (/dashboard/sdk) menyediakan contoh TypeScript dan referensi untuk
  connectProtocolClient di lib/sdk/client.ts. Aplikasi dapat memakai klien
  ini untuk mengakses aset, menjalankan Engine, mengirim pesan melalui
  Gateway, membaca riwayat, dan memeriksa kontrak.

4. Alat operator

- Skrip lokal menyiapkan dua jaringan Anvil beserta kontraknya. CLI Robinhood
  menyediakan estimasi gas, pemasangan kontrak dengan tanda tangan dompet,
  dan verifikasi instalasi sebelum dipakai aplikasi.
- Di Robinhood, operator dapat meninjau dan menandatangani penyelesaian dari
  halaman Assets atau Activity. Mode otomatis memakai kunci operator dan
  batas biaya gas. Proses relay dapat berjalan setelah tab pengguna ditutup.
- Kandidat vault USDG memiliki prover Groth16 dan verifier Solidity untuk
  Shield, transfer rahasia, dan Unshield. Uji integrasi menggunakan dua dompet,
  bukti kriptografis, dan token uji. Setoran USDG riil belum tersedia di App.
  Panduan pengembang ada di proofs/usdg/README.md.

5. Alat edukasi di browser

- /app/engine menyediakan editor kebijakan pengungkapan. Pengguna dapat
  membuat, mengubah, menggandakan, dan mengekspor konfigurasi kebijakan.
- /app/compute dan /app/playground menjalankan simulasi dengan data contoh,
  termasuk aritmetika, perbandingan, uji ambang, dan rata-rata bersama.
- /app/proofs menyimulasikan uji ambang dan memeriksa checksum SHA-256 pada
  berkas hasil simulasi. /app/receipts menyediakan pencarian, filter,
  pemeriksaan checksum, dan ekspor JSON untuk catatan simulasi.
- /app/ai mengelompokkan teks ke salah satu dari dua kategori berdasarkan
  contoh yang dapat diubah. Pengguna dapat melihat kata yang mendukung
  klasifikasi. Teks dan hasil diproses di browser.
- /app/payments menyediakan peninjauan dan ekspor draf pembayaran.
  /app/markets memperagakan tahapan lelang. Keduanya bersifat edukatif.
- Di /app/settings/preferences, pengguna dapat memilih tema terang atau gelap,
  mengekspor catatan simulasi ke JSON, dan menghapus data simulasi lokal.

6. Situs publik

- Beranda (/) menampilkan model 3D interaktif tentang alur enkripsi hingga
  pembukaan hasil, diagram protokol, dan contoh kode SDK yang dapat disalin.
- /docs berisi 18 artikel protokol berbahasa Inggris yang bisa dibaca tanpa
  menghubungkan dompet. Pencarian mencakup judul artikel dan bagian, dengan
  tautan langsung ke topik serta contoh kode yang dapat disalin.
- /docs/status merinci fitur yang tersedia, syarat operator, dan fitur riset.
  /docs/deployments membedakan jaringan lokal, Robinhood Testnet, dan profil
  Mainnet terbatas dengan mock USDC. /docs/features menjelaskan cara memakai
  ZENO App dan Console.
- /changelog menampilkan aktivitas repositori GitHub dan tautan perubahan.
  Halaman memeriksa pembaruan setiap 60 detik selama terlihat dan dapat
  menampilkan riwayat tersimpan saat GitHub tidak tersedia.
