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
      shortDesc: "Komputasi sangat cepat & ringan (U-Net 2D). Ukuran unduhan terbesar; cocok untuk PC/Mac atau HP RAM lega.",
      qualityLabel: "Cepat · Serbaguna",
      precisionLabel: "FP32 penuh",
      memLabel: "Komputasi Ringan · RAM Sedang",
      note: "Dua model ONNX internal, masukan float32 [2, split, 512, 1024]. Secara komputasi lebih cepat dari MDX-Net karena arsitektur U-Net 2D (STFT 4096, hop 1024, 1024 bin). Model kedua hanya menjadi pembanding mask vokal.",
      parts: [
        { role: "vocals", label: "vocals.onnx", bytes: 39318336, sha256: "bdc16ab6bf6117ddd4842c19e80e40e2be188fc555295064d424616b0224ac97", url: "https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems/resolve/7001ba316a615cacddb3f9ef3ec416661a277e26/vocals.onnx" },
        { role: "guide", label: "accompaniment.onnx", bytes: 39318343, sha256: "671ace17acd3720674a2bc14de32ac6292453dec20d9eb0ba4255d4ad8e3d8c0", url: "https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems/resolve/7001ba316a615cacddb3f9ef3ec416661a277e26/accompaniment.onnx" }
      ]
    },
    {
      id: "sp16", kind: "spleeter",
      label: "Spleeter fp16",
      bytesLabel: "37,5 MB",
      shortDesc: "Paling cepat & ringan di komputasi dengan ukuran setengah FP32 — ideal untuk HP Android/iPhone & proses cepat.",
      qualityLabel: "Tercepat · Ramah HP",
      precisionLabel: "Bobot FP16 · I/O FP32",
      memLabel: "Komputasi Ringan · RAM Rendah",
      note: "Bobot float16, tensor masukan tetap float32. Komputasi U-Net 2D yang sangat cepat dengan RAM jauh lebih hemat dibanding Spleeter FP32. Model pembanding internal membantu mask vokal, bukan menghasilkan file instrumental.",
      parts: [
        { role: "vocals", label: "vocals.fp16.onnx", bytes: 19681017, sha256: "24cef84aedcd1fe87c0b743ef3370ad34dc1fabf6c9014d6128a75a538c7b668", url: "https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems-fp16/resolve/93ba771920ade509f8cbd6825b1a90856c797e08/vocals.fp16.onnx" },
        { role: "guide", label: "accompaniment.fp16.onnx", bytes: 19681024, sha256: "d14cea55793cc531a5875f5f4da08207d1c5ab9292e8e0099a104eecb014fcc0", url: "https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems-fp16/resolve/93ba771920ade509f8cbd6825b1a90856c797e08/accompaniment.fp16.onnx" }
      ]
    },
    {
      id: "u9482", kind: "mdx", cfg: mdxCfg(6144, 2048, 1.035),
      label: "UVR 9482",
      bytesLabel: "28,3 MB",
      shortDesc: "Pemisahan vokal lebih bersih dari Spleeter (MDX-Net FP32), komputasi menengah–berat.",
      qualityLabel: "Vokal Bersih",
      precisionLabel: "FP32 penuh",
      memLabel: "Komputasi Menengah · RAM Sedang",
      note: "MDX-Net vokal FP32. n_fft 6144, dim_f 2048, dim_t 256, hop 1024, compensate 1,035. Komputasi lebih padat dari Spleeter, menghasilkan vokal lebih bersih. Denoise UVR (lintasan kedua) mati.",
      parts: [
        { role: "main", label: "UVR_MDXNET_9482.onnx", bytes: 29704436, sha256: "f4f365207c56deb115bceedff3ad8fe98a751c745f9e370cecec6226b8b47184", url: "https://huggingface.co/seanghay/uvr_models/resolve/6f4fc0cfb0717c9033ffed12471a53008f145b20/UVR_MDXNET_9482.onnx" }
      ]
    },
    {
      id: "u9482_16", kind: "mdx", cfg: mdxCfg(6144, 2048, 1.035),
      label: "UVR 9482 fp16",
      bytesLabel: "14,2 MB",
      shortDesc: "Unduhan paling kecil (bundel lokal), vokal bersih MDX-Net, komputasi menengah — cocok untuk WebGPU HP/laptop.",
      qualityLabel: "Vokal Bersih · Unduhan Kecil",
      precisionLabel: "Bobot FP16 · I/O FP32",
      memLabel: "Komputasi Menengah · RAM Rendah",
      note: "MDX-Net vokal bobot float16 (setengah ukuran, input/output tetap float32). Lebih lambat dari Spleeter pada CPU, tetapi vokal lebih bersih dan cepat di WebGPU (iPhone/Android/PC).",
      parts: [
        { role: "main", label: "UVR_MDXNET_9482.fp16.onnx", bytes: 14871124, sha256: "9589279000cfd99067dfe5e66057156f64201899306d89d866c9538735d50be0", url: "models/UVR_MDXNET_9482.fp16.onnx" }
      ]
    },
    {
      id: "u9703_16", kind: "mdx", cfg: mdxCfg(6144, 2048, 1.03),
      label: "UVR 9703 fp16",
      bytesLabel: "14,2 MB",
      shortDesc: "Unduhan paling kecil (bundel lokal), vokal jernih untuk lagu pop/modern, komputasi menengah — cocok untuk WebGPU.",
      qualityLabel: "Vokal Jernih · Unduhan Kecil",
      precisionLabel: "Bobot FP16 · I/O FP32",
      memLabel: "Komputasi Menengah · RAM Rendah",
      note: "UVR_MDXNET_1_9703 vokal bobot float16 (n_fft 6144, dim_f 2048, compensate 1,03, input/output float32). Sering lebih bersih dari Spleeter untuk lagu pop/modern, optimal pada WebGPU HP maupun desktop.",
      parts: [
        { role: "main", label: "UVR_MDXNET_1_9703.fp16.onnx", bytes: 14871124, sha256: "21170482d5553916d6e409b46ef5d350fe98c390708f11c33ae6543f39f84e0a", url: "models/UVR_MDXNET_1_9703.fp16.onnx" }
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
