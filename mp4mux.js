/* Ganti audio di MP4/MOV tanpa ffmpeg dan tanpa encode ulang video.
   Berkas asli (blok mdat) disalin apa adanya sebagai potongan Blob, jadi tidak
   dibaca ke memori. Yang ditulis ulang hanya ftyp dan moov (kecil), plus trek
   audio AAC baru yang ditaruh di mdat tambahan di akhir berkas. */
(function (root) {
"use strict";
var X = (typeof require !== "undefined" && typeof module !== "undefined") ? require("./exporter.js") : root.Exporter;

var VIDEO_OK = ["avc1", "avc3", "hvc1", "hev1", "dvh1", "dvhe", "vp09", "av01"];
var CONTAINERS = { trak: 1, mdia: 1, minf: 1, stbl: 1 };

function tp(u, o) { return String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]); }
function rd32(u, o) { return ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0; }
function wr32(u, o, v) { u[o] = (v >>> 24) & 255; u[o + 1] = (v >>> 16) & 255; u[o + 2] = (v >>> 8) & 255; u[o + 3] = v & 255; }

/* Daftar box di u[s..e): [{type, start, hdr, end}] */
function list(u, s, e) {
  var out = [];
  while (s + 8 <= e) {
    var z = rd32(u, s), h = 8;
    if (z === 1) {
      if (s + 16 > e) break;
      z = rd32(u, s + 8) * 4294967296 + rd32(u, s + 12);
      h = 16;
    } else if (z === 0) z = e - s;
    if (z < h || s + z > e) break;
    out.push({ type: tp(u, s + 4), start: s, hdr: h, end: s + z });
    s += z;
  }
  return out;
}
function child(u, box, type) {
  var l = list(u, box.start + box.hdr, box.end);
  for (var i = 0; i < l.length; i++) if (l[i].type === type) return l[i];
  return null;
}

/* Daftar box top-level dari Blob, hanya header yang dibaca. */
async function topLevel(file) {
  var out = [], pos = 0;
  while (pos + 8 <= file.size) {
    var u = new Uint8Array(await file.slice(pos, pos + 16).arrayBuffer());
    var z = rd32(u, 0), h = 8;
    if (z === 1) {
      if (u.byteLength < 16) throw new Error("Header box MP4 64-bit terpotong.");
      z = rd32(u, 8) * 4294967296 + rd32(u, 12); h = 16;
    } else if (z === 0) z = file.size - pos;
    if (!Number.isSafeInteger(z) || z < h || z > file.size - pos) throw new Error("Ukuran box MP4 tidak valid pada offset " + pos + ".");
    out.push({ type: tp(u, 4), start: pos, hdr: h, end: pos + z });
    pos += z;
  }
  if (pos !== file.size) throw new Error("Struktur box MP4 terpotong pada akhir berkas.");
  return out;
}

function trakInfo(moov, tr) {
  var mdia = child(moov, tr, "mdia");
  var hd = mdia && child(moov, mdia, "hdlr");
  var handler = (hd && hd.start + hd.hdr + 12 <= hd.end) ? tp(moov, hd.start + hd.hdr + 8) : "";
  var codec = "";
  var minf = mdia && child(moov, mdia, "minf");
  var stbl = minf && child(moov, minf, "stbl");
  var sd = stbl && child(moov, stbl, "stsd");
  if (sd && sd.start + sd.hdr + 16 <= sd.end) codec = tp(moov, sd.start + sd.hdr + 12);
  return { handler: handler, codec: codec };
}

