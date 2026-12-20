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
  var SKIP_IDS = { selectedFileName: 1, ver: 1 };
  var SKIP_CLASSES = ["selected-file-name", "lib-item-name", "batch-file-name"];

  function detectInitialLang() {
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

  /* Exact Indonesian -> English dictionary (normalized trimmed keys). */
  var EXACT_EN = {
    /* Navigation & Topbar */
    "Lewati ke konten": "Skip to content",
    "Sistem & Alat": "System & Tools",
    "Performa & Model": "Performance & Models",
    "Pengaturan": "Settings",
    "Setelan": "Settings",
    "Panduan": "Guide",
    "Runtime Lokal": "Local Runtime",
    "Memeriksa runtime…": "Checking runtime…",
    "Performa": "Performance",
    "Ganti tema": "Switch theme",
    "Ganti bahasa": "Switch language",
    "Bahasa": "Language",
    "Bahasa antarmuka": "Interface language",
    "Bahasa Indonesia": "Bahasa Indonesia",
    "English": "English",
    "Performa dan Model": "Performance and Models",
    "Navigasi Music Remover": "Music Remover Navigation",
    "Menu utama Music Remover": "Music Remover Main Menu",
    "Navigasi bawah mobile": "Mobile bottom navigation",

    /* Banners */
    "Pembaruan Music Remover tersedia": "Music Remover update available",
    "Muat ulang halaman agar memakai versi terbaru dari cache perangkat.": "Reload the page to use the latest cached version.",
    "Muat ulang": "Reload",
    "Nanti": "Later",
    "Tutup": "Close",
    "Untuk performa terbaik, buka Music Remover langsung di browser utama (Chrome, Safari, atau Edge).": "For best performance, open Music Remover directly in your main browser (Chrome, Safari, or Edge).",
    "Browser di dalam aplikasi dapat membatasi Service Worker, isolasi multi-thread (SharedArrayBuffer), atau akselerasi WebGPU. Pemrosesan audio tetap berjalan dengan mode WASM tunggal.": "In-app browsers may restrict Service Workers, multi-thread isolation (SharedArrayBuffer), or WebGPU acceleration. Audio processing will still run in single-thread WASM mode.",
    "Peringatan Latar Belakang": "Background Warning",

    /* Studio Subtabs & Steps */
    "Vocal Studio — Pemisahan Vokal Lokal": "Vocal Studio — Local Vocal Separation",
    "Sumber": "Source",
    "Proses": "Process",
    "Hasil": "Results",
    "Stage & Proses": "Stage & Process",
    "Model & Thread": "Models & Threads",
    "Hasil & Ekspor": "Results & Export",

    /* Intake Card */
    "Sumber Media": "Media Source",
    "Belum dipilih": "Not selected",
    "File Lokal": "Local File",
    "Batch": "Batch",
    "Pilih file audio / video": "Choose audio / video file",
    "Ketuk tombol di atas atau tarik berkas langsung ke stage.": "Tap the button above or drag & drop a file onto the stage.",
    "Belum ada berkas dipilih. Pilih audio atau video untuk memulai.": "No file selected yet. Choose an audio or video file to get started.",
    "Proses banyak berkas berurutan lalu kemas menjadi satu ZIP vokal. Sumber non-lossless diekspor ke MP3; sumber lossless (WAV/FLAC/AIFF) tetap WAV.": "Process multiple files sequentially and bundle vocals into one ZIP. Non-lossless sources export to MP3; lossless sources (WAV/FLAC/AIFF) stay WAV.",
    "Tambah beberapa file": "Add multiple files",
    "Belum ada file dalam antrean.": "No files in the queue yet.",
    "Proses antrean + ZIP": "Process queue + ZIP",
    "Jeda setelah file ini": "Pause after this file",
    "Lanjutkan antrean": "Resume queue",
    "Berhenti batch": "Stop batch",
    "Hapus antrean": "Clear queue",
    "Unduh ulang ZIP terakhir": "Re-download last ZIP",

    /* Waveform & Transport */
    "Siap memantau audio": "Ready to monitor audio",
    "Pilih berkas audio/video untuk melihat bentuk gelombang dan klik untuk melompat posisi waktu.": "Select an audio/video file to view its waveform and click to seek.",
    "Proses Pemisahan Vokal": "Vocal Separation Process",
    "Lanjutkan dari bagian terakhir": "Resume from last part",
    "Mulai Pisahkan Vokal": "Start Vocal Separation",
    "Berhenti": "Stop",
    "Kesiapan Model": "Model Readiness",
    "Otomatis saat mulai": "Auto on start",
    "Model akan disiapkan otomatis saat Anda menekan Mulai Pisahkan Vokal.": "The model will be prepared automatically when you press Start Vocal Separation.",
    "Pemrosesan Audio": "Audio Processing",
    "Pilih file audio atau video dulu.": "Choose an audio or video file first.",
    "Detail waktu dan puncak audio": "Timing & audio peak details",
    "Waktu pemrosesan vokal akan ditampilkan setelah proses selesai.": "Vocal processing time will appear after completion.",

    /* Dock: Results, Audio Export, Video Export */
    "Hasil Vokal": "Vocal Results",
    "Ekspor Audio": "Audio Export",
    "Ekspor Video": "Video Export",
    "Trek": "Track",
    "disimpan per bagian agar RAM tetap ringan. Putar atau bandingkan A/B langsung dengan audio asli.": "is stored in parts to keep RAM usage low. Play or A/B compare directly with the original audio.",
    "Pemutar & Perbandingan A/B": "Player & A/B Comparison",
    "Putar berurutan": "Play sequentially",
    "Ulang bagian": "Loop part",
    "Kecepatan": "Speed",
    "Audio Asli": "Original Audio",
    "Perbandingan A/B memindahkan posisi waktu yang sama antara berkas asli dan hasil vokal.": "A/B comparison jumps to the same timestamp between the original file and separated vocals.",
    "Gabung semua bagian ke WAV": "Merge all parts to WAV",
    "Gabung aktif setelah ada minimal 2 bagian. Hasil vokal digabung tanpa inferensi ulang.": "Merge is enabled once there are at least 2 parts. Vocals are merged without re-running inference.",
    "Ekspor Audio Vokal": "Export Vocal Audio",
    "Tanpa inferensi ulang": "No re-inference",
    "Pilih format, kualitas, dan panjang file unduhan dari hasil vokal yang sudah selesai.": "Choose format, quality, and download split length from your separated vocals.",
    "Format audio": "Audio format",
    "Bitrate": "Bitrate",
    "Sample rate WAV": "WAV sample rate",
    "44,1 kHz (asli)": "44.1 kHz (original)",
    "32 kHz": "32 kHz",
    "22,05 kHz (setengah ukuran)": "22.05 kHz (half size)",
    "Panjang file unduhan": "Download split length",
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
    "Nama file audio hasil": "Output audio filename",
    "Pengaturan lanjutan vokal (volume, trim, fade)": "Advanced vocal settings (volume, trim, fade)",
    "Volume vokal": "Vocal volume",
    "Potong awal (detik)": "Trim start (seconds)",
    "Potong akhir (detik)": "Trim end (seconds)",
    "Fade in (detik)": "Fade in (seconds)",
    "Fade out (detik)": "Fade out (seconds)",
    "Terapkan gain aman": "Apply safe gain",
    "Preview setelan · 30 detik": "Preview settings · 30s",
    "Ekspor & Pratinjau Video": "Video Export & Preview",
    "Salin trek video": "Video stream copy",
    "Video sumber akan tampil di sini.": "Source video will appear here.",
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
    "Nama preset baru": "New preset name",
    "Ubah nama & simpan setelan ke preset ini": "Rename & save settings to this preset",
    "Simpan": "Save",
    "Batal": "Cancel",
    "Mis. Lagu pop cepat": "e.g. Fast pop song",
    "Model pemisah vokal": "Vocal separation model",
    "Belum dimuat": "Not loaded",
    "Siap offline": "Ready offline",
    "Bundel lokal": "Bundled locally",
    "Unduh dari HuggingFace": "Download from HuggingFace",
    "Tersimpan di cache": "Cached locally",
    "Thread CPU cepat (WASM)": "Quick CPU Threads (WASM)",
    "Detail Model": "Model Details",
    "Diagnostik": "Diagnostics",
    "Riwayat Cepat": "Quick History",
    "Lokal": "Local",
    "Belum ada riwayat. Durasi pemrosesan tercatat setelah Vocal Remover selesai.": "No history yet. Processing durations are recorded after vocal separation finishes.",
    "Semua": "All",
    "Ekspor JSON": "Export JSON",
    "Semua riwayat aktivitas di perangkat ini akan dihapus. Cache model tidak ikut dihapus.": "All activity history on this device will be deleted. Model caches will not be removed.",
    "Ya, hapus": "Yes, delete",
    "Model Spleeter (fp32/fp16), UVR 9482 (fp32/fp16), dan UVR 9703 fp16. ONNX Runtime Web 1.22.0 · WASM/WebGPU · 100% lokal di perangkat.": "Spleeter (fp32/fp16), UVR 9482 (fp32/fp16), and UVR 9703 fp16 models. ONNX Runtime Web 1.22.0 · WASM/WebGPU · 100% local on device.",

    /* Model Registry Descriptions & Chips */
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

    /* Library View */
    "Penyimpanan & Pustaka Media Lokal": "Local Storage & Media Library",
    "Memeriksa kapasitas penyimpanan lokal…": "Checking local storage capacity…",
    "Penyimpanan Persisten": "Persistent Storage",
    "Bersihkan Buffer": "Clear Buffers",
    "Ekspor Riwayat JSON": "Export History JSON",
    "Kelola Cache Model": "Manage Model Cache",
    "Hasil Sesi Ini": "This Session",
    "Riwayat Proses": "Processing History",
    "Antrean Batch": "Batch Queue",
    "Grid": "Grid",
    "Daftar": "List",
    "Belum ada media di kategori ini.": "No media items in this category yet.",

    /* Quick Action Bar */
    "Pilih berkas dulu.": "Choose a file first.",
    "Pilih berkas": "Choose file",
    "Aksi cepat proses": "Quick process actions",

    /* Guide Dialog */
    "Panduan dan Tentang": "Guide & About",
    "Workspace Music Remover v1.0.1": "Music Remover v1.0.1 Workspaces",
    "Tips Perangkat Mobile (HP & Tablet)": "Mobile Device Tips (Phone & Tablet)",
    "Biarkan layar menyala dan tab tetap terbuka selama proses; browser mobile dapat menangguhkan tab di latar belakang.": "Keep the screen awake and the tab open while processing; mobile browsers may suspend background tabs.",
    "Gunakan 1 atau 2 thread CPU serta segmen 2 menit untuk menjaga stabilitas RAM di ponsel.": "Use 1 or 2 CPU threads with 2-minute segments to keep RAM stable on phones.",
    "Bila proses terhenti, gunakan": "If processing is interrupted, use",
    "Kompatibilitas Ekspor Audio (AAC / M4A)": "Audio Export Compatibility (AAC / M4A)",
    "Memeriksa dukungan WebCodecs AudioEncoder (mp4a.40.2, 44.100 Hz)…": "Checking WebCodecs AudioEncoder support (mp4a.40.2, 44,100 Hz)…",
    "Kesiapan Offline (Runtime & Model)": "Offline Readiness (Runtime & Models)",
    "Untuk menggunakan MusicRemover sepenuhnya secara offline, buka aplikasi saat online dan jalankan persiapan model serta runtime terlebih dahulu.": "To use Music Remover completely offline, open the app while online and prepare the runtime and models first.",
    "Siapkan Runtime Offline": "Prepare Offline Runtime",
    "Tentang": "About",
    "Music Remover versi 1.0.1.": "Music Remover version 1.0.1.",
    "ONNX Runtime Web 1.22.0 berlisensi MIT. Lisensi tiap model mengikuti pemilik modelnya masing-masing.": "ONNX Runtime Web 1.22.0 is MIT-licensed. Each AI model follows its respective upstream license.",

    /* Settings Dialog */
    "1. Tampilan": "1. Appearance & Language",
    "Tema": "Theme",
    "Terang (Liquid Glass · bawaan)": "Light (Liquid Glass · default)",
    "Gelap (Midnight Glass)": "Dark (Midnight Glass)",
    "Ikuti sistem perangkat": "Follow system theme",
    "2. Pengalaman (Layar & Notifikasi)": "2. Experience (Screen & Notifications)",
    "Beri tahu saat selesai": "Notify when finished",
    "Bawaan mati. Judul tab tetap berubah saat selesai bila tab sedang di background.": "Off by default. The tab title still updates on completion when running in the background.",
    "3. Penyimpanan": "3. Storage",
    "Memeriksa penyimpanan…": "Checking storage…",
    "Minta penyimpanan persisten": "Request persistent storage",
    "Hapus data model": "Clear model cache",
    "Model yang sudah diunduh akan dihapus dari perangkat dan diunduh ulang saat dipakai lagi. Riwayat dan pengaturan tidak dihapus.": "Downloaded models will be removed from this device and re-downloaded on next use. History and settings are kept.",
    "4. Lanjutan & Reset": "4. Advanced & Reset",
    "Performa, Model & Diagnostik": "Performance, Models & Diagnostics",
    "Atur WebGPU, pipeline DSP–GPU, thread CPU, segmen, dan uji banding.": "Configure WebGPU, DSP–GPU pipeline, CPU threads, segments, and benchmarks.",
    "Buka Performa": "Open Performance",
    "Reset pengaturan proses": "Reset processing settings",
    "Pengaturan proses (model, thread, panjang segmen) akan dikembalikan ke bawaan dan halaman dimuat ulang. Preset dan riwayat tidak dihapus.": "Processing settings (model, threads, segment length) will be reset to defaults and the page will reload. Presets and history are kept.",
    "Ya, reset": "Yes, reset",

    /* Performance & Diagnostics Dialog */
    "Performa & Diagnostik": "Performance & Diagnostics",
    "1. Backend & Akselerasi GPU": "1. Backend & GPU Acceleration",
    "WebGPU (percepat dengan GPU)": "WebGPU (GPU acceleration)",
    "Memeriksa dukungan WebGPU…": "Checking WebGPU support…",
    "2. Pipeline Paralel DSP–GPU": "2. Parallel DSP–GPU Pipeline",
    "Mode cepat paralel DSP–GPU — Spleeter": "Fast parallel DSP–GPU mode — Spleeter",
    "Buffer paralel Spleeter (kedalaman pipeline)": "Spleeter parallel buffer (pipeline depth)",
    "3 jendela (cepat, bawaan)": "3 windows (fast, default)",
    "2 jendela (hemat memori)": "2 windows (memory-saving)",
    "Pilih 2 jendela bila tab mati di file sangat panjang.": "Choose 2 windows if the tab reloads on very long files.",
    "Mode cepat paralel DSP–GPU — UVR 9482 / 9703": "Fast parallel DSP–GPU mode — UVR 9482 / 9703",
    "Buffer paralel UVR (kedalaman pipeline)": "UVR parallel buffer (pipeline depth)",
    "3 chunk (cepat)": "3 chunks (fast)",
    "2 chunk (hemat memori, bawaan)": "2 chunks (memory-saving, default)",
    "Pilih 2 chunk (hemat memori) bila tab browser memuat ulang sendiri.": "Choose 2 chunks (memory-saving) if the browser tab reloads.",
    "3. Thread CPU & Panjang Segmen": "3. CPU Threads & Segment Length",
    "Jumlah thread CPU (WASM)": "CPU thread count (WASM)",
    "Potong hasil per bagian": "Split output into parts",
    "Menit per bagian (0,5 sampai 15)": "Minutes per part (0.5 to 15)",
    "4. Kontrol Sesi Model (Manual)": "4. Model Session Control (Manual)",
    "Opsional — model juga disiapkan otomatis saat menekan Mulai Pisahkan Vokal:": "Optional — models are also prepared automatically when pressing Start Vocal Separation:",
    "Siapkan model": "Prepare model",
    "Lepas model": "Unload model",
    "Model aktif": "Active model",
    "Ganti pilihan model pemisah vokal di": "Switch the vocal separation model in",
    "untuk melihat detail teknis model lainnya.": "to view technical specifications of other models.",
    "Manajemen Cache Per Model (": "Per-Model Cache Management (",
    "Hapus cache model tertentu tanpa menghapus aset bundel repositori, runtime ONNX WASM, atau cache aplikasi lain.": "Delete a specific model cache without removing repository assets, ONNX WASM runtime, or other app caches.",
    "Laporan Runtime & First-Process": "Runtime & First-Process Report",
    "Salin laporan": "Copy report",
    "Tersalin": "Copied",
    "Uji Banding WASM vs WebGPU": "WASM vs WebGPU Benchmark",
    "Uji banding WASM dan WebGPU (15 detik)": "Benchmark WASM vs WebGPU (15 seconds)",
    "Riwayat Error Sesi": "Session Error History",
    "Bersihkan": "Clear",
    "Belum ada error pada sesi ini.": "No errors in this session yet.",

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

  /* Ordered pattern replacements for parameterized Indonesian dynamic text -> English. */
  var PATTERNS_EN = [
    [/^Aktif:\s*(.+?)\s*·\s*(\d+)\s*thread\s*·\s*Segmen\s*(.+?)\s*·\s*(.+)$/i, function (_, perf, th, seg, sess) {
      var p = perf
        .replace(/Pipeline (\d+) jendela/i, "Pipeline $1 windows")
        .replace(/Pipeline (\d+) chunk/i, "Pipeline $1 chunks")
        .replace(/Pipeline mati/i, "Pipeline off");
      var sg = seg
        .replace(/Tanpa pecah \(satu hasil utuh\)/i, "No split")
        .replace(/Tanpa pecah/i, "No split")
        .replace(/(\d+)\s*menit/i, "$1 min")
        .replace(/(\d+)\s*detik/i, "$1 sec")
        .replace(/(\d+(?:[.,]\d+)?)\s*mnt/i, "$1 min");
      var ss = sess
        .replace(/Sesi belum dimuat/i, "Session not loaded")
        .replace(/Sesi siap \((.+?)\)/i, "Session ready ($1)")
        .replace(/Memproses…/i, "Processing…");
      return "Active: " + p + " · " + th + " thread" + (Number(th) > 1 ? "s" : "") + " · Segment " + sg + " · " + ss;
    }],
    [/^Tanpa pecah: seluruh audio digabung menjadi satu hasil utuh \(disimpan sementara di penyimpanan lokal sebelum diekspor\)\. Agar RAM tetap hemat dan kualitas tidak berubah, pemrosesan model tetap berjalan per jendela internal (.+?)\. Untuk file sangat panjang\/besar, mode pecah lebih aman bagi memori dan ruang penyimpanan\.$/, function (_, w) {
      return "No split: the entire audio is kept as one continuous result (stored temporarily in local storage before export). To keep RAM low and preserve quality, model inference still runs in internal " + w.replace(/detik/g, "sec") + " windows. For very long/large files, split mode is safer for memory and storage.";
    }],
    [/^Panjang hasil per bagian (.+?)\. Perkiraan ruang sementara sekitar (\d+) MB per bagian \(disimpan di OPFS\/IndexedDB agar RAM tetap ringan\)\. Jendela pemrosesan internal tetap (.+?) dengan kualitas audio yang sama\.$/, function (_, dur, mb, w) {
      return "Part length " + dur + ". Estimated temporary space ~" + mb + " MB per part (stored in OPFS/IndexedDB to keep RAM light). Internal inference window remains " + w.replace(/detik/g, "sec") + " with identical audio quality.";
    }],
    [/^WebGPU nyala\. Model memakai GPU; operator yang belum didukung GPU otomatis memakai WASM, dan bila GPU gagal sesi kembali ke WASM\. Mengubah saklar melepas model; model dimuat ulang saat proses dimulai\.( Tidak bisa diubah saat proses berjalan\.)?$/, function (_, lock) {
      return "WebGPU enabled. Model runs on GPU; unsupported ops automatically fall back to WASM, and if GPU fails the session falls back to WASM. Toggling unloads the model; it reloads on next run." + (lock ? " Cannot be changed while processing." : "");
    }],
    [/^WebGPU mati\. Inferensi memakai WASM, jalur bawaan yang sudah teruji\. Mengubah saklar melepas model; model dimuat ulang saat proses dimulai\.( Tidak bisa diubah saat proses berjalan\.)?$/, function (_, lock) {
      return "WebGPU off. Inference runs on WASM (CPU), the tested default path. Toggling unloads the model; it reloads on next run." + (lock ? " Cannot be changed while processing." : "");
    }],
    [/^WebGPU tidak tersedia:\s*(.+?)\s*Inferensi memakai WASM\.$/, "WebGPU unavailable: $1 Inference uses WASM."],
    [/^Preset (.+?) aktif:\s*(.+?)\s*·\s*(\d+)\s*thread\s*·\s*Segmen\s*(.+?)\.$/, function (_, name, mid, th, seg) {
      return "Preset " + name + " active: " + mid.replace(/Pipeline (\d+) jendela/i, "Pipeline $1 windows").replace(/Pipeline (\d+) chunk/i, "Pipeline $1 chunks").replace(/Pipeline mati/i, "Pipeline off")
        + " · " + th + " thread" + (Number(th) > 1 ? "s" : "") + " · Segment " + seg.replace(/menit/i, "min").replace(/detik/i, "sec").replace(/Tanpa pecah.*/i, "No split") + ".";
    }],
    [/^Sumber:\s*Unduh HuggingFace$/i, "Source: HuggingFace Download"],
    [/^Sumber:\s*Bundel lokal$/i, "Source: Bundled locally"],
    [/^Kualitas:\s*(.+)$/i, function (_, v) { return "Quality: " + (EXACT_EN[v.trim()] || v); }],
    [/^Presisi:\s*(.+)$/i, function (_, v) { return "Precision: " + (EXACT_EN[v.trim()] || v); }],
    [/^Ukuran:\s*(.+)$/i, "Size: $1"],
    [/^Beban:\s*(.+)$/i, function (_, v) { return "Load: " + (EXACT_EN[v.trim()] || v); }],
    [/^Perkiraan waktu:\s*(.+)$/i, function (_, v) {
      return "Estimated time: " + v.replace(/menit/g, "min").replace(/detik|dtk/g, "sec").replace(/jam/g, "hr");
    }],
    [/^Memproses bagian (\d+)\s*\/\s*(\d+)(.*)$/i, "Processing part $1/$2$3"],
    [/^Bagian (\d+)\s*\/\s*(\d+)(.*)$/i, "Part $1/$2$3"],
    [/^(\d+) item$/i, "$1 items"],
    [/^Selesai dalam (.+)$/i, function (_, v) {
      return "Finished in " + v.replace(/menit/g, "min").replace(/detik|dtk/g, "sec");
    }],
    [/^Tips stabilitas: 'Tanpa pecah' menyimpan seluruh hasil sekaligus\. Untuk audio panjang di HP\/tablet, segmen 1–2 menit lebih aman\.$/, "Stability tip: 'No split' stores the entire output at once. For long audio on phones/tablets, 1–2 minute segments are safer."],
    [/^Siap offline \(cache\)$/i, "Ready offline (cached)"],
    [/^Tersimpan \(cache\)$/i, "Saved (cached)"],
    [/^Belum diunduh$/i, "Not downloaded"],
    [/^Hapus cache$/i, "Delete cache"],
    [/^(\d+) bagian selesai$/i, "$1 parts done"]
  ];

  function translateText(raw, targetLang) {
    var lang = targetLang || currentLang;
    if (lang !== "en" || !raw) return raw;
    var trimmed = raw.trim();
    if (!trimmed) return raw;
    if (Object.prototype.hasOwnProperty.call(EXACT_EN, trimmed)) {
      return raw.replace(trimmed, EXACT_EN[trimmed]);
    }
    for (var i = 0; i < PATTERNS_EN.length; i++) {
      var pat = PATTERNS_EN[i];
      if (pat[0].test(trimmed)) {
        var replaced = trimmed.replace(pat[0], pat[1]);
        if (replaced !== trimmed) return raw.replace(trimmed, replaced);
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
