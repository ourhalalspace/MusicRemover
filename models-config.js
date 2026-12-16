/* Music Remover v1.0.1 — Model Registry & Cache Namespace Configuration.
 * Classic browser + Node CommonJS compatible module (zero build step). */
(function (root) {
  "use strict";

  var MODEL_CACHE_NAME = "mr-models-v1";

  function mdxCfg(N, F, COMP) {
    var H = 1024, T = 256, CH = H * (T - 1), TR = N / 2;
    return { N: N, H: H, F: F, T: T, COMP: COMP, CH: CH, TR: TR, GEN: CH - 2 * TR };
  }

  var MODELS = [
    {
      id: "sp32", kind: "spleeter",
      label: "Spleeter fp32",
      bytesLabel: "75 MB",
      shortDesc: "Sangat cepat & stabil — pilihan bawaan serbaguna untuk berbagai lagu dan video.",
      qualityLabel: "Seimbang & Cepat",
      precisionLabel: "FP32 penuh",
      memLabel: "RAM Rendah–Sedang",
      note: "Dua model ONNX internal, masukan float32 [2, split, 512, 1024]. Model kedua hanya menjadi pembanding untuk mask vokal dan tidak menjadi hasil unduhan. STFT 4096, hop 1024, center mati, 1024 bin (sekitar 11 kHz).",
      parts: [
        { role: "vocals", label: "vocals.onnx", bytes: 39318336, sha256: "bdc16ab6bf6117ddd4842c19e80e40e2be188fc555295064d424616b0224ac97", url: "https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems/resolve/7001ba316a615cacddb3f9ef3ec416661a277e26/vocals.onnx" },
        { role: "guide", label: "accompaniment.onnx", bytes: 39318343, sha256: "671ace17acd3720674a2bc14de32ac6292453dec20d9eb0ba4255d4ad8e3d8c0", url: "https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems/resolve/7001ba316a615cacddb3f9ef3ec416661a277e26/accompaniment.onnx" }
      ]
    },
    {
      id: "sp16", kind: "spleeter",
      label: "Spleeter fp16",
      bytesLabel: "37,5 MB",
      shortDesc: "Kecepatan setara Spleeter dengan ukuran unduhan setengah versi penuh.",
      qualityLabel: "Seimbang & Ringan",
      precisionLabel: "Bobot FP16 · I/O FP32",
      memLabel: "RAM Rendah",
      note: "Bobot float16, tensor masukan tetap float32. Model pembanding internal membantu mask vokal, bukan menghasilkan file instrumental. Di WASM, float16 tidak selalu lebih cepat; bila sesi gagal, pesan aslinya ditampilkan.",
      parts: [
        { role: "vocals", label: "vocals.fp16.onnx", bytes: 19681017, sha256: "24cef84aedcd1fe87c0b743ef3370ad34dc1fabf6c9014d6128a75a538c7b668", url: "https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems-fp16/resolve/93ba771920ade509f8cbd6825b1a90856c797e08/vocals.fp16.onnx" },
        { role: "guide", label: "accompaniment.fp16.onnx", bytes: 19681024, sha256: "d14cea55793cc531a5875f5f4da08207d1c5ab9292e8e0099a104eecb014fcc0", url: "https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems-fp16/resolve/93ba771920ade509f8cbd6825b1a90856c797e08/accompaniment.fp16.onnx" }
      ]
    },
    {
      id: "u9482", kind: "mdx", cfg: mdxCfg(6144, 2048, 1.035),
      label: "UVR 9482",
      bytesLabel: "28,3 MB",
      shortDesc: "Pemisahan vokal bersih & alami berarsitektur MDX-Net bobot penuh FP32.",
      qualityLabel: "Vokal Bersih",
      precisionLabel: "FP32 penuh",
      memLabel: "RAM Sedang",
      note: "MDX-Net vokal FP32. n_fft 6144, dim_f 2048, dim_t 256, hop 1024, compensate 1,035. Denoise UVR (lintasan kedua) mati.",
      parts: [
        { role: "main", label: "UVR_MDXNET_9482.onnx", bytes: 29704436, sha256: "f4f365207c56deb115bceedff3ad8fe98a751c745f9e370cecec6226b8b47184", url: "https://huggingface.co/seanghay/uvr_models/resolve/6f4fc0cfb0717c9033ffed12471a53008f145b20/UVR_MDXNET_9482.onnx" }
      ]
    },
    {
      id: "u9482_16", kind: "mdx", cfg: mdxCfg(6144, 2048, 1.035),
      label: "UVR 9482 fp16",
      bytesLabel: "14,2 MB",
      shortDesc: "Vokal bersih MDX-Net yang ringan & hemat memori, ideal untuk WebGPU di iPhone/HP.",
      qualityLabel: "Vokal Bersih · Hemat",
      precisionLabel: "Bobot FP16 · I/O FP32",
      memLabel: "RAM Rendah (~65 MB)",
      note: "MDX-Net vokal bobot float16 (setengah ukuran, input/output tetap float32). Lebih ringan dan cepat di WebGPU (terutama iPhone/Safari) dengan kualitas audio yang hampir identik.",
      parts: [
        { role: "main", label: "UVR_MDXNET_9482.fp16.onnx", bytes: 14871124, sha256: "9589279000cfd99067dfe5e66057156f64201899306d89d866c9538735d50be0", url: "models/UVR_MDXNET_9482.fp16.onnx" }
      ]
    },
    {
      id: "u9703_16", kind: "mdx", cfg: mdxCfg(6144, 2048, 1.03),
      label: "UVR 9703 fp16",
      bytesLabel: "14,2 MB",
      shortDesc: "Karakter vokal jernih untuk musik pop/modern, ringan & stabil di WebGPU iPhone/HP.",
      qualityLabel: "Vokal Jernih · Hemat",
      precisionLabel: "Bobot FP16 · I/O FP32",
      memLabel: "RAM Rendah (~65 MB)",
      note: "UVR_MDXNET_1_9703 vokal bobot float16 (n_fft 6144, dim_f 2048, compensate 1,03, input/output float32). Sering lebih bersih untuk lagu pop/modern dengan kecepatan ~43 dtk di WebGPU iPhone.",
      parts: [
        { role: "main", label: "UVR_MDXNET_1_9703.fp16.onnx", bytes: 14871124, sha256: "21170482d5553916d6e409b46ef5d350fe98c390708f11c33ae6543f39f84e0a", url: "models/UVR_MDXNET_1_9703.fp16.onnx" }
      ]
    },
    {
      id: "kim", kind: "mdx", cfg: mdxCfg(7680, 3072, 1.009),
      label: "Kim Vocal 2",
      bytesLabel: "63,7 MB",
      shortDesc: "Detail vokal tinggi (MDX-Net besar FP32). Membutuhkan waktu dan memori lebih besar.",
      qualityLabel: "Detail Tinggi",
      precisionLabel: "FP32 penuh",
      memLabel: "RAM Tinggi",
      note: "Model besar FP32 yang dapat memberi detail vokal lebih kaya pada sejumlah materi, tetapi biasanya lebih lambat dan berat. n_fft 7680, dim_f 3072, compensate 1,009. Audio panjang dapat memakan waktu dan memori.",
      parts: [
        { role: "main", label: "Kim_Vocal_2.onnx", bytes: 66759214, sha256: "ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b", url: "https://huggingface.co/Blane187/all_public_uvr_models/resolve/fddec39677560e41e3194f24a9e4c4cd32ef0e83/Kim_Vocal_2.onnx" }
      ]
    },
    {
      id: "kim16", kind: "mdx", cfg: mdxCfg(7680, 3072, 1.009),
      label: "Kim Vocal 2 fp16",
      bytesLabel: "31,8 MB",
      shortDesc: "Detail vokal Kim Vocal 2 dengan ukuran unduhan setengah versi penuh.",
      qualityLabel: "Detail Tinggi · Ringkas",
      precisionLabel: "Bobot FP16 · I/O FP32",
      memLabel: "RAM Sedang–Tinggi",
      note: "Kim Vocal 2 bobot float16 (setengah ukuran & RAM, input/output tetap float32). Jauh lebih ringan di WebGPU dan cepat diunduh; kualitas vokal hampir identik dengan versi FP32.",
      parts: [
        {
          role: "main", label: "Kim_Vocal_2.fp16.onnx", bytes: 33398584,
          sha256: "4751039bb3c9424aab3405f9a4b67571823ed652eba76246c618343c162e82bb",
          url: "models/Kim_Vocal_2.fp16.onnx",
          urls: ["models/Kim_Vocal_2.fp16.onnx.part1", "models/Kim_Vocal_2.fp16.onnx.part2"]
        }
      ]
    }
  ];

  function isModelBundled(m) {
    return !!(m && Array.isArray(m.parts) && m.parts.length && m.parts.every(function (p) {
      return p && typeof p.url === "string" && !/^https?:\/\//i.test(p.url);
    }));
  }

  function modelTotalBytes(m) {
    if (!m || !Array.isArray(m.parts)) return 0;
    var sum = 0;
    for (var i = 0; i < m.parts.length; i++) sum += Number(m.parts[i].bytes) || 0;
    return sum;
  }

  var api = {
    MODEL_CACHE_NAME: MODEL_CACHE_NAME,
    mdxCfg: mdxCfg,
    MODELS: MODELS,
    isModelBundled: isModelBundled,
    modelTotalBytes: modelTotalBytes
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MRModels = api;
})(typeof self !== "undefined" ? self : this);