/* Analisis berkas (MP4/MOV atau MKV H.264/HEVC). Hasil: { ok, reason, ... }. Tidak membaca data video ke RAM. */
async function analyze(file) {
  if (file.size >= 4) {
    var magic = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (magic[0] === 0x1a && magic[1] === 0x45 && magic[2] === 0xdf && magic[3] === 0xa3) {
      return analyzeMkv(file);
    }
  }
  var top = await topLevel(file);
  var moovB = null, ftypB = null, mdats = [], frag = false;
  top.forEach(function (b) {
    if (b.type === "moov" && !moovB) moovB = b;
    else if (b.type === "ftyp" && !ftypB) ftypB = b;
    else if (b.type === "mdat") mdats.push(b);
    else if (b.type === "moof") frag = true;
  });
  if (!moovB) return { ok: false, reason: "Bukan MP4/MOV (tidak ada moov)." };
  if (frag) return { ok: false, reason: "MP4 terfragmentasi belum didukung untuk digabung." };
  if (!mdats.length) return { ok: false, reason: "Data media (mdat) tidak ditemukan." };
  var moov = new Uint8Array(await file.slice(moovB.start, moovB.end).arrayBuffer());
  var ftyp = ftypB ? new Uint8Array(await file.slice(ftypB.start, ftypB.end).arrayBuffer()) : null;
  var root0 = { start: 0, hdr: moovB.hdr, end: moov.length };
  var kids = list(moov, root0.start + root0.hdr, root0.end);
  var mvhd = null, traks = [], mvex = false;
  kids.forEach(function (k) {
    if (k.type === "mvhd") mvhd = k;
    else if (k.type === "trak") traks.push(k);
    else if (k.type === "mvex") mvex = true;
  });
  if (mvex) return { ok: false, reason: "MP4 terfragmentasi belum didukung untuk digabung." };
  if (!mvhd) return { ok: false, reason: "mvhd tidak ditemukan." };
  var ver = moov[mvhd.start + mvhd.hdr];
  var tsOff = mvhd.start + mvhd.hdr + (ver === 1 ? 20 : 12);
  var movieTs = rd32(moov, tsOff);
  if (!movieTs) return { ok: false, reason: "Skala waktu mvhd nol atau tidak valid." };
  var durSec = ver === 1
    ? (rd32(moov, tsOff + 4) * 4294967296 + rd32(moov, tsOff + 8)) / movieTs
    : rd32(moov, tsOff + 4) / movieTs;
  if (!isFinite(durSec) || durSec <= 0) return { ok: false, reason: "Durasi MP4/MOV tidak valid." };
  var info = { ok: true, file: file, moov: moov, moovBox: moovB, ftyp: ftyp, kids: kids, mvhd: mvhd, traks: traks,
    movieTs: movieTs, durSec: durSec, tracks: [] };
  var vcodec = "", hasAudio = false, hasVideo = false;
  traks.forEach(function (t) {
    var ti = trakInfo(moov, t);
    info.tracks.push(ti);
    if (ti.handler === "vide" && !hasVideo) { hasVideo = true; vcodec = ti.codec; }
    if (ti.handler === "soun") hasAudio = true;
  });
  info.hasAudio = hasAudio;
  info.videoCodec = vcodec;
  info.brand = (ftyp && ftyp.length >= 12) ? tp(ftyp, 8) : "";
  var bs = Infinity, be = 0;
  mdats.forEach(function (m) { bs = Math.min(bs, m.start); be = Math.max(be, m.end); });
  if (moovB.start >= bs && moovB.end <= be) {
    info.ok = false;
    info.reason = "Struktur MP4 memiliki moov di antara dua mdat sehingga tidak bisa di-remux langsung. Ekspor audionya saja.";
    return info;
  }
  info.blockStart = bs; info.blockEnd = be;
  if (!hasVideo) { info.ok = false; info.reason = "Berkas ini tidak punya trek video."; return info; }
  if (VIDEO_OK.indexOf(vcodec) < 0) {
    info.ok = false;
    info.reason = "Kodek video '" + vcodec.trim() + "' belum didukung untuk remux tanpa encode ulang. Audio vokal tetap bisa diekspor.";
  } else if ((vcodec === "vp09" || vcodec === "av01") && info.brand && /^qt\s/.test(info.brand)) {
    info.ok = false;
    info.reason = "Sumber MOV memakai " + (vcodec === "av01" ? "AV1" : "VP9") + ". Kodek ini hanya diizinkan untuk remux MP4; ubah sumber ke MP4 yang kompatibel atau ekspor audionya saja.";
  }
  return info;
}

/* ---------- MKV (H.264 / HEVC) Streaming Analyzer & Zero-Copy MP4 Remuxer ---------- */
function mkvVint(u, pos, isId) {
  if (pos >= u.length) return null;
  var b0 = u[pos];
  if (!b0) return null;
  var len = 1, mask = 0x80;
  while (len <= 8 && !(b0 & mask)) { len++; mask >>= 1; }
  if (len > 8 || pos + len > u.length) return null;
  var val = isId ? b0 : (b0 & (mask - 1));
  var allOnes = !isId && (val === (mask - 1));
  for (var i = 1; i < len; i++) {
    var bi = u[pos + i];
    if (!isId && bi !== 0xff) allOnes = false;
    val = val * 256 + bi;
  }
  return { val: allOnes ? -1 : val, len: len };
}
function mkvUintBE(u, pos, len) {
  var v = 0;
  for (var i = 0; i < len; i++) v = v * 256 + u[pos + i];
  return v;
}
function mkvFloatBE(u, pos, len) {
  var dv = new DataView(u.buffer, u.byteOffset + pos, len);
  return len === 4 ? dv.getFloat32(0, false) : (len === 8 ? dv.getFloat64(0, false) : 0);
}
function mkvAscii(u, pos, len) {
  var s = "";
  for (var i = 0; i < len; i++) { if (u[pos + i] === 0) break; s += String.fromCharCode(u[pos + i]); }
  return s;
}

