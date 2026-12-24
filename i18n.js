/* Music Remover v1.0.1 — Bilingual i18n Engine (Bahasa Indonesia & English).
 * Zero build step, DOM-safe text-node updates, lossless WeakMap round-trip ID <-> EN. */
(function (root) {
  "use strict";

  var LANG_KEY = "musicremover-v1-lang";
  var currentLang = "id";
  var listeners = [];
  var observer = null;
  var applying = false;
  var origText = typeof WeakMap === "function" ? new WeakMap() : null;
  var origAttrs = typeof WeakMap === "function" ? new WeakMap() : null;

  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, CODE: 1, PRE: 1, SVG: 1, PATH: 1, CIRCLE: 1, ELLIPSE: 1, CANVAS: 1 };
  var SKIP_IDS = { selectedFileName: 1 };
  var SKIP_CLASSES = ["selected-file-name", "lib-item-name", "batch-file-name"];

  function detectInitialLang() {
    try {
      if (typeof location !== "undefined" && location.search) {
        var qm = /[?&]lang=(id|en)(?:&|$)/i.exec(location.search);
        if (qm && qm[1]) {
          var normalized = qm[1].toLowerCase();
          try { localStorage.setItem(LANG_KEY, normalized); } catch (se) {}
          return normalized;
        }
      }
    } catch (e) {}
    try {
      var saved = localStorage.getItem(LANG_KEY);
      if (saved === "en" || saved === "id") return saved;
    } catch (e) {}
    try {
      var nav = String(navigator.language || (navigator.languages && navigator.languages[0]) || "id");
      return /^(id|ms)\b/i.test(nav) ? "id" : "en";
    } catch (e) {
      return "id";
    }
  }

  /* Exact Indonesian -> English dictionary (normalized single-space trimmed keys). */
  var EXACT_EN = {
    /* Navigation, Topbar & Accessibility */
    "Lewati ke konten": "Skip to content",
    "Sistem & Alat": "System & Tools",
    "Performa & Model": "Performance & Models",
    "Pengaturan": "Settings",
    "Setelan": "Settings",
    "Panduan": "Guide",
    "Runtime Lokal": "Local Runtime",
    "Memeriksa runtime…": "Checking runtime…",
    "Memeriksa WebGPU": "Checking WebGPU",
    "COI Aktif": "COI Active",
    "Performa": "Performance",
    "Ganti tema": "Switch theme",
    "Ganti bahasa": "Switch language",
    "Bahasa": "Language",
    "Bahasa antarmuka": "Interface language",
    "Bahasa: Indonesia / English": "Language: Indonesia / English",
    "Bahasa Indonesia": "Bahasa Indonesia",
    "English": "English",
    "Performa dan Model": "Performance and Models",
    "Navigasi Music Remover": "Music Remover Navigation",
    "Menu utama Music Remover": "Music Remover Main Menu",
    "Navigasi bawah mobile": "Mobile bottom navigation",
    "Panel Vocal Studio": "Vocal Studio Panel",
    "Jenis sumber audio": "Audio source type",
    "Format berkas didukung": "Supported file formats",
    "Monitor Waveform Audio": "Audio Waveform Monitor",
    "Visualisasi bentuk gelombang audio": "Audio waveform visualization",
    "Status model dan pemrosesan audio": "Model & audio processing status",
    "Kemajuan proses": "Processing progress",
    "Panel Hasil dan Ekspor": "Results & Export Panel",
    "Kecepatan putar": "Playback speed",
    "Bandingkan audio asli dan hasil vokal": "Compare original audio and vocal output",
    "nama-video-vokal": "vocal-video-name",
    "Pilih audio pratinjau video": "Select video preview audio",
    "Inspektor Model dan Performa": "Model & Performance Inspector",
    "Pilih 1, 2, atau 3 thread CPU": "Choose 1, 2, or 3 CPU threads",
    "Menu performa, model, dan diagnostik": "Performance, models, and diagnostics menu",
    "Menu performa dan diagnostik": "Performance & diagnostics menu",
    "Filter kategori media": "Media category filter",
    "Tampilan pustaka": "Library view",
    "Status kesiapan offline": "Offline readiness status",
    "Spesifikasi model aktif": "Active model specifications",
    "Music Remover · versi 1.0.1": "Music Remover · version 1.0.1",
    "Inspector → Model & Kualitas": "Inspector → Model & Quality",

    /* Banners & Background Warnings */
    "Pembaruan Music Remover tersedia": "Music Remover update available",
    "Muat ulang halaman agar memakai versi terbaru dari cache perangkat.": "Reload the page to use the latest cached version.",
    "Muat ulang": "Reload",
    "Nanti": "Later",
    "Tutup": "Close",
    "Untuk performa terbaik, buka Music Remover langsung di browser utama (Chrome, Safari, atau Edge).": "For best performance, open Music Remover directly in your main browser (Chrome, Safari, or Edge).",
    "Browser di dalam aplikasi dapat membatasi Service Worker, isolasi multi-thread (SharedArrayBuffer), atau akselerasi WebGPU. Pemrosesan audio tetap berjalan dengan mode WASM tunggal.": "In-app browsers may restrict Service Workers, multi-thread isolation (SharedArrayBuffer), or WebGPU acceleration. Audio processing will still run in single-thread WASM mode.",
    "Peringatan Latar Belakang": "Background Warning",
    "Tab masuk background. Browser mobile dapat menangguhkan tab; biarkan halaman tetap terbuka dan jangan kunci layar sampai proses selesai.": "Tab moved to background. Mobile browsers may suspend background tabs; keep this page open and screen unlocked until finished.",
    "Tab sedang di background. Proses tidak dijamin berjalan jika browser menangguhkan halaman.": "Tab is in the background. Processing is not guaranteed to continue if the browser suspends the page.",
    "Tab sedang di background": "Tab is in the background",
    "Halaman aktif kembali.": "Page active again.",
    "Tab berpindah ke latar belakang saat WebGPU aktif. Browser mobile dapat menangguhkan JavaScript, Worker, dan sesi WebGPU di latar belakang. Biarkan browser tetap di layar depan agar proses lebih andal; pecahan yang sudah selesai tetap tersimpan.": "Tab moved to background while WebGPU is active. Mobile browsers may suspend JavaScript, Workers, and WebGPU sessions in the background. Keep the browser in the foreground for reliable processing; completed parts are safely saved.",
    "Tab berpindah ke latar belakang saat pemrosesan berjalan. Browser mobile dapat menjeda proses di background; biarkan tab di layar depan agar selesai tanpa terputus. Pecahan yang sudah jadi tetap tersimpan.": "Tab moved to background while processing. Mobile browsers may pause background jobs; keep this tab in the foreground to finish without interruption. Completed parts remain saved.",
    "Tab berpindah ke latar belakang saat proses berjalan. Pecahan yang sudah selesai tetap aman.": "Tab moved to background while processing. Completed parts remain safe.",
    "Tab berpindah ke latar belakang saat proses berjalan. Biarkan Safari di layar depan agar proses lebih andal; pecahan selesai tetap aman.": "Tab moved to background while processing. Keep Safari in the foreground for reliable processing; completed parts remain safe.",
    "Sesi GPU dilepas saat tab di latar belakang untuk menghemat memori. Model dimuat ulang otomatis saat proses dimulai.": "GPU session was released in the background to save memory. The model will reload automatically when processing starts.",

    /* Studio Subtabs & Steps */
    "Vocal Studio — Pemisahan Vokal Lokal": "Vocal Studio — Local Vocal Separation",
    "Sumber": "Source",
    "Proses": "Process",
    "Hasil": "Results",
    "Stage & Proses": "Stage & Process",
    "Model & Thread": "Models & Threads",
    "Hasil & Ekspor": "Results & Export",
    "Langkah 1 · Sumber": "Step 1 · Source",
    "Langkah 2 · Pengaturan": "Step 2 · Settings",
    "Langkah 3 · Proses": "Step 3 · Process",
    "Langkah 4 · Hasil & Ekspor": "Step 4 · Results & Export",
    "Lihat Hasil": "View Results",
    "Berhenti ekspor": "Stop export",
    "Berhenti video": "Stop video",

    /* Intake Card */
    "Sumber Media": "Media Source",
    "Belum dipilih": "Not selected",
    "Berkas terpilih": "File selected",
    "Berkas audio": "Audio file",
    "File Lokal": "Local File",
    "Batch": "Batch",
    "Pilih file audio / video": "Choose audio / video file",
    "Ketuk tombol di atas atau tarik berkas langsung ke stage.": "Tap the button above or drag & drop a file onto the stage.",
    "Belum ada berkas dipilih. Pilih audio atau video untuk memulai.": "No file selected yet. Choose an audio or video file to get started.",
    "Proses banyak berkas berurutan lalu kemas menjadi satu ZIP vokal. Sumber non-lossless diekspor ke MP3; sumber lossless (WAV/FLAC/AIFF) tetap WAV.": "Process multiple files sequentially and bundle vocals into one ZIP. Non-lossless sources export to MP3; lossless sources (WAV/FLAC/AIFF) stay WAV.",
    "Tambah beberapa file": "Add multiple files",
    "Belum ada file dalam antrean.": "No files in the queue yet.",
    "Dalam antrean batch": "In batch queue",
    "Proses antrean + ZIP": "Process queue + ZIP",
    "Jeda setelah file ini": "Pause after this file",
    "Lanjutkan antrean": "Resume queue",
    "Berhenti batch": "Stop batch",
    "Hapus antrean": "Clear queue",
    "Unduh ulang ZIP terakhir": "Re-download last ZIP",
    "Buka Antrean": "Open Queue",
    "Sumber sebelumnya dibersihkan.": "Previous source cleared.",
    "Tunggu proses yang sedang berjalan selesai sebelum mengganti sumber.": "Wait for the current process to finish before changing the source.",
    "Hanya berkas pertama dipakai sebagai sumber; gunakan kartu Antrean batch untuk banyak berkas.": "Only the first file was loaded as source; use the Batch Queue card for multiple files.",

    /* Waveform & Transport */
    "Siap memantau audio": "Ready to monitor audio",
    "Audio aktif": "Audio active",
    "Pilih berkas audio/video untuk melihat bentuk gelombang dan klik untuk melompat posisi waktu.": "Select an audio/video file to view its waveform and click to seek.",
    "Browser tidak mendukung Web Audio API untuk pratinjau waveform.": "This browser does not support Web Audio API for waveform preview.",
    "Codec audio tidak dapat didekode untuk waveform di browser ini. Pemutaran & pemrosesan tetap berjalan normal.": "Audio codec cannot be decoded for waveform display in this browser. Playback & processing still work normally.",
    "Proses Pemisahan Vokal": "Vocal Separation Process",
    "▶ Putar": "▶ Play",
    "⏸ Jeda": "⏸ Pause",
    "Putar pratinjau audio asli": "Play original audio preview",
    "Set Mulai dari posisi ini": "Set Start from here",
    "Set Akhir dari posisi ini": "Set End from here",
    "Mode cepat pemisahan vokal": "Quick vocal separation mode",
    "⚡ Cepat · HP": "⚡ Fast · Mobile",
    "✨ Vokal Bersih": "✨ Cleanest Vocals",
    "Potong rentang sebelum proses (hemat waktu & RAM)": "Trim range before processing (saves time & RAM)",
    "Mulai (detik)": "Start (sec)",
    "Akhir (detik)": "End (sec)",
    "Penuh": "Full",
    "Memproses seluruh durasi berkas.": "Processing full file duration.",
    "Lanjutkan dari bagian terakhir": "Resume from last part",
    "Mulai Pisahkan Vokal": "Start Vocal Separation",
    "Ulangi dari Awal": "Restart from Beginning",
    "Proses Ulang": "Process Again",
    "Menyiapkan Model…": "Preparing Model…",
    "Sedang Memproses…": "Processing…",
    "Berhenti": "Stop",
    "Kesiapan Model": "Model Readiness",
    "Otomatis saat mulai": "Auto on start",
    "Model akan disiapkan otomatis saat Anda menekan Mulai Pisahkan Vokal.": "The model will be prepared automatically when you press Start Vocal Separation.",
    "Pemrosesan Audio": "Audio Processing",
    "Pilih file audio atau video dulu.": "Choose an audio or video file first.",
    "Detail waktu dan puncak audio": "Timing & audio peak details",
    "Waktu pemrosesan vokal akan ditampilkan setelah proses selesai.": "Vocal processing time will appear after completion.",
    "Menghitung waktu pemrosesan vokal…": "Calculating vocal processing time…",
    "Audio diubah ke 44.100 Hz sebelum diproses.": "Audio was resampled to 44,100 Hz before processing.",

    /* Dock: Results, Audio Export, Video Export */
    "Hasil Vokal": "Vocal Results",
    "Belum ada hasil": "No results yet",
    "Belum ada hasil vokal.": "No vocal results yet.",
    "Ekspor Audio": "Audio Export",
    "Ekspor Video": "Video Export",
    "Trek": "Track",
    "disimpan per bagian agar RAM tetap ringan. Putar atau bandingkan A/B langsung dengan audio asli.": "is stored in parts to keep RAM usage low. Play or A/B compare directly with the original audio.",
    "Pemutar & Perbandingan A/B": "Player & A/B Comparison",
    "Putar berurutan": "Play sequentially",
    "Ulang bagian": "Loop part",
    "Kecepatan": "Speed",
    "Audio Asli": "Original Audio",
    "Mode aktif: Audio asli": "Active mode: Original audio",
    "Mode aktif: Preview ekspor (30 detik)": "Active mode: Export preview (30s)",
    "Mode aktif: Hasil vokal": "Active mode: Separated vocals",
    "Preview Ekspor · 30 dtk": "Export Preview · 30s",
    "Menyiapkan audio hasil vokal…": "Preparing separated vocal audio…",
    "Audio siap di pemutar. Ketuk tombol Play pada pemutar di atas jika Safari menahan putar otomatis.": "Audio ready in player. Tap Play above if Safari blocks autoplay.",
    "Browser tidak bisa memutar berkas asli ini langsung. Coba format MP3, M4A, WAV, atau FLAC.": "Browser cannot play this original file directly. Try MP3, M4A, WAV, or FLAC.",
    "Perbandingan A/B memindahkan posisi waktu yang sama antara berkas asli dan hasil vokal.": "A/B comparison jumps to the same timestamp between the original file and separated vocals.",
    "Gabung semua bagian ke WAV": "Merge all parts to WAV",
    "Gabung aktif setelah ada minimal 2 bagian. Hasil vokal digabung tanpa inferensi ulang.": "Merge is enabled once there are at least 2 parts. Vocals are merged without re-running inference.",
    "Gagal menggabungkan.": "Failed to merge parts.",
    "Unduh WAV": "Download WAV",
    "Ekspor Audio Vokal": "Export Vocal Audio",
    "Tanpa inferensi ulang": "No re-inference",
    "Pilih format, kualitas, dan panjang file unduhan dari hasil vokal yang sudah selesai.": "Choose format, quality, and download split length from your separated vocals.",
    "Format audio": "Audio format",
    "Bitrate": "Bitrate",
    "Sample rate WAV": "WAV sample rate",
    "44,1 kHz (asli)": "44.1 kHz (original)",
    "32 kHz": "32 kHz",
    "22,05 kHz (setengah ukuran)": "22.05 kHz (half size)",
    "WAV 16-bit 44,1 kHz (PCM tanpa kompresi)": "WAV 16-bit 44.1 kHz (uncompressed PCM)",
    "Panjang file unduhan": "Download split length",
    "15 detik": "15 seconds",
    "30 detik": "30 seconds",
    "1 menit": "1 minute",
    "2 menit": "2 minutes",
    "5 menit": "5 minutes",
    "10 menit": "10 minutes",
    "15 menit": "15 minutes",
    "Custom": "Custom",
    "Tanpa pecah": "No split",
    "Tanpa pecah (satu hasil utuh)": "No split (single full output)",
    "Menit per file unduhan": "Minutes per download file",
    "Isi minimal 0,5 menit.": "Enter at least 0.5 minutes.",
    "Belum ada pecahan. Proses dulu, lalu ekspor.": "No parts yet. Run processing first, then export.",
    "Belum ada pecahan untuk dipreview.": "No parts available to preview.",
    "Belum ada pecahan untuk diekspor.": "No parts available to export.",
    "Belum ada hasil vokal untuk dimasukkan ke video.": "No vocal results yet to mux into video.",
    "Nama file audio hasil": "Output audio filename",
    "Pengaturan lanjutan vokal (volume, trim, fade)": "Advanced vocal settings (volume, trim, fade)",
    "Volume vokal": "Vocal volume",
    "Potong awal (detik)": "Trim start (seconds)",
    "Potong akhir (detik)": "Trim end (seconds)",
    "Fade in (detik)": "Fade in (seconds)",
    "Fade out (detik)": "Fade out (seconds)",
    "Fade aktif.": "Fade active.",
    "Terapkan gain aman": "Apply safe gain",
    "Preview setelan · 30 detik": "Preview settings · 30s",
    "Ekspor & Pratinjau Video": "Video Export & Preview",
    "Salin trek video": "Video stream copy",
    "Video sumber akan tampil di sini.": "Source video will appear here.",
    "Memuat preview video…": "Loading video preview…",
    "Sumber VP9 tidak dapat diputar langsung. Menyiapkan preview WebM sementara…": "VP9 source cannot play directly. Preparing temporary WebM preview…",
    "Preview VP9 WebM sementara · video asli tidak diubah": "Temporary VP9 WebM preview · original video unchanged",
    "Preview memakai kontainer WebM sementara; file sumber dan jalur ekspor tetap asli.": "Preview uses a temporary WebM container; source file and export path remain untouched.",
    "Preview hasil gabungan belum bisa dimuat browser. Coba pilih Video asli lalu Hasil vokal lagi; file hasil tetap bisa diunduh dan dicek di pemutar lain.": "Merged preview could not be loaded by this browser. Try toggling Original video and Vocal output again; the exported file can still be downloaded.",
    "Memeriksa struktur video untuk ekspor tanpa encode ulang…": "Inspecting video structure for lossless stream-copy export…",
    "VP9 dipertahankan untuk ekspor MP4; preview memakai WebM sementara bila browser mendukungnya. MOV dinonaktifkan.": "VP9 stream is preserved for MP4 export; preview uses temporary WebM if supported. MOV is disabled.",
    "Video dapat dipratinjau, tetapi belum dapat dianalisis untuk ekspor.": "Video can be previewed, but could not be analyzed for export.",
    "Video tidak di-encode ulang.": "Video is not re-encoded.",
    "Pilih bitrate/format, lalu tekan Simpan Vokal ke Video.": "Choose bitrate/format, then press Save Vocals to Video.",
    "Preview memakai MP4; file unduhan tetap MOV.": "Preview uses MP4; downloaded file remains MOV.",
    "AAC priming disesuaikan oleh encoder; periksa sinkronisasi sebelum memakai hasil.": "AAC priming is adjusted by the encoder; verify audio sync before publishing.",
    "Video sumber belum siap untuk ekspor.": "Source video is not ready for export.",
    "Ekspor dihentikan.": "Export stopped.",
    "Pengaturan ekspor video": "Video export settings",
    "Bitrate audio AAC": "AAC audio bitrate",
    "Format video": "Video format",
    "Sama dengan sumber": "Same as source",
    "Nama file hasil": "Output filename",
    "Volume audio asli dicampur": "Original audio mix volume",
    "Geser audio (ms)": "Audio offset (ms)",
    "Trek video asli disalin client-side tanpa encode ulang.": "Original video track is copied client-side without re-encoding.",
    "Simpan Vokal ke Video": "Save Vocals to Video",
    "Unduh Video": "Download Video",
    "Belum ada hasil vokal atau ekspor. Pilih berkas di tab": "No vocal results or exports yet. Choose a file in the",
    "lalu tekan": "tab, then press",

    /* Inspector: Presets, Model, Threads, History */
    "Model & Kualitas": "Model & Quality",
    "Preset konfigurasi": "Configuration presets",
    "Manual": "Manual",
    "Manual (tanpa preset)": "Manual (no preset)",
    "Belum ada preset": "No presets yet",
    "Buat": "New",
    "Ubah": "Edit",
    "Hapus": "Delete",
    "Yakin hapus?": "Confirm delete?",
    "Isi nama preset dulu.": "Enter a preset name first.",
    "Preset dipakai untuk sesi ini, tetapi browser menolak menyimpannya (penyimpanan penuh atau mode privat).": "Preset applied for this session, but the browser declined to save it (storage full or private mode).",
    "Nama preset baru": "New preset name",
    "Ubah nama & simpan setelan ke preset ini": "Rename & save settings to this preset",
    "Simpan": "Save",
    "Batal": "Cancel",
    "Mis. Lagu pop cepat": "e.g. Fast pop song",
    "Model pemisah vokal": "Vocal separation model",
    "Belum dimuat": "Not loaded",
    "Sedang menyiapkan…": "Preparing…",
    "Gagal dimuat": "Failed to load",
    "Siap offline": "Ready offline",
    "Bundel lokal": "Bundled locally",
    "Tersedia di paket aplikasi": "Included in app bundle",
    "Siap diambil dari paket": "Ready from app bundle",
    "Unduh eksternal saat mulai": "External download on start",
    "Unduh dari HuggingFace": "Download from HuggingFace",
    "Unduh HuggingFace": "HuggingFace Download",
    "Unduh HF": "HF Download",
    "Unduh dari HuggingFace saat dipakai": "Downloaded from HuggingFace on demand",
    "Tersimpan di cache": "Cached locally",
    "Tersimpan di perangkat (siap offline)": "Saved on device (ready offline)",
    "Tersimpan · belum aktif": "Cached · not loaded",
    "Thread CPU cepat (WASM)": "Quick CPU Threads (WASM)",
    "Detail Model": "Model Details",
    "Detail Teknis Model": "Model Technical Details",
    "Pengaturan Lanjutan & Performa": "Advanced Settings & Performance",
    "Diagnostik": "Diagnostics",
    "Riwayat Cepat": "Quick History",
    "Lokal": "Local",
    "Belum ada riwayat. Durasi pemrosesan tercatat setelah Vocal Remover selesai.": "No history yet. Processing durations are recorded after vocal separation finishes.",
    "Semua": "All",
    "Ekspor JSON": "Export JSON",
    "Semua riwayat aktivitas di perangkat ini akan dihapus. Cache model tidak ikut dihapus.": "All activity history on this device will be deleted. Model caches will not be removed.",
    "Ya, hapus": "Yes, delete",
    "Entri ini tidak menyimpan pengaturan.": "This entry does not store settings.",
    "Tunggu proses selesai sebelum memakai pengaturan dari riwayat.": "Wait for processing to finish before applying settings from history.",
    "Pilihan dari riwayat tidak tersedia lagi di perangkat ini.": "Settings from this history entry are no longer available on this device.",
    "Model Spleeter (fp32/fp16), UVR 9482 (fp32/fp16), dan UVR 9703 fp16. ONNX Runtime Web 1.22.0 · WASM/WebGPU · 100% lokal di perangkat.": "Spleeter (fp32/fp16), UVR 9482 (fp32/fp16), and UVR 9703 fp16 models. ONNX Runtime Web 1.22.0 · WASM/WebGPU · 100% local on device.",

    /* Model Registry Descriptions, Specs & Chips */
    "Spleeter (2-stem mask vokal)": "Spleeter (2-stem vocal mask)",
    "MDX-Net (vokal)": "MDX-Net (vocals)",
    "FP16 (ringan)": "FP16 (lightweight)",
    "Ukuran berkas": "File size",
    "Jendela inferensi": "Inference window",
    "Komputasi sangat cepat & ringan (U-Net 2D). Ukuran unduhan terbesar; cocok untuk PC/Mac atau HP RAM lega.": "Very fast & lightweight compute (2D U-Net). Largest download size; great for PC/Mac or phones with ample RAM.",
    "Cepat · Serbaguna": "Fast · Versatile",
    "FP32 penuh": "Full FP32",
    "Komputasi Ringan · RAM Sedang": "Light Compute · Medium RAM",
    "Paling cepat & ringan di komputasi dengan ukuran setengah FP32 — ideal untuk HP Android/iPhone & proses cepat.": "Fastest & lightest compute at half the FP32 download size — ideal for Android/iPhone & quick runs.",
    "Tercepat · Ramah HP": "Fastest · Mobile-Friendly",
    "Bobot FP16 · I/O FP32": "FP16 Weights · FP32 I/O",
    "Komputasi Ringan · RAM Rendah": "Light Compute · Low RAM",
    "Pemisahan vokal lebih bersih dari Spleeter (MDX-Net FP32), komputasi menengah–berat.": "Cleaner vocal separation than Spleeter (MDX-Net FP32), medium–heavy compute.",
    "Vokal Bersih": "Clean Vocals",
    "Komputasi Menengah · RAM Sedang": "Medium Compute · Medium RAM",
    "Unduhan paling kecil (bundel lokal), vokal bersih MDX-Net, komputasi menengah — cocok untuk WebGPU HP/laptop.": "Smallest download (bundled locally), clean MDX-Net vocals, medium compute — great for mobile/laptop WebGPU.",
    "Vokal Bersih · Unduhan Kecil": "Clean Vocals · Small Download",
    "Komputasi Menengah · RAM Rendah": "Medium Compute · Low RAM",
    "Unduhan paling kecil (bundel lokal), vokal jernih untuk lagu pop/modern, komputasi menengah — cocok untuk WebGPU.": "Smallest download (bundled locally), crisp vocals for pop/modern tracks, medium compute — great for WebGPU.",
    "Vokal Jernih · Unduhan Kecil": "Crisp Vocals · Small Download",
    "Dua model ONNX internal, masukan float32 [2, split, 512, 1024]. Secara komputasi lebih cepat dari MDX-Net karena arsitektur U-Net 2D (STFT 4096, hop 1024, 1024 bin). Model kedua hanya menjadi pembanding mask vokal.": "Two internal ONNX models, float32 input [2, split, 512, 1024]. Computationally faster than MDX-Net thanks to 2D U-Net architecture (STFT 4096, hop 1024, 1024 bins). The second model is used strictly for vocal mask comparison.",
    "Bobot float16, tensor masukan tetap float32. Komputasi U-Net 2D yang sangat cepat dengan RAM jauh lebih hemat dibanding Spleeter FP32. Model pembanding internal membantu mask vokal, bukan menghasilkan file instrumental.": "Float16 weights with float32 input tensors. Very fast 2D U-Net compute using far less RAM than Spleeter FP32. The internal reference model refines the vocal mask rather than outputting an instrumental file.",
    "MDX-Net vokal FP32. n_fft 6144, dim_f 2048, dim_t 256, hop 1024, compensate 1,035. Komputasi lebih padat dari Spleeter, menghasilkan vokal lebih bersih. Denoise UVR (lintasan kedua) mati.": "MDX-Net FP32 vocal model. n_fft 6144, dim_f 2048, dim_t 256, hop 1024, compensate 1.035. Heavier compute than Spleeter for cleaner vocal isolation. Second-pass UVR denoise is off.",
    "MDX-Net vokal bobot float16 (setengah ukuran, input/output tetap float32). Lebih lambat dari Spleeter pada CPU, tetapi vokal lebih bersih dan cepat di WebGPU (iPhone/Android/PC).": "MDX-Net float16 weights (half download size, float32 input/output). Slower than Spleeter on CPU, but produces cleaner vocals and runs fast on WebGPU (iPhone/Android/PC).",
    "UVR_MDXNET_1_9703 vokal bobot float16 (n_fft 6144, dim_f 2048, compensate 1,03, input/output float32). Sering lebih bersih dari Spleeter untuk lagu pop/modern, optimal pada WebGPU HP maupun desktop.": "UVR_MDXNET_1_9703 float16 vocal model (n_fft 6144, dim_f 2048, compensate 1.03, float32 input/output). Often cleaner than Spleeter on pop/modern tracks, optimized for mobile and desktop WebGPU.",

    /* Library View */
    "Penyimpanan & Pustaka Media Lokal": "Local Storage & Media Library",
    "Memeriksa kapasitas penyimpanan lokal…": "Checking local storage capacity…",
    "Browser tidak melaporkan kuota penyimpanan lokal.": "This browser does not report local storage quota.",
    "Gagal memeriksa kuota penyimpanan perangkat.": "Failed to check device storage quota.",
    "Penyimpanan Persisten": "Persistent Storage",
    "Bersihkan Buffer": "Clear Buffers",
    "Sesi model & buffer sementara dibersihkan. Riwayat dan hasil unduhan tetap dipertahankan.": "Model session & temporary buffers cleared. History and downloads are kept.",
    "Ekspor Riwayat JSON": "Export History JSON",
    "Kelola Cache Model": "Manage Model Cache",
    "Hasil Sesi Ini": "This Session",
    "Riwayat Proses": "Processing History",
    "Antrean Batch": "Batch Queue",
    "Riwayat · Selesai": "History · Done",
    "Grid": "Grid",
    "Daftar": "List",
    "Belum ada media di kategori ini.": "No media items in this category yet.",
    "Belum ada media pada kategori ini. Pilih berkas di Vocal Studio atau jalankan pemrosesan untuk mengisi Media Library.": "No media in this category yet. Choose a file in Vocal Studio or run processing to populate Media Library.",

    /* Quick Action Bar */
    "Pilih berkas dulu.": "Choose a file first.",
    "Pilih berkas": "Choose file",
    "Aksi cepat proses": "Quick process actions",

    /* Guide Dialog */
    "Panduan dan Tentang": "Guide & About",
    "Workspace Music Remover v1.0.1": "Music Remover v1.0.1 Workspaces",
    "Pilih file audio/video lokal atau antrean batch langsung dari perangkat; pantau waveform audio; pilih model AI & 1–3 threads di Inspector; lalu ekspor audio atau video 100% client-side.": "Choose a local audio/video file or batch queue directly from your device; monitor the audio waveform; pick an AI model & 1–3 threads in the Inspector; then export audio or video 100% client-side.",
    "Kelola hasil sesi, riwayat pemrosesan, antrean batch, serta penyimpanan & buffer sementara dalam tampilan Grid atau Daftar.": "Manage session outputs, processing history, batch queues, and local storage & temporary buffers in Grid or List view.",
    "Tips Perangkat Mobile (HP & Tablet)": "Mobile Device Tips (Phone & Tablet)",
    "Biarkan layar menyala dan tab tetap terbuka selama proses; browser mobile dapat menangguhkan tab di latar belakang.": "Keep the screen awake and the tab open while processing; mobile browsers may suspend background tabs.",
    "Gunakan 1 atau 2 thread CPU serta segmen 2 menit untuk menjaga stabilitas RAM di ponsel.": "Use 1 or 2 CPU threads with 2-minute segments to keep RAM stable on phones.",
    "Bila proses terhenti, gunakan": "If processing is interrupted, use",
    "Kompatibilitas Ekspor Audio (AAC / M4A)": "Audio Export Compatibility (AAC / M4A)",
    "Memeriksa dukungan WebCodecs AudioEncoder (mp4a.40.2, 44.100 Hz)…": "Checking WebCodecs AudioEncoder support (mp4a.40.2, 44,100 Hz)…",
    "WebCodecs AudioEncoder AAC (mp4a.40.2, 44.100 Hz) tidak didukung pada browser/perangkat ini. Ekspor M4A dan penggantian audio video dinonaktifkan; ekspor WAV dan MP3 tetap tersedia.": "WebCodecs AAC AudioEncoder (mp4a.40.2, 44,100 Hz) is not supported on this browser/device. M4A export and video audio replacement are disabled; WAV and MP3 export remain available.",
    "WebCodecs AudioEncoder AAC (mp4a.40.2, 44.100 Hz) tidak didukung pada browser/perangkat ini. Ekspor M4A dan penggantian audio video dinonaktifkan; ekspor MP3 (dan WAV untuk sumber lossless) tetap tersedia.": "WebCodecs AAC AudioEncoder (mp4a.40.2, 44,100 Hz) is not supported on this browser/device. M4A export and video audio replacement are disabled; MP3 (and WAV for lossless sources) export remain available.",
    "Kesiapan Offline (Runtime & Model)": "Offline Readiness (Runtime & Models)",
    "Untuk menggunakan MusicRemover sepenuhnya secara offline, buka aplikasi saat online dan jalankan persiapan model serta runtime terlebih dahulu.": "To use Music Remover completely offline, open the app while online and prepare the runtime and models first.",
    "Siapkan Runtime Offline": "Prepare Offline Runtime",
    "Belum dicache": "Not cached",
    "Ya (Service Worker aktif)": "Yes (Service Worker active)",
    "Belum terpasang": "Not installed",
    "Model tersimpan": "Cached models",
    "Ada model di mr-models-v1": "Models cached in mr-models-v1",
    "Belum ada model di cache": "No models cached yet",
    "Siap proses offline": "Ready for offline processing",
    "Belum lengkap": "Incomplete",
    "Tentang": "About",
    "🔒 100% Diproses di perangkat · Tanpa upload ke server": "🔒 100% Processed on your device · Zero server uploads",
    "Pasang di HP & Bagikan": "Install App & Share",
    "Pasang Music Remover ke layar utama HP agar bisa dibuka cepat seperti aplikasi native, atau bagikan ke teman.": "Add Music Remover to your home screen for fast offline app-like access, or share with friends.",
    "Pasang di HP (Offline)": "Install App (Offline)",
    "Bagikan Web Ini": "Share This App",
    "Aplikasi sudah terpasang di perangkat ini.": "App is already installed on this device.",
    "Music Remover sedang dipasang ke perangkat Anda.": "Installing Music Remover to your device.",
    "Pemasangan dibatalkan. Anda bisa memasangnya lagi kapan saja.": "Installation cancelled. You can install it anytime.",
    "Di Safari iPhone/iPad: ketuk ikon Bagikan (Share) di bawah, lalu pilih Tambah ke Layar Utama.": "In iPhone/iPad Safari: tap the Share icon below, then choose Add to Home Screen.",
    "Buka menu browser (⋮) lalu pilih Tambahkan ke Layar Utama / Instal Aplikasi.": "Open the browser menu (⋮) and choose Add to Home Screen / Install App.",
    "Terima kasih sudah membagikan Music Remover!": "Thanks for sharing Music Remover!",
    "Tautan disalin ke clipboard!": "Link copied to clipboard!",
    "Music Remover versi 1.0.1.": "Music Remover version 1.0.1.",
    "ONNX Runtime Web 1.22.0 berlisensi MIT. Lisensi tiap model mengikuti pemilik modelnya masing-masing.": "ONNX Runtime Web 1.22.0 is MIT-licensed. Each AI model follows its respective upstream license.",

    /* Settings Dialog (Theme, Wake Lock, Notifications, Storage, Reset) */
    "1. Tampilan": "1. Appearance & Language",
    "Tema": "Theme",
    "Terang (Liquid Glass · bawaan)": "Light · Liquid Glass",
    "Terang · Liquid Glass": "Light · Liquid Glass",
    "Terang (Liquid Glass)": "Light (Liquid Glass)",
    "Gelap (Midnight Glass)": "Dark · Midnight Glass",
    "Gelap · Midnight Glass": "Dark · Midnight Glass",
    "Ikuti sistem perangkat": "Follow system",
    "Ikuti sistem": "Follow system",
    "Pakai Mode Hemat HP (Spleeter fp16 · 1 Thread)": "Use Mobile Low-RAM Mode (Spleeter fp16 · 1 Thread)",
    "Mode Hemat HP aktif (Spleeter fp16 · 1 thread · segmen 1 menit). Tekan Mulai Pisahkan Vokal untuk mencoba lagi.": "Mobile Low-RAM mode active (Spleeter fp16 · 1 thread · 1-min segments). Press Start Vocal Separation to try again.",
    "Tema terang Liquid Glass (bawaan) aktif terus, jernih di siang maupun malam.": "Light Liquid Glass theme (default) stays active, crisp day and night.",
    "Tema gelap Midnight Glass aktif terus untuk hemat daya layar OLED.": "Dark Midnight Glass theme stays active to save power on OLED displays.",
    "2. Pengalaman (Layar & Notifikasi)": "2. Experience (Screen & Notifications)",
    "Penahan layar aktif otomatis saat proses, batch, atau ekspor berjalan.": "Screen wake lock activates automatically while processing, batching, or exporting.",
    "Layar ditahan tetap menyala selama proses berjalan.": "Screen is kept awake while processing.",
    "Layar bisa mati sendiri saat proses panjang: browser ini belum mendukung penahan layar (Screen Wake Lock). Jangan kunci layar dan biarkan tab terbuka.": "Screen may sleep during long jobs: this browser does not support Screen Wake Lock. Keep the screen unlocked and tab open.",
    "Penahan layar dilepas oleh sistem (mis. tab tersembunyi atau baterai rendah). Akan dipasang lagi saat halaman aktif kembali.": "Screen wake lock was released by the system (e.g. hidden tab or low battery). It will re-enable when the page becomes active.",
    "Penahan layar ditolak browser. Proses tetap berjalan; jangan kunci layar sampai selesai.": "Screen wake lock was denied by the browser. Processing continues; keep the screen unlocked until finished.",
    "Beri tahu saat selesai": "Notify when finished",
    "Bawaan mati. Judul tab tetap berubah saat selesai bila tab sedang di background.": "Off by default. The tab title still updates on completion when running in the background.",
    "Aktif: getar dan bunyi pendek saat proses selesai.": "Enabled: vibration and a short tone when processing finishes.",
    "Notifikasi sistem juga aktif.": "System notifications are also enabled.",
    "Notifikasi sistem ditolak browser; hanya getar, bunyi, dan judul tab.": "System notifications denied by browser; using vibration, short tone, and tab title only.",
    "Proses selesai.": "Processing finished.",
    "3. Penyimpanan": "3. Storage",
    "Memeriksa penyimpanan…": "Checking storage…",
    "Penyimpanan persisten: aktif (browser tidak akan menghapus data otomatis saat ruang menipis).": "Persistent storage: active (the browser will not automatically evict data when space is low).",
    "Penyimpanan persisten: belum diberikan. Browser bisa menghapus data sementara bila ruang perangkat menipis; ekspor hasil setelah selesai.": "Persistent storage: not granted. The browser may clear temporary data if device storage runs low; export your results once finished.",
    "Penyimpanan persisten: tidak dapat diperiksa di browser ini.": "Persistent storage: cannot be checked in this browser.",
    "Penyimpanan persisten diberikan.": "Persistent storage granted.",
    "Browser tidak memberi izin persisten. Menambahkan web ini ke Layar Utama biasanya membantu.": "Browser did not grant persistent storage. Adding this web app to your Home Screen usually helps.",
    "Browser ini tidak mendukung permintaan penyimpanan persisten.": "This browser does not support persistent storage requests.",
    "Minta penyimpanan persisten": "Request persistent storage",
    "Hapus data model": "Clear model cache",
    "Model yang sudah diunduh akan dihapus dari perangkat dan diunduh ulang saat dipakai lagi. Riwayat dan pengaturan tidak dihapus.": "Downloaded models will be removed from this device and re-downloaded on next use. History and settings are kept.",
    "Tunggu sampai proses selesai sebelum menghapus data model.": "Wait for processing to finish before clearing model cache.",
    "Tunggu sampai pemrosesan selesai sebelum menghapus cache model.": "Wait for processing to finish before clearing model cache.",
    "Data model dihapus. Model diunduh ulang saat dibutuhkan.": "Model cache cleared. Models will re-download when needed.",
    "4. Lanjutan & Reset": "4. Advanced & Reset",
    "Performa, Model & Diagnostik": "Performance, Models & Diagnostics",
    "Atur WebGPU, pipeline DSP–GPU, thread CPU, segmen, dan uji banding.": "Configure WebGPU, DSP–GPU pipeline, CPU threads, segments, and benchmarks.",
    "Buka Performa": "Open Performance",
    "Reset pengaturan proses": "Reset processing settings",
    "Pengaturan proses (model, thread, panjang segmen) akan dikembalikan ke bawaan dan halaman dimuat ulang. Preset dan riwayat tidak dihapus.": "Processing settings (model, threads, segment length) will be reset to defaults and the page will reload. Presets and history are kept.",
    "Tunggu sampai proses selesai sebelum mereset pengaturan.": "Wait for processing to finish before resetting settings.",
    "Pengaturan direset. Memuat ulang…": "Settings reset. Reloading…",
    "Tunggu proses selesai dulu sebelum memuat ulang agar hasil tidak hilang.": "Wait for processing to finish before reloading so results are not lost.",
    "Ya, reset": "Yes, reset",

    /* Performance & Diagnostics Dialog */
    "Performa & Diagnostik": "Performance & Diagnostics",
    "1. Backend & Akselerasi GPU": "1. Backend & GPU Acceleration",
    "WebGPU (percepat dengan GPU)": "WebGPU (GPU acceleration)",
    "Memeriksa dukungan WebGPU…": "Checking WebGPU support…",
    "WebGPU nyala. Model memakai GPU; operator yang belum didukung GPU otomatis memakai WASM, dan bila GPU gagal sesi kembali ke WASM.": "WebGPU enabled. Model runs on GPU; unsupported ops automatically fall back to WASM, and if GPU fails the session falls back to WASM.",
    "WebGPU mati. Inferensi memakai WASM, jalur bawaan yang sudah teruji.": "WebGPU off. Inference runs on WASM (CPU), the tested default path.",
    "Mengubah saklar melepas model; model dimuat ulang saat proses dimulai.": "Toggling unloads the model; it reloads automatically when processing starts.",
    "Tidak bisa diubah saat proses berjalan.": "Cannot be changed while processing.",
    "Model dilepas karena pengaturan WebGPU berubah.": "Model unloaded because WebGPU settings changed.",
    "2. Pipeline Paralel DSP–GPU": "2. Parallel DSP–GPU Pipeline",
    "Mode cepat paralel DSP–GPU — Spleeter": "Fast parallel DSP–GPU mode — Spleeter",
    "Buffer paralel Spleeter (kedalaman pipeline)": "Spleeter parallel buffer (pipeline depth)",
    "3 jendela (cepat, bawaan)": "3 windows (fast, default)",
    "2 jendela (hemat memori)": "2 windows (memory-saving)",
    "Pilih 2 jendela bila tab mati di file sangat panjang.": "Choose 2 windows if the tab reloads on very long files.",
    "Khusus model Spleeter + WebGPU. Menjalankan STFT & ISTFT di dua Worker persisten paralel dengan GPU. Kualitas audio sama.": "For Spleeter + WebGPU. Runs STFT & ISTFT across two persistent Workers in parallel with the GPU. Identical audio quality.",
    "Mode cepat paralel DSP–GPU — UVR 9482 / 9703": "Fast parallel DSP–GPU mode — UVR 9482 / 9703",
    "Buffer paralel UVR (kedalaman pipeline)": "UVR parallel buffer (pipeline depth)",
    "3 chunk (cepat)": "3 chunks (fast)",
    "2 chunk (hemat memori, bawaan)": "2 chunks (memory-saving, default)",
    "Pilih 2 chunk (hemat memori) bila tab browser memuat ulang sendiri.": "Choose 2 chunks (memory-saving) if the browser tab reloads.",
    "Opsional untuk UVR 9482 / 9703 + WebGPU. Di iPhone/Safari disarankan mati (bawaan) agar GPU tidak macet di tengah lagu; selisih waktu <3%.": "Optional for UVR 9482 / 9703 + WebGPU. Off by default on iPhone/Safari to prevent mid-track GPU stalls (<3% speed difference).",
    "Aktif untuk model UVR + WebGPU. Menjalankan STFT & ISTFT chunk di dua Worker persisten paralel dengan GPU. Kualitas FP32 identik.": "Active for UVR + WebGPU. Runs STFT & ISTFT chunks across two persistent Workers in parallel with the GPU. Identical FP32 quality.",
    "3. Thread CPU & Panjang Segmen": "3. CPU Threads & Segment Length",
    "Jumlah thread CPU (WASM)": "CPU thread count (WASM)",
    "Potong hasil per bagian": "Split output into parts",
    "Menit per bagian (0,5 sampai 15)": "Minutes per part (0.5 to 15)",
    "4. Kontrol Sesi Model (Manual)": "4. Model Session Control (Manual)",
    "Opsional — model juga disiapkan otomatis saat menekan Mulai Pisahkan Vokal:": "Optional — models are also prepared automatically when pressing Start Vocal Separation:",
    "Siapkan model": "Prepare model",
    "Lepas model": "Unload model",
    "Tidak ada model aktif di RAM — dimuat otomatis saat proses dimulai (atau sudah dilepas otomatis saat pindah tab).": "No model active in RAM — loaded automatically when processing starts (or auto-released on tab switch).",
    "Worker model aktif di RAM. Tekan Lepas model untuk membebaskan memori.": "Model worker active in RAM. Press Unload model to free memory.",
    "Sedang menyiapkan atau memproses model…": "Preparing or running model…",
    "Model berubah. Model baru dimuat otomatis (dari cache browser bila ada) saat proses dimulai, atau tekan Siapkan model.": "Model changed. The new model loads automatically (from browser cache if present) on start, or press Prepare model.",
    "Jumlah thread berubah. Sesi dibuat ulang otomatis saat proses dimulai, atau tekan Siapkan model (WASM hanya bisa diatur saat sesi dibuat).": "Thread count changed. Session recreates automatically on start, or press Prepare model (WASM threads can only be set at session creation).",
    "Model aktif": "Active model",
    "Ganti pilihan model pemisah vokal di": "Switch the vocal separation model in",
    "untuk melihat detail teknis model lainnya.": "to view technical specifications of other models.",
    "Manajemen Cache Per Model (": "Per-Model Cache Management (",
    "Hapus cache model tertentu tanpa menghapus aset bundel repositori, runtime ONNX WASM, atau cache aplikasi lain.": "Delete a specific model cache without removing repository assets, ONNX WASM runtime, or other app caches.",
    "Laporan Runtime & First-Process": "Runtime & First-Process Report",
    "Belum ada data. Siapkan model untuk melihat konfigurasi aktual.": "No data yet. Prepare a model to view the active configuration.",
    "Salin laporan": "Copy report",
    "Tersalin": "Copied",
    "Uji Banding WASM vs WebGPU": "WASM vs WebGPU Benchmark",
    "Uji banding WASM dan WebGPU (15 detik)": "Benchmark WASM vs WebGPU (15 seconds)",
    "Menjalankan 15 detik dari tengah berkas yang dipilih, dengan WASM lalu WebGPU, dan membandingkan waktu serta kemiripan hasil. Model dimuat ulang setelah uji.": "Runs 15 seconds from the middle of the selected file on WASM then WebGPU, comparing speed and output similarity. The model reloads afterward.",
    "Pilih berkas audio dulu; uji memakai 15 detik dari tengah berkas.": "Choose an audio file first; the benchmark runs 15 seconds from the middle of the file.",
    "Uji banding selesai. Model dimuat ulang saat proses dimulai.": "Benchmark finished. The model will reload when processing starts.",
    "Riwayat Error Sesi": "Session Error History",
    "Bersihkan": "Clear",
    "Belum ada error pada sesi ini.": "No errors in this session yet.",

    /* Friendly Errors & Runtime Warnings */
    "Memori perangkat habis. Tutup tab/aplikasi lain, muat ulang halaman, pakai 1 thread dan segmen lebih pendek (mis. 1 menit), lalu coba lagi.": "Device ran out of memory. Close other tabs/apps, reload the page, use 1 thread and shorter segments (e.g. 1 min), then try again.",
    "Ruang penyimpanan browser tidak cukup. Hapus berkas besar di perangkat, ekspor hasil yang sudah ada, lalu muat ulang dan coba lagi.": "Not enough browser storage space. Delete large files on your device, export existing results, then reload and try again.",
    "Format berkas tidak bisa dibaca. Coba ubah ke MP3, M4A/AAC, WAV, atau MP4/MOV standar, lalu pilih ulang.": "File format could not be read. Convert to standard MP3, M4A/AAC, WAV, or MP4/MOV and select it again.",
    "Koneksi internet sedang lambat atau terputus saat mengunduh berkas model. Tunggu sebentar lalu coba lagi saat koneksi stabil.": "Internet connection is slow or dropped while downloading model files. Please wait and try again on a stable connection.",
    "Ukuran WAV melampaui batas 4 GB standar RIFF 32-bit. Gunakan fitur pecah segmen atau format M4A/MP3.": "WAV size exceeds the 4 GB 32-bit RIFF limit. Use split segments or M4A/MP3 format.",
    "Encoder MP3 lokal gagal dimuat. Pastikan berkas lib/lame.min.js tersedia atau muat ulang aplikasi.": "Local MP3 encoder failed to load. Ensure lib/lame.min.js is available or reload the app.",
    "Bukan HTTPS. Buka aplikasi melalui alamat HTTPS agar semua fitur audio berjalan optimal.": "Not HTTPS. Open the app over HTTPS for full audio feature support.",
    "Mode multi-thread belum aktif (1 thread). Muat ulang halaman lewat HTTPS untuk kecepatan penuh.": "Multi-thread mode is not active (1 thread). Reload over HTTPS for full speed.",
    "Halaman berada di dalam frame; multi-thread mungkin tidak tersedia.": "Page is inside a frame; multi-threading may be unavailable.",
    "Model gagal disiapkan.": "Failed to prepare model.",
    "Pemuatan model dibatalkan.": "Model loading cancelled.",
    "Persiapan model dibatalkan.": "Model preparation cancelled.",
    "Unduhan dibatalkan.": "Download cancelled.",
    "Unduhan model tidak utuh atau korup. Coba tekan Mulai lagi agar diunduh ulang.": "Model download was incomplete or corrupted. Press Start again to re-download.",
    "Pengaturan atau berkas berubah sejak proses dihentikan; lanjutkan tidak tersedia. Mulai dari awal.": "Settings or file changed since stopping; resume is unavailable. Starting from the beginning.",
    "WebGPU terputus di tengah proses; otomatis melanjutkan dengan WASM agar hasil tetap selesai.": "WebGPU disconnected mid-run; automatically continuing on WASM so processing finishes.",
    "WebGPU terputus; otomatis beralih ke WASM dan melanjutkan proses…": "WebGPU disconnected; automatically switching to WASM and resuming…",
    "WebGPU gagal saat inferensi, jadi saklar dimatikan otomatis. Tekan Lanjutkan atau Proses lagi untuk memakai WASM.": "WebGPU failed during inference, so the toggle was switched off automatically. Press Resume or Process again to use WASM.",
    "Berhenti karena gagal. Bagian yang sudah selesai tidak dihapus; Worker dibersihkan dan model dimuat ulang saat dilanjutkan.": "Stopped due to an error. Completed parts were kept; Workers were reset and the model will reload on resume.",
    "Berkas ini tidak punya trek audio.": "This file has no audio track.",

    /* Dynamic Pipeline & Preset & Status Common Messages */
    "Mempercepat proses Spleeter + WebGPU dengan menjalankan olah audio (STFT/ISTFT) paralel bersama GPU — kualitas audio tetap sama.": "Speeds up Spleeter + WebGPU by running audio DSP (STFT/ISTFT) in parallel with the GPU — identical audio quality.",
    "Mempercepat proses Spleeter + WebGPU dengan menjalankan olah audio (STFT/ISTFT) paralel bersama GPU — kualitas audio tetap sama. Aman dipakai di HP modern; jika file sangat panjang terasa berat, turunkan ke 2 jendela atau matikan.": "Speeds up Spleeter + WebGPU by running audio DSP (STFT/ISTFT) in parallel with the GPU — identical audio quality. Safe on modern phones; if very long files feel heavy, switch to 2 windows or turn off.",
    "Mempercepat proses Spleeter + WebGPU dengan menjalankan olah audio (STFT/ISTFT) paralel bersama GPU di dua Worker persisten — kualitas audio tetap sama.": "Speeds up Spleeter + WebGPU by running audio DSP (STFT/ISTFT) in parallel with the GPU across two persistent Workers — identical audio quality.",
    "Mempercepat proses UVR 9482 / 9703 + WebGPU dengan menjalankan olah audio (STFT/ISTFT) paralel bersama GPU — kualitas audio tetap sama.": "Speeds up UVR 9482 / 9703 + WebGPU by running audio DSP (STFT/ISTFT) in parallel with the GPU — identical audio quality.",
    "Mempercepat proses UVR 9482 / 9703 + WebGPU dengan menjalankan olah audio (STFT/ISTFT) paralel bersama GPU — kualitas audio tetap sama. Bawaan mobile mati demi stabilitas di HP RAM/GPU terbatas, namun aman dicoba nyalakan di HP modern; matikan kembali jika proses terasa berat atau macet.": "Speeds up UVR 9482 / 9703 + WebGPU by running audio DSP (STFT/ISTFT) in parallel with the GPU — identical audio quality. Off by default on mobile for low-RAM stability, but safe to enable on modern phones; turn off if processing slows or stalls.",
    "Mempercepat proses UVR 9482 / 9703 + WebGPU dengan menjalankan olah audio (STFT/ISTFT) paralel bersama GPU di dua Worker persisten — kualitas audio tetap sama.": "Speeds up UVR 9482 / 9703 + WebGPU by running audio DSP (STFT/ISTFT) in parallel with the GPU across two persistent Workers — identical audio quality.",
    "Mode manual aktif. Pilih preset tersimpan, atau tekan Buat preset untuk menyimpan setelan ini.": "Manual mode active. Choose a saved preset, or click New to save these settings.",
    "Belum ada preset tersimpan. Atur model & performa sesuai kebutuhan, lalu tekan Buat preset.": "No saved presets yet. Configure your model & performance settings, then click New.",
    "Siap memproses": "Ready to process",
    "Memproses…": "Processing…",
    "Menyiapkan model…": "Preparing model…",
    "Pemanasan WebGPU (sekali per sesi model)…": "Warming up WebGPU (once per model session)…",
    "Audio siap. Tekan Mulai Pisahkan Vokal.": "Audio ready. Press Start Vocal Separation.",
    "Model siap. Siap melanjutkan atau mengulang pemrosesan audio.": "Model ready. Ready to resume or re-run vocal separation.",
    "Selesai": "Done",
    "Siap": "Ready",
    "Aktif": "Active",
    "Mati": "Off",
    "Nyala": "On",
    "Putar": "Play",
    "Jeda": "Pause",
    "Unduh": "Download",
    "Buka": "Open"
  };

  function trUnits(v) {
    return String(v || "")
      .replace(/\bmenit\b/gi, "min")
      .replace(/\bdetik\b|\bdtk\b/gi, "sec")
      .replace(/\bjam\b/gi, "hr")
      .replace(/\bmnt\b/gi, "min");
  }

  /* Ordered pattern replacements for parameterized Indonesian dynamic text -> English. */
  var PATTERNS_EN = [
    /* Theme dynamic descriptions & button tooltips */
    [/^Ikuti sistem perangkat \(saat ini (.+?)\)\.?$/i, function (_, cur) {
      var c = cur.replace(/gelap Midnight Glass/i, "Dark Midnight Glass").replace(/terang Liquid Glass/i, "Light Liquid Glass");
      return "Follows device system theme (currently " + c + ").";
    }],
    [/^Tema:\s*(.+?)\s*\(klik untuk (.+?)\)$/i, function (_, cur, next) {
      return "Theme: " + (EXACT_EN[cur.trim()] || cur) + " (click for " + (EXACT_EN[next.trim()] || next) + ")";
    }],
    [/^Ganti ke tema\s+(.+)$/i, function (_, next) {
      return "Switch to " + (EXACT_EN[next.trim()] || next) + " theme";
    }],

    /* Storage quota & Media Library storage line */
    [/^Penyimpanan:\s*terpakai\s+(.+?)\s+dari kuota\s+(.+?)\.?$/i, "Storage: $1 used of $2 quota."],
    [/^Terpakai\s+(.+?)\s+dari\s+(.+?)\s*·\s*Penyimpanan persisten aktif\.$/i, "Used $1 of $2 · Persistent storage active."],
    [/^Terpakai\s+(.+?)\s+dari\s+(.+?)\s*·\s*Mode sementara \(aktifkan persisten agar browser tidak membersihkan cache otomatis\)\.$/i, "Used $1 of $2 · Temporary mode (enable persistent storage so the browser does not auto-clear cache)."],
    [/^(.+?)\s*·\s*Penyimpanan persisten aktif\.$/i, "$1 · Persistent storage active."],
    [/^(.+?)\s*·\s*Mode sementara \(aktifkan persisten agar browser tidak membersihkan cache otomatis\)\.$/i, "$1 · Temporary mode (enable persistent storage so the browser does not auto-clear cache)."],

    /* Active settings summary pill & preset status */
    [/^Aktif:\s*(.+?)\s*·\s*(\d+)\s*thread\s*·\s*Segmen\s*(.+?)\s*·\s*(.+)$/i, function (_, perf, th, seg, sess) {
      var p = perf
        .replace(/Pipeline (\d+) jendela/i, "Pipeline $1 windows")
        .replace(/Pipeline (\d+) chunk/i, "Pipeline $1 chunks")
        .replace(/Pipeline mati/i, "Pipeline off");
      var sg = trUnits(seg.replace(/Tanpa pecah \(satu hasil utuh\)/i, "No split").replace(/Tanpa pecah/i, "No split"));
      var ss = sess
        .replace(/Sesi belum dimuat/i, "Session not loaded")
        .replace(/Sesi siap \((.+?)\)/i, "Session ready ($1)")
        .replace(/Memproses…/i, "Processing…");
      return "Active: " + p + " · " + th + " thread" + (Number(th) > 1 ? "s" : "") + " · Segment " + sg + " · " + ss;
    }],
    [/^Preset (.+?) aktif:\s*(.+?)\s*·\s*(\d+)\s*thread\s*·\s*Segmen\s*(.+?)\.$/i, function (_, name, mid, th, seg) {
      return "Preset " + name + " active: " + mid.replace(/Pipeline (\d+) jendela/i, "Pipeline $1 windows").replace(/Pipeline (\d+) chunk/i, "Pipeline $1 chunks").replace(/Pipeline mati/i, "Pipeline off")
        + " · " + th + " thread" + (Number(th) > 1 ? "s" : "") + " · Segment " + trUnits(seg.replace(/Tanpa pecah.*/i, "No split")) + ".";
    }],

    /* Segment split notes (app.js & index.html) */
    [/^Tanpa pecah: seluruh audio digabung menjadi satu hasil utuh \(disimpan sementara di penyimpanan lokal sebelum diekspor\)\. Agar RAM tetap hemat dan kualitas tidak berubah, pemrosesan model tetap berjalan per jendela internal (.+?)\. Untuk file sangat panjang\/besar, mode pecah lebih aman bagi memori dan ruang penyimpanan\.$/, function (_, w) {
      return "No split: the entire audio is kept as one continuous result (stored temporarily in local storage before export). To keep RAM low and preserve quality, model inference still runs in internal " + trUnits(w) + " windows. For very long/large files, split mode is safer for memory and storage.";
    }],
    [/^Tanpa pecah: satu hasil WAV utuh untuk seluruh audio\. Demi membatasi RAM dan menjaga kualitas, inferensi model tetap berjalan dalam jendela internal (.+?); ini tidak mengubah presisi atau kualitas model\. Satu file hasil yang sangat besar tetap dapat membebani penyimpanan dan memori\.$/, function (_, w) {
      return "No split: a single continuous WAV output for the entire audio. To limit RAM and preserve quality, model inference still runs in internal " + trUnits(w) + " windows; this does not change model precision or quality. A very large single file can still strain storage and memory.";
    }],
    [/^Panjang hasil per bagian (.+?)\. Perkiraan ruang sementara sekitar (\d+) MB per bagian \(disimpan di OPFS\/IndexedDB agar RAM tetap ringan\)\. Jendela pemrosesan internal tetap (.+?) dengan kualitas audio yang sama\.$/, function (_, dur, mb, w) {
      return "Part length " + trUnits(dur) + ". Estimated temporary space ~" + mb + " MB per part (stored in OPFS/IndexedDB to keep RAM light). Internal inference window remains " + trUnits(w) + " with identical audio quality.";
    }],
    [/^Panjang hasil per bagian (.+?)\. Perkiraan WAV sekitar (.+?) MB\. Hasil disimpan ke OPFS, lalu IndexedDB bila OPFS gagal; memori hanya fallback terakhir dengan batas\. Jendela inferensi internal tetap (.+?) agar penggunaan RAM terkendali\.$/, function (_, dur, mb, w) {
      return "Part length " + trUnits(dur) + ". Estimated WAV size ~" + mb + " MB. Results are stored in OPFS, falling back to IndexedDB if needed; RAM is a last-resort fallback. Internal inference window remains " + trUnits(w) + " to keep RAM controlled.";
    }],
    [/^Tips stabilitas: 'Tanpa pecah' (?:menyimpan seluruh hasil sekaligus|menahan seluruh hasil di memori sekaligus)\. Untuk audio panjang di (?:HP\/tablet|iPhone), segmen 1–2 menit lebih aman\.$/, "Stability tip: 'No split' holds the entire output at once. For long audio on phones/tablets, 1–2 minute segments are safer."],

    /* WebGPU & Thread notes */
    [/^WebGPU nyala\. Model memakai GPU; operator yang belum didukung GPU otomatis memakai WASM, dan bila GPU gagal sesi kembali ke WASM\. Mengubah saklar melepas model; model dimuat ulang saat proses dimulai\.( Tidak bisa diubah saat proses berjalan\.)?$/, function (_, lock) {
      return "WebGPU enabled. Model runs on GPU; unsupported ops automatically fall back to WASM, and if GPU fails the session falls back to WASM. Toggling unloads the model; it reloads on next run." + (lock ? " Cannot be changed while processing." : "");
    }],
    [/^WebGPU mati\. Inferensi memakai WASM, jalur bawaan yang sudah teruji\. Mengubah saklar melepas model; model dimuat ulang saat proses dimulai\.( Tidak bisa diubah saat proses berjalan\.)?$/, function (_, lock) {
      return "WebGPU off. Inference runs on WASM (CPU), the tested default path. Toggling unloads the model; it reloads on next run." + (lock ? " Cannot be changed while processing." : "");
    }],
    [/^WebGPU tidak tersedia:\s*(.+?)\s*Inferensi memakai WASM\.$/, function (_, reason) {
      var r = reason
        .replace(/halaman harus dibuka lewat https\./i, "page must be opened over HTTPS.")
        .replace(/browser ini belum mendukung WebGPU \(di iPhone butuh iOS\/Safari yang lebih baru\)\./i, "this browser does not support WebGPU (iPhone requires a newer iOS/Safari).")
        .replace(/pengecekan GPU melewati batas waktu\./i, "GPU check timed out.")
        .replace(/browser tidak menemukan GPU yang bisa dipakai\./i, "no usable GPU adapter found.")
        .replace(/pengecekan gagal/i, "check failed");
      return "WebGPU unavailable: " + r + " Inference uses WASM.";
    }],
    [/^(.+?)\s+threads tersedia\. Browser melaporkan (\d+) logical processor; hasil kecepatan dan suhu bergantung perangkat\.$/i, "$1 threads available. Browser reports $2 logical processors; speed and thermals depend on your device."],
    [/^(.+?)\s+tetap tersedia\. Tanpa isolasi lintas-origin\/SharedArrayBuffer, WASM hanya dapat mengaktifkan 1 thread; pilihan pengguna tetap tersimpan dan tidak mengubah kualitas model\.$/i, "$1 remains available. Without cross-origin isolation / SharedArrayBuffer, WASM is limited to 1 thread; your choice is saved and does not affect model quality."],

    /* WebCodecs AAC Compatibility */
    [/^WebCodecs AudioEncoder \(mp4a\.40\.2, 44\.100 Hz\) didukung pada browser ini untuk bitrate:\s*(.+)$/i, "WebCodecs AudioEncoder (mp4a.40.2, 44,100 Hz) is supported on this browser for bitrates: $1"],

    /* Model Info, Cache & Offline Status */
    [/^Sumber:$/i, "Source:"],
    [/^Kualitas:$/i, "Quality:"],
    [/^Presisi:$/i, "Precision:"],
    [/^Ukuran:$/i, "Size:"],
    [/^Memori:$/i, "Memory:"],
    [/^(.+?)\s*·\s*COI Aktif$/i, "$1 · COI Active"],
    [/^(.+?)\s*·\s*COI Nonaktif$/i, "$1 · COI Inactive"],
    [/^Unduh otomatis saat mulai$/i, "Auto-download on start"],
    [/^Unduh otomatis sekali$/i, "Auto-downloads once"],
    [/^Normalisasi Volume Vokal$/i, "Normalize Vocal Volume"],
    [/^Simpan ke Galeri \/ Bagikan$/i, "Save to Gallery / Share"],
    [/^Hapus semua model$/i, "Delete all models"],
    [/^Ya, hapus semua$/i, "Yes, delete all"],
    [/^Belum ada model tersimpan di perangkat\.$/i, "No models cached on this device yet."],
    [/^Semua model yang tersimpan di perangkat akan dihapus dan diunduh ulang saat dipakai lagi\. Riwayat dan pengaturan tidak dihapus\.$/i, "All cached models on this device will be removed and re-downloaded when used again. History and settings are kept."],
    [/^Volume vokal dinormalisasi ke (\d+)% \(aman tanpa clipping\)\.$/i, "Vocal volume normalized to $1% (safe, no clipping)."],
    [/^Volume vokal sudah optimal \((\d+)%\)\.$/i, "Vocal volume is already optimal ($1%)."],
    [/^File cukup panjang \((.+?)\)\. Di HP, disarankan pakai Potong Rentang \(Trim\) agar lebih cepat & hemat RAM\.$/i, "Long file ($1). On mobile, consider using Trim Range for faster processing & lower RAM."],
    [/^Dibuka dari browser aplikasi\? Untuk hasil tercepat & unduhan lancar, buka di Chrome atau Safari\.$/i, "Opened inside an app? For fastest processing & smooth downloads, open in Chrome or Safari."],
    [/^Ketuk ikon menu \(⋮ atau ⋯\) di pojok kanan atas lalu pilih "Buka di browser eksternal" atau "Buka di Safari"\.$/i, "Tap the menu icon (⋮ or ⋯) at the top right and choose \"Open in external browser\" or \"Open in Safari\"."],
    [/^Sumber:\s*Unduh HuggingFace$/i, "Source: HuggingFace Download"],
    [/^Sumber:\s*Bundel lokal$/i, "Source: Bundled locally"],
    [/^Kualitas:\s*(.+)$/i, function (_, v) { return "Quality: " + (EXACT_EN[v.trim()] || v); }],
    [/^Presisi:\s*(.+)$/i, function (_, v) { return "Precision: " + (EXACT_EN[v.trim()] || v); }],
    [/^Ukuran:\s*(.+)$/i, "Size: $1"],
    [/^Beban:\s*(.+)$/i, function (_, v) { return "Load: " + (EXACT_EN[v.trim()] || v); }],
    [/^Perkiraan waktu:\s*(.+)$/i, function (_, v) { return "Estimated time: " + trUnits(v); }],
    [/^Perkiraan waktu proses ±(.+)$/i, function (_, rest) {
      return "Estimated processing time ±" + trUnits(rest)
        .replace(/proses sebelumnya pada model dan thread ini/gi, "previous runs on this model and thread count")
        .replace(/ukuran hasil WAV sekitar/gi, "estimated WAV output size")
        .replace(/Hanya perkiraan; waktu nyata bergantung suhu dan beban perangkat\./gi, "Estimate only; actual time depends on device temperature and load.");
    }],
    [/^Siap di memori · (.+)$/i, "Loaded in memory · $1"],
    [/^Sesi aktif di RAM\/GPU:\s*(.+)$/i, "Active session in RAM/GPU: $1"],
    [/^(.+?)\s+sudah tersimpan aman di perangkat dan siap dipakai offline\.$/i, "$1 is cached safely on your device and ready for offline use."],
    [/^(.+?)\s+sudah terverifikasi SHA-256 di cache perangkat dan siap dipakai offline\.$/i, "$1 is SHA-256 verified in device cache and ready offline."],
    [/^(.+?)\s*\((.+?)\)\s*akan diunduh otomatis sekali saat pertama kali proses dimulai, lalu tersimpan di perangkat\.$/i, "$1 ($2) will download automatically once when you first start processing, then stay saved on your device."],
    [/^(.+?)\s*\((.+?)\)\s*sudah tersedia di aplikasi dan siap langsung digunakan\.$/i, "$1 ($2) is built into the app and ready to use right away."],
    [/^(.+?)\s*\((.+?)\)\s*tidak dibundel di repo; akan diunduh dari HuggingFace & diverifikasi SHA-256 saat proses dimulai\.$/i, "$1 ($2) is not bundled in the repo; it will download from HuggingFace & be SHA-256 verified when processing starts."],
    [/^(.+?)\s*\((.+?)\)\s*dibundel lokal di repo; siap dimuat langsung saat proses dimulai\.$/i, "$1 ($2) is bundled locally in the repo; ready to load immediately when processing starts."],
    [/^Cache untuk (.+?) dihapus dari (.+?)\.?$/i, "Cache for $1 removed from $2."],
    [/^Gagal menghapus cache (.+)$/i, "Failed to delete cache $1"],
    [/^Gagal menghapus data model:\s*(.+)$/i, "Failed to clear model cache: $1"],
    [/^Model tersimpan di perangkat:\s*(.+)$/i, "Models cached on device: $1"],
    [/^Menyiapkan runtime\s*(.*)$/i, "Preparing runtime $1"],
    [/^(.+?)\s*\((\d+)\s*berkas\) berhasil dicache untuk penggunaan offline\.$/i, "$1 ($2 files) cached for offline use."],
    [/^(.+?)\s*\((\d+)\s*berkas\) sudah tersimpan di cache offline\.$/i, "$1 ($2 files) already stored in offline cache."],
    [/^Gagal menyiapkan runtime offline:\s*(.+)$/i, function (_, msg) {
      return "Failed to prepare offline runtime: " + msg.replace(/Pastikan perangkat sedang online\./i, "Make sure your device is online.");
    }],

    /* Waveform, Library, Queue, Results & Parts */
    [/^Berkas besar \((.+?)\) — pratinjau waveform dilewati untuk menjaga RAM perangkat\. Pemrosesan & seek tetap aktif\.$/i, "Large file ($1) — waveform preview skipped to save device RAM. Processing & seeking remain active."],
    [/^Hasil Vokal #(\d+)$/i, "Vocal Output #$1"],
    [/^Hasil Vokal · Bag\.\s*(\d+)$/i, "Vocal Output · Part $1"],
    [/^Antrean #(\d+)$/i, "Queue #$1"],
    [/^Riwayat · (.+)$/i, function (_, v) { return "History · " + (EXACT_EN[v.trim()] || v); }],
    [/^Lanjutkan Proses \(Bagian (.+?)\)$/i, "Resume Processing (Part $1)"],
    [/^Unduh WAV bagian (\d+)$/i, "Download WAV part $1"],
    [/^Memproses bagian (\d+)\s*\/\s*(\d+)(.*)$/i, "Processing part $1/$2$3"],
    [/^Bagian (\d+)\s*\/\s*(\d+)(.*)$/i, "Part $1/$2$3"],
    [/^Bagian 1–(\d+) tersimpan\. Tekan 'Lanjutkan dari bagian terakhir' untuk meneruskan dengan model dan pengaturan yang sama; hasilnya identik dengan proses tanpa henti\.$/i, "Parts 1–$1 saved. Press 'Resume from last part' to continue with the same model and settings; output is identical to an uninterrupted run."],
    [/^(\d+) bagian selesai$/i, "$1 parts done"],
    [/^(\d+) item$/i, "$1 items"],
    [/^Selesai dalam (.+)$/i, function (_, v) { return "Finished in " + trUnits(v); }],
    [/^Format sumber:\s*(.+)$/i, "Source format: $1"],
    [/^Bitrate ekspor\s+(.+)$/i, "Export bitrate $1"],
    [/^Akan mengunduh (.+)$/i, function (_, v) { return "Will download " + v.replace(/file vokal/gi, "vocal files").replace(/tiap file sekitar/gi, "each file ~").replace(/menit/gi, "min").replace(/detik/gi, "sec"); }],
    [/^Info ekspor: AAC (.+)$/i, function (_, v) { return "Export info: AAC " + v.replace(/audio asli/gi, "original audio"); }],
    [/^Ekspor dihentikan \((.+)\)\.?$/i, "Export stopped ($1)."],
    [/^Ketuk 'Yakin hapus\?' sekali lagi dalam 4 detik untuk menghapus preset (.+)$/i, "Tap 'Confirm delete?' again within 4 seconds to delete preset $1"],
    [/^Nama preset '(.+?)' sudah dipakai preset lain\. Gunakan nama berbeda\.$/i, "Preset name '$1' is already in use. Choose a different name."],
    [/^Preset sudah penuh \(maksimal (\d+)\)\. Hapus salah satu dulu\.$/i, "Preset limit reached (max $1). Delete one first."],
    [/^Pengaturan dipakai dari riwayat:\s*(.+)$/i, "Settings applied from history: $1"],
    [/^Berkas dilewati \(bukan audio\/video\):\s*(.+)$/i, "Skipped file (not audio/video): $1"],
    [/^Otomatis beralih ke WASM dari bagian (\d+) tanpa mengulang dari awal\.$/i, "Automatically switching to WASM from part $1 without restarting."],
    [/^Memulihkan sesi model ke WASM untuk bagian (\d+)…$/i, "Restoring model session to WASM for part $1…"],
    [/^Memproses seluruh durasi berkas \((.+?)\)\.$/i, "Processing full file duration ($1)."],
    [/^Rentang proses aktif:\s*(.+?)\s*–\s*(.+?)\s*\((.+?)\)\.$/i, "Active process range: $1 – $2 ($3)."],
    [/^Siap offline \(cache\)$/i, "Ready offline (cached)"],
    [/^Tersimpan \(cache\)$/i, "Saved (cached)"],
    [/^Belum diunduh$/i, "Not downloaded"],
    [/^Hapus cache$/i, "Delete cache"]
  ];

  function translateText(raw, targetLang) {
    var lang = targetLang || currentLang;
    if (lang !== "en" || !raw) return raw;
    var norm = raw.replace(/\s+/g, " ").trim();
    if (!norm) return raw;
    var lead = /^\s/.test(raw) ? " " : "";
    var trail = /\s$/.test(raw) ? " " : "";
    if (Object.prototype.hasOwnProperty.call(EXACT_EN, norm)) {
      return lead + EXACT_EN[norm] + trail;
    }
    for (var i = 0; i < PATTERNS_EN.length; i++) {
      var pat = PATTERNS_EN[i];
      if (pat[0].test(norm)) {
        var replaced = norm.replace(pat[0], pat[1]);
        if (replaced !== norm) return lead + replaced + trail;
      }
    }
    return raw;
  }

  function shouldSkipElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS[el.tagName]) return true;
    if (el.id && SKIP_IDS[el.id]) return true;
    if (el.getAttribute && el.getAttribute("translate") === "no") return true;
    if (el.classList) {
      for (var i = 0; i < SKIP_CLASSES.length; i++) {
        if (el.classList.contains(SKIP_CLASSES[i])) return true;
      }
    }
    return false;
  }

  function processTextNode(node) {
    if (!node || node.nodeType !== 3) return;
    var parent = node.parentElement;
    var cur = parent;
    while (cur) {
      if (shouldSkipElement(cur)) return;
      cur = cur.parentElement;
    }
    var val = node.nodeValue;
    if (!val || !val.trim()) return;

    if (currentLang === "en") {
      var base = origText ? origText.get(node) : null;
      if (base == null) {
        base = val;
        if (origText) origText.set(node, base);
      } else {
        /* If app JS updated textContent with a new Indonesian string while in EN mode, refresh base. */
        var expectedEn = translateText(base, "en");
        if (val !== expectedEn && val !== base) {
          base = val;
          if (origText) origText.set(node, base);
        }
      }
      var nextVal = translateText(base, "en");
      if (nextVal !== val) node.nodeValue = nextVal;
    } else if (origText && origText.has(node)) {
      var savedId = origText.get(node);
      if (savedId != null && node.nodeValue !== savedId) {
        /* Only restore if current nodeValue still matches the translated English version. */
        if (node.nodeValue === translateText(savedId, "en")) {
          node.nodeValue = savedId;
        } else {
          origText.set(node, node.nodeValue);
        }
      }
    }
  }

  var TRANS_ATTRS = ["aria-label", "title", "placeholder"];
  function processElementAttrs(el) {
    if (!el || el.nodeType !== 1 || shouldSkipElement(el)) return;
    var map = origAttrs ? origAttrs.get(el) : null;
    for (var i = 0; i < TRANS_ATTRS.length; i++) {
      var attr = TRANS_ATTRS[i];
      if (!el.hasAttribute(attr)) continue;
      var val = el.getAttribute(attr);
      if (!val || !val.trim()) continue;
      if (currentLang === "en") {
        if (!map && origAttrs) { map = {}; origAttrs.set(el, map); }
        var base = map && map[attr] != null ? map[attr] : val;
        if (map && map[attr] == null) map[attr] = base;
        else if (map && val !== translateText(base, "en") && val !== base) { base = val; map[attr] = base; }
        var tr = translateText(base, "en");
        if (tr !== val) el.setAttribute(attr, tr);
      } else if (map && map[attr] != null) {
        if (val === translateText(map[attr], "en")) el.setAttribute(attr, map[attr]);
        else map[attr] = val;
      }
    }
  }

  function walkAndApply(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      processTextNode(node);
      return;
    }
    if (node.nodeType !== 1) return;
    if (shouldSkipElement(node)) return;
    processElementAttrs(node);
    var child = node.firstChild;
    while (child) {
      walkAndApply(child);
      child = child.nextSibling;
    }
  }

  function syncLangControls() {
    if (typeof document === "undefined") return;
    document.documentElement.lang = currentLang;
    var codeEl = document.getElementById("topbarLangCode");
    if (codeEl) codeEl.textContent = currentLang === "en" ? "EN" : "ID";
    var btn = document.getElementById("topbarLang");
    if (btn) {
      btn.setAttribute("aria-label", currentLang === "en" ? "Switch language (English / Indonesia)" : "Ganti bahasa (Indonesia / English)");
      btn.setAttribute("title", currentLang === "en" ? "Language: English (click for Indonesia)" : "Bahasa: Indonesia (klik untuk English)");
    }
    var sel = document.getElementById("langPref");
    if (sel && sel.value !== currentLang) sel.value = currentLang;
  }

  function applyDom() {
    if (typeof document === "undefined" || !document.body) return;
    applying = true;
    try {
      syncLangControls();
      walkAndApply(document.body);
    } finally {
      applying = false;
    }
  }

  function startObserver() {
    if (observer || typeof MutationObserver !== "function" || typeof document === "undefined" || !document.body) return;
    observer = new MutationObserver(function (mutations) {
      if (applying || currentLang !== "en") return;
      applying = true;
      try {
        for (var i = 0; i < mutations.length; i++) {
          var m = mutations[i];
          if (m.type === "characterData") {
            processTextNode(m.target);
          } else if (m.type === "childList") {
            for (var j = 0; j < m.addedNodes.length; j++) walkAndApply(m.addedNodes[j]);
          } else if (m.type === "attributes" && m.target && m.target.nodeType === 1) {
            processElementAttrs(m.target);
          }
        }
      } finally {
        applying = false;
      }
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: TRANS_ATTRS
    });
  }

  function setLang(lang) {
    var next = lang === "en" ? "en" : "id";
    var changed = next !== currentLang;
    currentLang = next;
    try { localStorage.setItem(LANG_KEY, next); } catch (e) {}
    applyDom();
    if (changed) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](next); } catch (e) {}
      }
    }
    return next;
  }

  function toggleLang() {
    return setLang(currentLang === "en" ? "id" : "en");
  }

  function getLang() { return currentLang; }

  function onChange(fn) {
    if (typeof fn === "function") listeners.push(fn);
  }

  function init() {
    currentLang = detectInitialLang();
    syncLangControls();
    if (typeof document !== "undefined") {
      var boot = function () {
        applyDom();
        startObserver();
      };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
      else boot();
    }
  }

  init();

  var api = {
    LANG_KEY: LANG_KEY,
    getLang: getLang,
    setLang: setLang,
    toggleLang: toggleLang,
    onChange: onChange,
    t: translateText,
    applyDom: applyDom
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MRI18n = api;
})(typeof self !== "undefined" ? self : this);