async function analyzeMkv(file) {
  var fileSize = file.size;
  var buf = new Uint8Array(0), bufPos = 0;
  var WIN_SIZE = 512 * 1024;
  async function ensure(pos, need) {
    if (pos >= bufPos && pos + need <= bufPos + buf.length) return true;
    if (pos >= fileSize) return false;
    var readLen = Math.max(need, WIN_SIZE);
    var end = Math.min(fileSize, pos + readLen);
    buf = new Uint8Array(await file.slice(pos, end).arrayBuffer());
    bufPos = pos;
    return pos + need <= bufPos + buf.length;
  }
  async function readHeaderAt(pos) {
    if (!(await ensure(pos, 16)) && !(await ensure(pos, 2))) return null;
    var r = pos - bufPos;
    var id = mkvVint(buf, r, true);
    if (!id) return null;
    var sz = mkvVint(buf, r + id.len, false);
    if (!sz) return null;
    return { id: id.val, size: sz.val, dataPos: pos + id.len + sz.len };
  }

  var ebml = await readHeaderAt(0);
  if (!ebml || ebml.id !== 0x1A45DFA3) return { ok: false, reason: "Header EBML MKV tidak valid." };
  var segPos = ebml.size < 0 ? ebml.dataPos : (ebml.dataPos + ebml.size);
  var seg = await readHeaderAt(segPos);
  if (!seg || seg.id !== 0x18538067) return { ok: false, reason: "Segment MKV tidak ditemukan." };
  var segEnd = seg.size < 0 ? fileSize : Math.min(fileSize, seg.dataPos + seg.size);

  var tsScale = 1000000;
  var infoDur = 0;
  var videoTracks = [];
  var chosen = null;

  function parseInfo(u) {
    var p = 0;
    while (p < u.length) {
      var id = mkvVint(u, p, true); if (!id) break;
      var sz = mkvVint(u, p + id.len, false); if (!sz || sz.val < 0) break;
      var d = p + id.len + sz.len, e = Math.min(u.length, d + sz.val);
      if (id.val === 0x2AD7B1 && sz.val <= 8) tsScale = mkvUintBE(u, d, sz.val) || 1000000;
      else if (id.val === 0x4489 && (sz.val === 4 || sz.val === 8)) infoDur = mkvFloatBE(u, d, sz.val);
      p = e;
    }
  }
  function parseVideoSettings(u, trk) {
    var p = 0;
    while (p < u.length) {
      var id = mkvVint(u, p, true); if (!id) break;
      var sz = mkvVint(u, p + id.len, false); if (!sz || sz.val < 0) break;
      var d = p + id.len + sz.len, e = Math.min(u.length, d + sz.val);
      if (id.val === 0xB0 && sz.val <= 4) trk.width = mkvUintBE(u, d, sz.val);
      else if (id.val === 0xBA && sz.val <= 4) trk.height = mkvUintBE(u, d, sz.val);
      else if (id.val === 0x54B0 && sz.val <= 4) trk.displayWidth = mkvUintBE(u, d, sz.val);
      else if (id.val === 0x54BA && sz.val <= 4) trk.displayHeight = mkvUintBE(u, d, sz.val);
      p = e;
    }
  }
  function parseTracks(u) {
    var p = 0;
    while (p < u.length) {
      var id = mkvVint(u, p, true); if (!id) break;
      var sz = mkvVint(u, p + id.len, false); if (!sz || sz.val < 0) break;
      var d = p + id.len + sz.len, e = Math.min(u.length, d + sz.val);
      if (id.val === 0xAE) {
        var trk = { number: 0, type: 0, codecId: "", codecPrivate: null, defaultDurNs: 0, width: 0, height: 0, displayWidth: 0, displayHeight: 0, encoded: false };
        var tp0 = d;
        while (tp0 < e) {
          var tid = mkvVint(u, tp0, true); if (!tid) break;
          var tsz = mkvVint(u, tp0 + tid.len, false); if (!tsz || tsz.val < 0) break;
          var td = tp0 + tid.len + tsz.len, te = Math.min(e, td + tsz.val);
          if (tid.val === 0xD7 && tsz.val <= 8) trk.number = mkvUintBE(u, td, tsz.val);
          else if (tid.val === 0x83 && tsz.val <= 4) trk.type = mkvUintBE(u, td, tsz.val);
          else if (tid.val === 0x86) trk.codecId = mkvAscii(u, td, tsz.val);
          else if (tid.val === 0x63A2) trk.codecPrivate = u.slice(td, te);
          else if (tid.val === 0x23E383 && tsz.val <= 8) trk.defaultDurNs = mkvUintBE(u, td, tsz.val);
          else if (tid.val === 0xE0) parseVideoSettings(u.subarray(td, te), trk);
          else if (tid.val === 0x6D80) trk.encoded = true;
          tp0 = te;
        }
        if (trk.type === 1) videoTracks.push(trk);
      }
      p = e;
    }
  }

  function mkvVideoFourcc(codecId) {
    if (codecId === "V_MPEG4/ISO/AVC") return "avc1";
    if (codecId === "V_MPEGH/ISO/HEVC") return "hvc1";
    return "";
  }
  function selectVideoTrack() {
    for (var i = 0; i < videoTracks.length; i++) {
      if (mkvVideoFourcc(videoTracks[i].codecId)) { chosen = videoTracks[i]; return; }
    }
    if (videoTracks.length) chosen = videoTracks[0];
  }

  var cap = 4096, vCount = 0;
  var vOffsets = new Float64Array(cap);
  var vSizes = new Uint32Array(cap);
  var vPtsSec = new Float64Array(cap);
  var vKey = new Uint8Array(cap);

  function pushFrame(off, sz, ptsSec, isKey) {
    if (vCount >= cap) {
      var nc = cap * 2;
      var no = new Float64Array(nc); no.set(vOffsets); vOffsets = no;
      var ns = new Uint32Array(nc); ns.set(vSizes); vSizes = ns;
      var nt = new Float64Array(nc); nt.set(vPtsSec); vPtsSec = nt;
      var nk = new Uint8Array(nc); nk.set(vKey); vKey = nk;
      cap = nc;
    }
    vOffsets[vCount] = off;
    vSizes[vCount] = sz;
    vPtsSec[vCount] = ptsSec;
    vKey[vCount] = isKey ? 1 : 0;
    vCount++;
  }

  async function indexVideoBlock(dataPos, dataSize, clusterTs, isSimple, hasRefBlock) {
    if (!chosen || dataSize < 5) return;
    if (!(await ensure(dataPos, Math.min(dataSize, 16)))) return;
    var r = dataPos - bufPos;
    var tn = mkvVint(buf, r, false);
    if (!tn || tn.val !== chosen.number) return;
    var relTs = (buf[r + tn.len] << 8) | buf[r + tn.len + 1];
    if (relTs & 0x8000) relTs -= 0x10000;
    var flags = buf[r + tn.len + 2];
    var lacing = (flags >> 1) & 3;
    var isKey = isSimple ? !!(flags & 0x80) : !hasRefBlock;
    var headerLen = tn.len + 3;
    var payloadPos = dataPos + headerLen;
    var payloadSize = dataSize - headerLen;
    if (payloadSize <= 0) return;
    var ptsSec = ((clusterTs + relTs) * tsScale) / 1e9;
    if (lacing === 0) {
      pushFrame(payloadPos, payloadSize, ptsSec, isKey);
      return;
    }
    if (!(await ensure(payloadPos, Math.min(payloadSize, 256)))) return;
    var lr = payloadPos - bufPos;
    var nFrames = buf[lr] + 1;
    var lp = lr + 1;
    var lens = [];
    if (lacing === 2) {
      var eq = Math.floor((payloadSize - 1) / nFrames);
      for (var fi = 0; fi < nFrames; fi++) lens.push(eq);
    } else if (lacing === 1) {
      var s1 = 0;
      for (var xi = 0; xi < nFrames - 1; xi++) {
        var fl = 0;
        while (lp < buf.length && buf[lp] === 255) { fl += 255; lp++; }
        if (lp < buf.length) fl += buf[lp++];
        lens.push(fl); s1 += fl;
      }
      lens.push(Math.max(0, payloadSize - (lp - lr) - s1));
    } else {
      var s2 = 0, prev = 0;
      for (var ei = 0; ei < nFrames - 1; ei++) {
        var v = mkvVint(buf, lp, false);
        if (!v) break;
        lp += v.len;
        var cur = ei === 0 ? v.val : (prev + (v.val - (Math.pow(2, 7 * v.len - 1) - 1)));
        lens.push(Math.max(0, cur)); prev = cur; s2 += Math.max(0, cur);
      }
      lens.push(Math.max(0, payloadSize - (lp - lr) - s2));
    }
    var curOff = payloadPos + (lp - lr);
    var frameStep = chosen.defaultDurNs > 0 ? (chosen.defaultDurNs / 1e9) : (1 / 30);
    for (var k = 0; k < lens.length; k++) {
      if (lens[k] > 0) pushFrame(curOff, lens[k], ptsSec + k * frameStep, k === 0 && isKey);
      curOff += lens[k];
    }
  }

  var pos = seg.dataPos, guard = 0;
  while (pos < segEnd && guard++ < 200000) {
    var h = await readHeaderAt(pos);
    if (!h) break;
    var elemEnd = h.size < 0 ? segEnd : Math.min(segEnd, h.dataPos + h.size);
    if (h.id === 0x1549A966 && h.size > 0 && h.size < 4 * 1024 * 1024) {
      parseInfo(new Uint8Array(await file.slice(h.dataPos, elemEnd).arrayBuffer()));
    } else if (h.id === 0x1654AE6B && h.size > 0 && h.size < 4 * 1024 * 1024) {
      parseTracks(new Uint8Array(await file.slice(h.dataPos, elemEnd).arrayBuffer()));
      selectVideoTrack();
      if (!chosen) return { ok: false, reason: "Berkas MKV/WebM ini tidak memiliki trek video." };
      var fc0 = mkvVideoFourcc(chosen.codecId);
      if (!fc0) {
        return { ok: false, reason: "Kodek video MKV/WebM '" + (chosen.codecId || "tidak dikenal") + "' belum didukung untuk remux MP4 tanpa encode ulang (saat ini mendukung H.264/AVC dan HEVC). Audio vokal tetap bisa diekspor." };
      }
      if (chosen.encoded) {
        return { ok: false, reason: "Trek video MKV memakai ContentEncoding/kompresi header yang belum didukung untuk remux langsung. Audio vokal tetap bisa diekspor." };
      }
      if (!chosen.codecPrivate || !chosen.codecPrivate.length) {
        return { ok: false, reason: "Konfigurasi kodek video (CodecPrivate) tidak ditemukan di MKV ini. Audio vokal tetap bisa diekspor." };
      }
    } else if (h.id === 0x1F43B675) {
      if (!chosen && videoTracks.length) selectVideoTrack();
      if (!chosen || !mkvVideoFourcc(chosen.codecId)) break;
      var clusterTs = 0, cp = h.dataPos, cGuard = 0;
      while (cp < elemEnd && cGuard++ < 250000) {
        var ch = await readHeaderAt(cp);
        if (!ch) break;
        if (h.size < 0 && (ch.id === 0x1F43B675 || ch.id === 0x1C53BB6B || ch.id === 0x1254C367 || ch.id === 0x1654AE6B || ch.id === 0x1549A966)) {
          elemEnd = cp;
          break;
        }
        var cEnd = ch.size < 0 ? elemEnd : Math.min(elemEnd, ch.dataPos + ch.size);
        if (ch.id === 0xE7 && ch.size > 0 && ch.size <= 8) {
          await ensure(ch.dataPos, ch.size);
          clusterTs = mkvUintBE(buf, ch.dataPos - bufPos, ch.size);
        } else if (ch.id === 0xA3 && ch.size > 0) {
          await indexVideoBlock(ch.dataPos, ch.size, clusterTs, true, false);
        } else if (ch.id === 0xA0 && ch.size > 0) {
          var bp = ch.dataPos, blkPos = -1, blkSz = 0, hasRef = false;
          while (bp < cEnd) {
            var bh = await readHeaderAt(bp);
            if (!bh || bh.size < 0) break;
            var bEnd = Math.min(cEnd, bh.dataPos + bh.size);
            if (bh.id === 0xA1) { blkPos = bh.dataPos; blkSz = bh.size; }
            else if (bh.id === 0xFB) hasRef = true;
            if (bEnd <= bp) break;
            bp = bEnd;
          }
          if (blkPos >= 0 && blkSz > 0) await indexVideoBlock(blkPos, blkSz, clusterTs, false, hasRef);
        }
        if (cEnd <= cp) break;
        cp = cEnd;
      }
    }
    if (elemEnd <= pos) break;
    pos = elemEnd;
  }

  if (!chosen) return { ok: false, reason: "Berkas MKV/WebM ini tidak memiliki trek video." };
  var vcodec = mkvVideoFourcc(chosen.codecId);
  if (!vcodec) {
    return { ok: false, reason: "Kodek video MKV/WebM '" + (chosen.codecId || "tidak dikenal") + "' belum didukung untuk remux MP4 tanpa encode ulang (mendukung H.264 dan HEVC). Audio vokal tetap bisa diekspor." };
  }
  if (vCount < 1) return { ok: false, reason: "Tidak ada frame video yang terbaca dari berkas MKV ini." };

  var maxPts = 0;
  for (var mi = 0; mi < vCount; mi++) if (vPtsSec[mi] > maxPts) maxPts = vPtsSec[mi];
  var defaultDurSec = chosen.defaultDurNs > 0 ? (chosen.defaultDurNs / 1e9) : (1 / 24);
  var durSec = infoDur > 0 ? Math.max((infoDur * tsScale) / 1e9, maxPts + defaultDurSec) : (maxPts + defaultDurSec);
  if (!isFinite(durSec) || durSec <= 0) durSec = vCount * defaultDurSec;

  return {
    ok: true,
    mkv: true,
    file: file,
    movieTs: 1000,
    durSec: durSec,
    videoCodec: vcodec,
    brand: "mp42",
    hasAudio: true,
    width: chosen.width || 1280,
    height: chosen.height || 720,
    displayWidth: chosen.displayWidth || chosen.width || 1280,
    displayHeight: chosen.displayHeight || chosen.height || 720,
    codecPrivate: chosen.codecPrivate,
    defaultDurSec: defaultDurSec,
    vCount: vCount,
    vOffsets: vOffsets.subarray(0, vCount),
    vSizes: vSizes.subarray(0, vCount),
    vPtsSec: vPtsSec.subarray(0, vCount),
    vKey: vKey.subarray(0, vCount)
  };
}

function u16be(n) { return [(n >>> 8) & 255, n & 255]; }
function zeroBytes(n) { return new Uint8Array(n); }

function buildMkvVideoTrak(info, mdatDataStart, useMov) {
  var b = X.box, s4 = X.str4, u32 = X.u32;
  var VTS = 90000;
  var n = info.vCount;
  var ptsTicks = new Int32Array(n);
  var sorted = new Float64Array(n);
  for (var i = 0; i < n; i++) {
    var t = Math.round(info.vPtsSec[i] * VTS);
    ptsTicks[i] = t;
    sorted[i] = t;
  }
  sorted.sort();
  var minCts = 0;
  var rawCts = new Int32Array(n);
  for (var i2 = 0; i2 < n; i2++) {
    var c = ptsTicks[i2] - Math.round(sorted[i2]);
    rawCts[i2] = c;
    if (c < minCts) minCts = c;
  }
  var cttsShift = -minCts;
  var hasCtts = false;
  var ctsVals = new Uint32Array(n);
  for (var i3 = 0; i3 < n; i3++) {
    var cv = rawCts[i3] + cttsShift;
    ctsVals[i3] = cv;
    if (cv !== 0) hasCtts = true;
  }

  var defDelta = Math.max(1, Math.round((info.defaultDurSec || (1 / 24)) * VTS));
  var deltas = new Uint32Array(n);
  for (var i4 = 0; i4 < n - 1; i4++) {
    var d = Math.round(sorted[i4 + 1]) - Math.round(sorted[i4]);
    deltas[i4] = d > 0 ? d : defDelta;
  }
  deltas[n - 1] = n > 1 ? deltas[n - 2] : defDelta;

  /* Run-length encode stts */
  var sttsEntries = [];
  for (var si = 0; si < n; ) {
    var dv = deltas[si], cnt = 1;
    while (si + cnt < n && deltas[si + cnt] === dv) cnt++;
    sttsEntries.push(cnt, dv);
    si += cnt;
  }
  var sttsBody = new Uint8Array(8 + sttsEntries.length * 4);
  wr32(sttsBody, 4, sttsEntries.length >> 1);
  for (var sj = 0; sj < sttsEntries.length; sj++) wr32(sttsBody, 8 + sj * 4, sttsEntries[sj]);
  var stts = b("stts", sttsBody);

  /* Optional ctts (version 0, unsigned non-negative offsets) */
  var ctts = null;
  if (hasCtts) {
    var cttsEntries = [];
    for (var ci = 0; ci < n; ) {
      var val = ctsVals[ci], ccnt = 1;
      while (ci + ccnt < n && ctsVals[ci + ccnt] === val) ccnt++;
      cttsEntries.push(ccnt, val);
      ci += ccnt;
    }
    var cttsBody = new Uint8Array(8 + cttsEntries.length * 4);
    wr32(cttsBody, 4, cttsEntries.length >> 1);
    for (var cj = 0; cj < cttsEntries.length; cj++) wr32(cttsBody, 8 + cj * 4, cttsEntries[cj]);
    ctts = b("ctts", cttsBody);
  }

  /* stss (sync/keyframe table) */
  var keys = [];
  for (var ki = 0; ki < n; ki++) if (info.vKey[ki]) keys.push(ki + 1);
  if (!keys.length) keys.push(1);
  var stssBody = new Uint8Array(8 + keys.length * 4);
  wr32(stssBody, 4, keys.length);
  for (var kj = 0; kj < keys.length; kj++) wr32(stssBody, 8 + kj * 4, keys[kj]);
  var stss = b("stss", stssBody);

  /* stsc: 1 sample per chunk */
  var stscBody = new Uint8Array(20);
  wr32(stscBody, 4, 1); wr32(stscBody, 8, 1); wr32(stscBody, 12, 1); wr32(stscBody, 16, 1);
  var stsc = b("stsc", stscBody);

  /* stsz */
  var stszBody = new Uint8Array(12 + n * 4);
  wr32(stszBody, 8, n);
  for (var zi = 0; zi < n; zi++) wr32(stszBody, 12 + zi * 4, info.vSizes[zi]);
  var stsz = b("stsz", stszBody);

  /* stco (or co64 if > 4GB) */
  var maxOff = mdatDataStart + info.file.size;
  var stco;
  if (maxOff <= 0xffffffff) {
    var stcoBody = new Uint8Array(8 + n * 4);
    wr32(stcoBody, 4, n);
    for (var oi = 0; oi < n; oi++) wr32(stcoBody, 8 + oi * 4, mdatDataStart + info.vOffsets[oi]);
    stco = b("stco", stcoBody);
  } else {
    var co64Body = new Uint8Array(8 + n * 8);
    wr32(co64Body, 4, n);
    for (var oi2 = 0; oi2 < n; oi2++) {
      var v64 = mdatDataStart + info.vOffsets[oi2];
      wr32(co64Body, 8 + oi2 * 8, Math.floor(v64 / 4294967296));
      wr32(co64Body, 12 + oi2 * 8, v64 % 4294967296);
    }
    stco = b("co64", co64Body);
  }

  /* stsd: avc1+avcC or hvc1+hvcC */
  var cfgType = info.videoCodec === "hvc1" ? "hvcC" : "avcC";
  var cfgBox = b(cfgType, info.codecPrivate);
  var sampleEntry = b(
    info.videoCodec,
    zeroBytes(6), u16be(1),
    zeroBytes(16),
    u16be(info.width), u16be(info.height),
    u32(0x00480000), u32(0x00480000),
    u32(0), u16be(1),
    zeroBytes(32),
    u16be(0x0018), u16be(0xffff),
    cfgBox
  );
  var stsd = b("stsd", u32(0), u32(1), sampleEntry);

  var stblParts = [stsd, stts];
  if (ctts) stblParts.push(ctts);
  stblParts.push(stss, stsc, stsz, stco);
  var stbl = b.apply(null, ["stbl"].concat(stblParts));

  var vmhd = b("vmhd", u32(1), zeroBytes(8));
  var urlBox = b("url ", u32(1));
  var dref = b("dref", u32(0), u32(1), urlBox);
  var dinf = b("dinf", dref);
  var minf = b("minf", vmhd, dinf, stbl);

  var mdDur = 0;
  for (var di = 0; di < n; di++) mdDur += deltas[di];
  var movDur = Math.max(1, Math.round(info.durSec * info.movieTs));
  var mdhd = b("mdhd", u32(0), u32(0), u32(0), u32(VTS), u32(mdDur), u16be(0x55c4), u16be(0));
  var hdlr = b("hdlr", u32(0), s4(useMov ? "mhlr" : "\0\0\0\0"), s4("vide"), zeroBytes(12), new Uint8Array([86, 105, 100, 101, 111, 72, 97, 110, 100, 108, 101, 114, 0]));
  var mdia = b("mdia", mdhd, hdlr, minf);

  var MATRIX = [].concat(u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000));
  var tkhd = b("tkhd",
    u32(3), u32(0), u32(0), u32(1), u32(0), u32(movDur),
    zeroBytes(8), u16be(0), u16be(0), u16be(0), u16be(0),
    MATRIX,
    u32((info.displayWidth || info.width) << 16),
    u32((info.displayHeight || info.height) << 16)
  );

  var trakParts = [tkhd];
  var firstPts = Math.round(sorted[0]);
  var mediaTime = Math.max(0, cttsShift + firstPts);
  if (mediaTime > 0) {
    var elst = b("elst", u32(0), u32(1), u32(movDur), u32(mediaTime), u16be(1), u16be(0));
    trakParts.push(b("edts", elst));
  }
  trakParts.push(mdia);
  return { trak: b.apply(null, ["trak"].concat(trakParts)), movDur: movDur };
}

function remuxMkv(info, audio, brand) {
  var b = X.box, s4 = X.str4, u32 = X.u32;
  var useMov = brand === "mov";
  var ftyp = ftypFor(info, useMov ? "mov" : "mp4");
  var aopts = { priming: audio.priming || 0, shiftMs: audio.shiftMs || 0, qt: useMov, chunkFrames: Math.max(1, Math.round((audio.sr || 44100) * 2 / 1024)) };
  var MATRIX = [].concat(u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000));
  var vMdatLen = info.file.size;
  var vMdatHdrLen = (vMdatLen + 8 > 0xffffffff) ? 16 : 8;

  function buildMoov(vMdatDataStart, audioOff) {
    var vt = buildMkvVideoTrak(info, vMdatDataStart, useMov);
    var at = X.trakBoxEx(audio.frames, audio.asc, audio.sr, 2, info.movieTs, audioOff, aopts);
    var movDur = Math.max(vt.movDur, at.movDur);
    var mvhd = b("mvhd", u32(0), u32(0), u32(0), u32(info.movieTs), u32(movDur), u32(0x00010000), u16be(0x0100), zeroBytes(10), MATRIX, zeroBytes(24), u32(3));
    return b("moov", mvhd, vt.trak, at.trak);
  }

  var probe = buildMoov(0, 0);
  var vMdatDataStart = ftyp.length + probe.length + vMdatHdrLen;
  var audioOff = vMdatDataStart + vMdatLen + 8;
  if (audioOff > 0xffffffff) throw new Error("Hasil lebih dari 4 GB, belum didukung.");
  var moovNew = buildMoov(vMdatDataStart, audioOff);
  if (moovNew.length !== probe.length) {
    vMdatDataStart = ftyp.length + moovNew.length + vMdatHdrLen;
    audioOff = vMdatDataStart + vMdatLen + 8;
    if (audioOff > 0xffffffff) throw new Error("Hasil lebih dari 4 GB, belum didukung.");
    moovNew = buildMoov(vMdatDataStart, audioOff);
  }

  var total = 0, i;
  for (i = 0; i < audio.frames.length; i++) total += audio.frames[i].length;
  if (!Number.isSafeInteger(total) || total > 0xffffffff - 8 || audioOff + 8 + total > 0xffffffff) {
    throw new Error("Hasil MP4/MOV melewati batas offset/ukuran 4 GB yang didukung.");
  }

  var vHead = new Uint8Array(vMdatHdrLen);
  if (vMdatHdrLen === 8) {
    wr32(vHead, 0, vMdatLen + 8);
    vHead.set(s4("mdat"), 4);
  } else {
    wr32(vHead, 0, 1);
    vHead.set(s4("mdat"), 4);
    var tot64 = vMdatLen + 16;
    wr32(vHead, 8, Math.floor(tot64 / 4294967296));
    wr32(vHead, 12, tot64 % 4294967296);
  }

  var aHead = new Uint8Array(8);
  wr32(aHead, 0, total + 8);
  aHead.set(s4("mdat"), 4);

  var packed = [], group = [], groupBytes = 0, GROUP_MAX = 1048576, gi, gj;
  function flushGroup() {
    if (!group.length) return;
    var buf = new Uint8Array(groupBytes), at = 0;
    for (gj = 0; gj < group.length; gj++) { buf.set(group[gj], at); at += group[gj].length; }
    packed.push(buf); group = []; groupBytes = 0;
  }
  for (gi = 0; gi < audio.frames.length; gi++) {
    group.push(audio.frames[gi]); groupBytes += audio.frames[gi].length;
    if (groupBytes >= GROUP_MAX) flushGroup();
  }
  flushGroup();

  var blob = new Blob([ftyp, moovNew, vHead, info.file.slice(0, info.file.size), aHead].concat(packed),
    { type: useMov ? "video/quicktime" : "video/mp4" });
  return { blob: blob, ext: useMov ? "mov" : "mp4", bytes: blob.size };
}

/* Tambah delta ke semua offset stco/co64 di dalam salinan trak (panjang tidak berubah). */
function shiftOffsets(trak, delta) {
  function walk(s, e) {
    var l = list(trak, s, e);
    for (var i = 0; i < l.length; i++) {
      var b = l[i], bs = b.start + b.hdr;
      if (CONTAINERS[b.type]) walk(bs, b.end);
      else if (b.type === "stco") {
        if (bs + 8 > b.end) throw new Error("Tabel offset stco terpotong.");
        var n = rd32(trak, bs + 4);
        if (bs + 8 + n * 4 > b.end) throw new Error("Jumlah entri stco melebihi ukuran box.");
        for (var k = 0; k < n; k++) {
          var v = rd32(trak, bs + 8 + k * 4) + delta;
          if (v < 0 || v > 4294967295) throw new Error("Offset sampel di luar 4 GB. Berkas ini butuh co64 dan belum didukung.");
          wr32(trak, bs + 8 + k * 4, v);
        }
      } else if (b.type === "co64") {
        if (bs + 8 > b.end) throw new Error("Tabel offset co64 terpotong.");
        var n2 = rd32(trak, bs + 4);
        if (bs + 8 + n2 * 8 > b.end) throw new Error("Jumlah entri co64 melebihi ukuran box.");
        for (var k2 = 0; k2 < n2; k2++) {
          var o = bs + 8 + k2 * 8;
          var v2 = rd32(trak, o) * 4294967296 + rd32(trak, o + 4) + delta;
          if (v2 < 0) throw new Error("Offset sampel tidak valid.");
          wr32(trak, o, Math.floor(v2 / 4294967296));
          wr32(trak, o + 4, v2 % 4294967296);
        }
      }
    }
  }
  walk(0, trak.length);
}

function ftypFor(info, brand) {
  var b = X.box, s4 = X.str4, u32 = X.u32;
  if (brand === "mov") return b("ftyp", s4("qt  "), u32(0), s4("qt  "));
  if (brand === "mp4") return b("ftyp", s4("mp42"), u32(0), s4("isom"), s4("mp42"));
  if (info.ftyp) return info.ftyp;
  return b("ftyp", s4("mp42"), u32(0), s4("isom"), s4("mp42"));
}

/* Perkiraan ukuran hasil: blok mdat asli + moov baru + audio baru. Audio lama tetap
   ada di blok asli (tidak dibuang), jadi hasil selalu sedikit lebih besar dari sumber. */
function estimate(info, kbps, sr) {
  var secs = info.durSec, n = Math.ceil(secs * (sr || 44100) / 1024);
  var audio = Math.round(kbps * 125 * secs);
  if (info.mkv) {
    var moovEst = 4096 + info.vCount * 16 + n * 4;
    var totalMkv = 32 + moovEst + info.file.size + 16 + audio;
    return { bytes: totalMkv, tooBig: totalMkv > 4294967295 - 65536 };
  }
  var moovNew = info.moov.length + 700 + n * 4;
  var total = 28 + moovNew + (info.blockEnd - info.blockStart) + 8 + audio;
  return { bytes: total, tooBig: total > 4294967295 - 65536 };
}

/* audio: { frames: [Uint8Array], asc, sr, priming, shiftMs }. brand: "mp4" | "mov" | "same".
   Mengembalikan { blob, ext, bytes }. */
function remux(info, audio, brand) {
  if (!info.ok) throw new Error(info.reason || "Berkas tidak bisa digabung.");
  if (!audio.frames || !audio.frames.length) throw new Error("Audio hasil kosong.");
  if (info.mkv) return remuxMkv(info, audio, brand || "mp4");
  if ((info.videoCodec === "vp09" || info.videoCodec === "av01") && brand === "mov") throw new Error((info.videoCodec === "av01" ? "AV1" : "VP9") + " dipertahankan tanpa encode ulang hanya dalam kontainer MP4. Pilih MP4 atau Sama dengan sumber.");
  var moov = info.moov;
  var ftyp = ftypFor(info, brand || "same");
  var useMov = brand === "mov" || (brand !== "mp4" && /^qt/.test(info.brand));
  var aopts = { priming: audio.priming || 0, shiftMs: audio.shiftMs || 0, qt: useMov, chunkFrames: Math.max(1, Math.round((audio.sr || 44100) * 2 / 1024)) };
  var maxId = 0;
  var keptRanges = [];
  info.traks.forEach(function (t, i) {
    var tk = child(moov, t, "tkhd");
    if (tk && tk.start + tk.hdr + 24 <= tk.end) {
      var ver = moov[tk.start + tk.hdr];
      var id = rd32(moov, tk.start + tk.hdr + (ver === 1 ? 20 : 12));
      if (id > maxId) maxId = id;
    }
    if (info.tracks[i].handler !== "soun") keptRanges.push(t);
  });
  var newId = maxId + 1;
  var blockLen = info.blockEnd - info.blockStart;

  function build(delta, audioOff) {
    var parts = [];
    info.kids.forEach(function (k) {
      if (k.type === "trak") {
        var idx = info.traks.indexOf(k);
        if (info.tracks[idx].handler === "soun") return;
        var copy = moov.slice(k.start, k.end);
        shiftOffsets(copy, delta);
        parts.push(copy);
      } else if (k.type === "mvhd") {
        var m = moov.slice(k.start, k.end);
        wr32(m, m.length - 4, newId + 1);
        parts.push(m);
      } else parts.push(moov.slice(k.start, k.end));
    });
    parts.push(X.trakBox(audio.frames, audio.asc, audio.sr, newId, info.movieTs, audioOff, aopts));
    return X.box.apply(null, ["moov"].concat(parts));
  }
  var probe = build(0, 0);
  var newStart = ftyp.length + probe.length;
  var delta = newStart - info.blockStart;
  var audioOff = newStart + blockLen + 8;
  if (audioOff > 4294967295) throw new Error("Hasil lebih dari 4 GB, belum didukung.");
  var moovNew = build(delta, audioOff);
  var total = 0, i;
  for (i = 0; i < audio.frames.length; i++) total += audio.frames[i].length;
  if (!Number.isSafeInteger(total) || total > 0xffffffff - 8 || audioOff + 8 + total > 0xffffffff) {
    throw new Error("Hasil MP4/MOV melewati batas offset/ukuran 4 GB yang didukung.");
  }
  var head = new Uint8Array(8);
  wr32(head, 0, total + 8);
  head.set(X.str4("mdat"), 4);
  /* Ribuan Uint8Array kecil dijadikan Blob terpisah membuat Safari lambat/macet saat membaca
     hasil gabungan. Frame AAC digabung menjadi potongan ~1 MB; urutan dan isi byte tetap sama. */
  var packed = [], group = [], groupBytes = 0, GROUP_MAX = 1048576, gi, gj;
  function flushGroup() {
    if (!group.length) return;
    var buf = new Uint8Array(groupBytes), at = 0;
    for (gj = 0; gj < group.length; gj++) { buf.set(group[gj], at); at += group[gj].length; }
    packed.push(buf); group = []; groupBytes = 0;
  }
  for (gi = 0; gi < audio.frames.length; gi++) {
    group.push(audio.frames[gi]); groupBytes += audio.frames[gi].length;
    if (groupBytes >= GROUP_MAX) flushGroup();
  }
  flushGroup();
  var blob = new Blob([ftyp, moovNew, info.file.slice(info.blockStart, info.blockEnd), head].concat(packed),
    { type: useMov ? "video/quicktime" : "video/mp4" });
  return { blob: blob, ext: useMov ? "mov" : "mp4", bytes: blob.size };
}

var api = { analyze: analyze, remux: remux, estimate: estimate, VIDEO_OK: VIDEO_OK };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.Mp4Mux = api;
})(typeof self !== "undefined" ? self : this);
