/* Music Remover v1.0.1 — Local Streaming Media Demuxers (WAV, AIFF, MP3, MKV/MKA/WebM).
 * Reads arbitrarily large local files in small File.slice() windows with zero external dependencies.
 * Classic browser global (MRMediaDemux) + Node CommonJS compatible. */
(function (root) {
  "use strict";

  var SR_OUT = 44100;

  async function readSlice(file, start, end) {
    var a = Math.max(0, start);
    var b = Math.min(file.size, end);
    if (b <= a) return new Uint8Array(0);
    return new Uint8Array(await file.slice(a, b).arrayBuffer());
  }

  function str4(u, o) {
    return String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
  }
  function u16le(u, o) { return u[o] | (u[o + 1] << 8); }
  function u32le(u, o) { return (u[o] | (u[o + 1] << 8) | (u[o + 2] << 16) | (u[o + 3] << 24)) >>> 0; }
  function u16be(u, o) { return (u[o] << 8) | u[o + 1]; }
  function u32be(u, o) { return ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0; }

  function resampleStereo(srcL, srcR, inRate, outRate, resampleFn) {
    if (inRate === outRate) return { l: srcL, r: srcR };
    if (typeof resampleFn === "function") {
      return { l: resampleFn(srcL, inRate, outRate), r: resampleFn(srcR, inRate, outRate) };
    }
    var ratio = inRate / outRate;
    var n = Math.max(1, Math.round(srcL.length / ratio));
    var outL = new Float32Array(n), outR = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var pos = i * ratio;
      var idx = Math.floor(pos);
      var frac = pos - idx;
      var i1 = Math.min(srcL.length - 1, idx + 1);
      var i0 = Math.min(srcL.length - 1, idx);
      outL[i] = srcL[i0] + (srcL[i1] - srcL[i0]) * frac;
      outR[i] = srcR[i0] + (srcR[i1] - srcR[i0]) * frac;
    }
    return { l: outL, r: outR };
  }

  function decodePcmBytes(bytes, channels, bitDepth, isFloat, littleEndian) {
    var bytesPerSample = bitDepth >> 3;
    var blockAlign = channels * bytesPerSample;
    var nFrames = Math.floor(bytes.length / blockAlign);
    var L = new Float32Array(nFrames);
    var R = new Float32Array(nFrames);
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (var f = 0; f < nFrames; f++) {
      var base = f * blockAlign;
      var sL = 0, sR = 0;
      for (var ch = 0; ch < Math.min(channels, 2); ch++) {
        var o = base + ch * bytesPerSample;
        var v = 0;
        if (isFloat) {
          v = bitDepth === 64 ? dv.getFloat64(o, littleEndian) : dv.getFloat32(o, littleEndian);
        } else if (bitDepth === 8) {
          v = littleEndian ? ((bytes[o] - 128) / 128) : ((dv.getInt8(o)) / 128);
        } else if (bitDepth === 16) {
          v = dv.getInt16(o, littleEndian) / 32768;
        } else if (bitDepth === 24) {
          var b0 = bytes[o], b1 = bytes[o + 1], b2 = bytes[o + 2];
          var iv = littleEndian ? (b0 | (b1 << 8) | (b2 << 16)) : ((b0 << 16) | (b1 << 8) | b2);
          if (iv & 0x800000) iv |= 0xFF000000;
          v = iv / 8388608;
        } else if (bitDepth === 32) {
          v = dv.getInt32(o, littleEndian) / 2147483648;
        }
        if (ch === 0) sL = v;
        else sR = v;
      }
      L[f] = sL;
      R[f] = channels > 1 ? sR : sL;
    }
    return { l: L, r: R };
  }

  function buildPcmReader(file, meta, opts) {
    var sr = meta.sampleRate;
    var channels = meta.channels;
    var bitDepth = meta.bitDepth;
    var isFloat = meta.isFloat;
    var littleEndian = meta.littleEndian;
    var dataOffset = meta.dataOffset;
    var totalSrcFrames = meta.totalFrames;
    var blockAlign = meta.blockAlign;
    var totalOutSamples = Math.max(0, Math.floor(totalSrcFrames * (SR_OUT / sr)));
    var resampleFn = opts && opts.resample;

    return {
      format: meta.format,
      sampleRate: sr,
      channels: channels,
      samples: totalOutSamples,
      resampled: sr !== SR_OUT,
      note: meta.format + " " + bitDepth + "-bit " + (channels === 1 ? "mono" : (channels + " ch"))
        + " (" + sr + " Hz, streaming lokal tanpa batas ukuran).",
      read: async function (from, len) {
        var outL = new Float32Array(len), outR = new Float32Array(len);
        if (from >= totalOutSamples || len <= 0) return { l: outL, r: outR };
        var ratio = sr / SR_OUT;
        var pad = sr === SR_OUT ? 0 : 24;
        var s0 = Math.max(0, Math.floor(from * ratio) - pad);
        var s1 = Math.min(totalSrcFrames, Math.ceil((from + len) * ratio) + pad);
        if (s1 <= s0) return { l: outL, r: outR };
        var raw = await readSlice(file, dataOffset + s0 * blockAlign, dataOffset + s1 * blockAlign);
        var dec = decodePcmBytes(raw, channels, bitDepth, isFloat, littleEndian);
        if (sr === SR_OUT) {
          var n = Math.min(len, dec.l.length);
          outL.set(dec.l.subarray(0, n), 0);
          outR.set(dec.r.subarray(0, n), 0);
          return { l: outL, r: outR };
        }
        var rs = resampleStereo(dec.l, dec.r, sr, SR_OUT, resampleFn);
        var rsStartOut = Math.round(s0 / ratio);
        var offset = from - rsStartOut;
        var dstAt = offset < 0 ? -offset : 0;
        var srcAt = offset < 0 ? 0 : offset;
        var nCopy = Math.min(len - dstAt, rs.l.length - srcAt);
        if (nCopy > 0) {
          outL.set(rs.l.subarray(srcAt, srcAt + nCopy), dstAt);
          outR.set(rs.r.subarray(srcAt, srcAt + nCopy), dstAt);
        }
        return { l: outL, r: outR };
      },
      release: function () {}
    };
  }

  /* ---------- 1. Streaming WAV Reader (RIFF/WAVE) ---------- */
  async function openWav(file, opts) {
    if (!file || file.size < 44) return null;
    var head = await readSlice(file, 0, Math.min(file.size, 65536));
    if (head.length < 12 || str4(head, 0) !== "RIFF" || str4(head, 8) !== "WAVE") return null;
    var pos = 12;
    var fmt = null, dataOffset = -1, dataSize = 0;
    while (pos + 8 <= file.size) {
      var chHead = pos + 8 <= head.length ? head.subarray(pos, pos + 8) : await readSlice(file, pos, pos + 8);
      if (chHead.length < 8) break;
      var id = str4(chHead, 0);
      var size = u32le(chHead, 4);
      var payloadPos = pos + 8;
      if (id === "fmt " && size >= 16) {
        var fb = payloadPos + size <= head.length
          ? head.subarray(payloadPos, payloadPos + size)
          : await readSlice(file, payloadPos, payloadPos + Math.min(size, 64));
        var tag = u16le(fb, 0);
        var channels = u16le(fb, 2);
        var sampleRate = u32le(fb, 4);
        var blockAlign = u16le(fb, 12);
        var bitDepth = u16le(fb, 14);
        var isFloat = tag === 3;
        if (tag === 0xFFFE && fb.length >= 26) {
          var subTag = u16le(fb, 24);
          tag = subTag;
          isFloat = subTag === 3;
        }
        if (tag !== 1 && tag !== 3) return null;
        if (channels < 1 || sampleRate < 8000 || [8, 16, 24, 32, 64].indexOf(bitDepth) < 0) return null;
        fmt = { channels: channels, sampleRate: sampleRate, blockAlign: blockAlign || (channels * (bitDepth >> 3)), bitDepth: bitDepth, isFloat: isFloat };
      } else if (id === "data") {
        dataOffset = payloadPos;
        dataSize = Math.min(size || (file.size - payloadPos), Math.max(0, file.size - payloadPos));
        break;
      }
      pos = payloadPos + size + (size & 1);
      if (pos <= payloadPos) break;
    }
    if (!fmt || dataOffset < 0 || dataSize < fmt.blockAlign) return null;
    return buildPcmReader(file, {
      format: "WAV",
      sampleRate: fmt.sampleRate,
      channels: fmt.channels,
      bitDepth: fmt.bitDepth,
      isFloat: fmt.isFloat,
      littleEndian: true,
      dataOffset: dataOffset,
      blockAlign: fmt.blockAlign,
      totalFrames: Math.floor(dataSize / fmt.blockAlign)
    }, opts);
  }

  /* ---------- 2. Streaming AIFF / AIFC Reader ---------- */
  function readIeee80(u, o) {
    var expon = ((u[o] & 0x7F) << 8) | u[o + 1];
    var hi = u32be(u, o + 2);
    var lo = u32be(u, o + 6);
    if (expon === 0 && hi === 0 && lo === 0) return 0;
    var val = hi * Math.pow(2, expon - 16383 - 31) + lo * Math.pow(2, expon - 16383 - 63);
    return (u[o] & 0x80) ? -val : val;
  }

  async function openAiff(file, opts) {
    if (!file || file.size < 46) return null;
    var head = await readSlice(file, 0, Math.min(file.size, 65536));
    if (head.length < 12 || str4(head, 0) !== "FORM") return null;
    var formType = str4(head, 8);
    if (formType !== "AIFF" && formType !== "AIFC") return null;
    var pos = 12;
    var comm = null, dataOffset = -1, dataSize = 0;
    while (pos + 8 <= file.size) {
      var chHead = pos + 8 <= head.length ? head.subarray(pos, pos + 8) : await readSlice(file, pos, pos + 8);
      if (chHead.length < 8) break;
      var id = str4(chHead, 0);
      var size = u32be(chHead, 4);
      var payloadPos = pos + 8;
      if (id === "COMM" && size >= 18) {
        var cb = payloadPos + size <= head.length
          ? head.subarray(payloadPos, payloadPos + size)
          : await readSlice(file, payloadPos, payloadPos + Math.min(size, 64));
        var channels = u16be(cb, 0);
        var frames = u32be(cb, 2);
        var bitDepth = u16be(cb, 6);
        var sampleRate = Math.round(readIeee80(cb, 8));
        var comp = (formType === "AIFC" && cb.length >= 22) ? str4(cb, 18) : "NONE";
        var isFloat = (comp === "fl32" || comp === "FL32" || comp === "fl64" || comp === "FL64");
        var littleEndian = (comp === "sowt");
        if (comp !== "NONE" && comp !== "twos" && comp !== "sowt" && !isFloat) return null;
        if (channels < 1 || sampleRate < 8000 || [8, 16, 24, 32, 64].indexOf(bitDepth) < 0) return null;
        comm = { channels: channels, frames: frames, bitDepth: bitDepth, sampleRate: sampleRate, isFloat: isFloat, littleEndian: littleEndian };
      } else if (id === "SSND" && size >= 8) {
        var sb = payloadPos + 8 <= head.length ? head.subarray(payloadPos, payloadPos + 8) : await readSlice(file, payloadPos, payloadPos + 8);
        var ssndOff = u32be(sb, 0);
        dataOffset = payloadPos + 8 + ssndOff;
        dataSize = Math.max(0, Math.min(size - 8 - ssndOff, file.size - dataOffset));
        break;
      }
      pos = payloadPos + size + (size & 1);
      if (pos <= payloadPos) break;
    }
    if (!comm || dataOffset < 0) return null;
    var blockAlign = comm.channels * (comm.bitDepth >> 3);
    var totalFrames = Math.min(comm.frames || Math.floor(dataSize / blockAlign), Math.floor(dataSize / blockAlign));
    if (totalFrames < 1) return null;
    return buildPcmReader(file, {
      format: formType,
      sampleRate: comm.sampleRate,
      channels: comm.channels,
      bitDepth: comm.bitDepth,
      isFloat: comm.isFloat,
      littleEndian: comm.littleEndian,
      dataOffset: dataOffset,
      blockAlign: blockAlign,
      totalFrames: totalFrames
    }, opts);
  }

  /* ---------- 3. Streaming MP3 Frame-Indexed Reader ---------- */
  var MP3_BR_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  var MP3_BR_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
  var MP3_SR_TABLE = {
    3: [44100, 48000, 32000],
    2: [22050, 24000, 16000],
    0: [11025, 12000, 8000]
  };

  function parseMp3Header(u, o) {
    if (o + 4 > u.length) return null;
    if (u[o] !== 0xFF || (u[o + 1] & 0xE0) !== 0xE0) return null;
    var ver = (u[o + 1] >> 3) & 3;
    var layer = (u[o + 1] >> 1) & 3;
    var brIdx = (u[o + 2] >> 4) & 15;
    var srIdx = (u[o + 2] >> 2) & 3;
    var pad = (u[o + 2] >> 1) & 1;
    if (ver === 1 || layer !== 1 || brIdx === 0 || brIdx === 15 || srIdx === 3) return null;
    var sr = MP3_SR_TABLE[ver][srIdx];
    var br = (ver === 3 ? MP3_BR_V1_L3[brIdx] : MP3_BR_V2_L3[brIdx]) * 1000;
    var spf = ver === 3 ? 1152 : 576;
    var frameLen = Math.floor((spf / 8) * br / sr) + pad;
    if (frameLen < 24 || frameLen > 4096) return null;
    return { ver: ver, sr: sr, br: br, spf: spf, size: frameLen, mono: ((u[o + 3] >> 6) & 3) === 3 };
  }

  async function openMp3(file, opts) {
    if (!file || file.size < 128) return null;
    var head = await readSlice(file, 0, Math.min(file.size, 65536));
    var startPos = 0;
    if (head.length >= 10 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
      var id3Size = ((head[6] & 0x7F) << 21) | ((head[7] & 0x7F) << 14) | ((head[8] & 0x7F) << 7) | (head[9] & 0x7F);
      startPos = 10 + id3Size + ((head[5] & 0x10) ? 10 : 0);
    }
    var probe = startPos + 16384 <= head.length
      ? head.subarray(startPos)
      : await readSlice(file, startPos, Math.min(file.size, startPos + 65536));
    var firstOff = -1, firstHdr = null;
    for (var i = 0; i + 4 < probe.length; i++) {
      var h = parseMp3Header(probe, i);
      if (h && i + h.size + 4 <= probe.length) {
        var h2 = parseMp3Header(probe, i + h.size);
        if (h2 && h2.sr === h.sr && h2.ver === h.ver) {
          firstOff = startPos + i;
          firstHdr = h;
          break;
        }
      }
    }
    if (firstOff < 0 || !firstHdr) return null;

    var cap = Math.max(1024, Math.ceil((file.size - firstOff) / Math.max(64, firstHdr.size)) + 256);
    var offsets = new Float64Array(cap);
    var sizes = new Uint16Array(cap);
    var count = 0;

    function pushFrame(off, sz) {
      if (count >= offsets.length) {
        var nextOff = new Float64Array(offsets.length * 2);
        var nextSz = new Uint16Array(sizes.length * 2);
        nextOff.set(offsets); nextSz.set(sizes);
        offsets = nextOff; sizes = nextSz;
      }
      offsets[count] = off;
      sizes[count] = sz;
      count++;
    }

    var CHUNK = 1024 * 1024;
    var cursor = firstOff;
    var endLimit = file.size;
    /* Check trailing ID3v1 tag */
    if (file.size > 128) {
      var tail = await readSlice(file, file.size - 128, file.size);
      if (tail.length >= 3 && tail[0] === 0x54 && tail[1] === 0x41 && tail[2] === 0x47) endLimit -= 128;
    }

    while (cursor + 4 <= endLimit) {
      var buf = await readSlice(file, cursor, Math.min(endLimit, cursor + CHUNK));
      if (buf.length < 4) break;
      var p = 0;
      var progressed = false;
      while (p + 4 <= buf.length) {
        var fh = parseMp3Header(buf, p);
        if (fh && fh.sr === firstHdr.sr && fh.ver === firstHdr.ver) {
          if (p + fh.size > buf.length) break;
          /* Skip Xing / Info / VBRI metadata frame if it is the very first frame */
          if (count === 0) {
            var sideLen = fh.ver === 3 ? (fh.mono ? 17 : 32) : (fh.mono ? 9 : 17);
            var tagOff = p + 4 + sideLen;
            var isMeta = (tagOff + 4 <= p + fh.size) && (str4(buf, tagOff) === "Xing" || str4(buf, tagOff) === "Info");
            if (!isMeta && p + 36 <= p + fh.size && str4(buf, p + 32) === "VBRI") isMeta = true;
            if (isMeta) { p += fh.size; progressed = true; continue; }
          }
          pushFrame(cursor + p, fh.size);
          p += fh.size;
          progressed = true;
        } else {
          p++;
        }
      }
      if (!progressed) {
        cursor += Math.max(1, buf.length - 4);
      } else {
        cursor += p;
      }
      if (buf.length < CHUNK && p + 4 > buf.length) break;
    }
    if (count < 2) return null;

    var sr = firstHdr.sr;
    var spf = firstHdr.spf;
    var frameDur = spf / sr;
    var totalOutSamples = Math.max(0, Math.floor(count * frameDur * SR_OUT));
    var decodeFn = opts && opts.decodeTo44100;
    if (typeof decodeFn !== "function") return null;

    return {
      format: "MP3",
      sampleRate: sr,
      samples: totalOutSamples,
      resampled: sr !== SR_OUT,
      note: "MP3 (" + sr + " Hz, " + count + " frame, streaming lokal tanpa batas ukuran).",
      read: async function (from, len) {
        var L = new Float32Array(len), R = new Float32Array(len);
        var t0 = from / SR_OUT;
        var t1 = (from + len) / SR_OUT;
        var f0 = Math.max(0, Math.floor(t0 / frameDur) - 6);
        var f1 = Math.min(count, Math.ceil((t1 + 0.25) / frameDur) + 2);
        if (f1 <= f0) return { l: L, r: R };
        var byteStart = offsets[f0];
        var byteEnd = offsets[f1 - 1] + sizes[f1 - 1];
        var sliceBytes = await readSlice(file, byteStart, byteEnd);
        var audio = await decodeFn(sliceBytes.buffer);
        var aL = audio.getChannelData(0);
        var aR = audio.numberOfChannels > 1 ? audio.getChannelData(1) : aL;
        var decStartOut = Math.round(f0 * frameDur * SR_OUT);
        var expectedLen = Math.round((f1 - f0) * frameDur * SR_OUT);
        /* Compensate browser MP3 decoder priming delay when decoded buffer is longer than expected */
        var priming = Math.max(0, Math.min(2400, aL.length - expectedLen));
        var srcAt = (from - decStartOut) + priming;
        var dstAt = 0;
        var n = len;
        if (srcAt < 0) { n += srcAt; dstAt -= srcAt; srcAt = 0; }
        n = Math.min(n, aL.length - srcAt, len - dstAt);
        if (n > 0) {
          L.set(aL.subarray(srcAt, srcAt + n), dstAt);
          R.set(aR.subarray(srcAt, srcAt + n), dstAt);
        }
        return { l: L, r: R };
      },
      release: function () { offsets = null; sizes = null; }
    };
  }

  /* ---------- 4. Streaming Matroska / EBML Demuxer (.mkv, .mka, .webm) ---------- */
  function readVint(u, o, keepMask) {
    if (o >= u.length) return null;
    var first = u[o];
    if (first === 0) return null;
    var len = 1, mask = 0x80;
    while (len <= 8 && (first & mask) === 0) { mask >>= 1; len++; }
    if (len > 8 || o + len > u.length) return null;
    var val = keepMask ? first : (first & (mask - 1));
    var allOnes = !keepMask && (val === (mask - 1));
    for (var i = 1; i < len; i++) {
      val = val * 256 + u[o + i];
      if (u[o + i] !== 0xFF) allOnes = false;
    }
    return { val: allOnes ? -1 : val, len: len };
  }

  function readUintBE(u, o, n) {
    var v = 0;
    for (var i = 0; i < n; i++) v = v * 256 + u[o + i];
    return v;
  }

  function readFloatBE(u, o, n) {
    var dv = new DataView(u.buffer, u.byteOffset + o, n);
    if (n === 4) return dv.getFloat32(0, false);
    if (n === 8) return dv.getFloat64(0, false);
    return 0;
  }

  function readAscii(u, o, n) {
    var s = "";
    for (var i = 0; i < n; i++) {
      var c = u[o + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function parseEbmlChildren(u, start, end, onChild) {
    var p = start;
    while (p < end) {
      var id = readVint(u, p, true);
      if (!id) break;
      p += id.len;
      var sz = readVint(u, p, false);
      if (!sz) break;
      p += sz.len;
      var childEnd = sz.val < 0 ? end : Math.min(end, p + sz.val);
      onChild(id.val, p, childEnd);
      if (childEnd <= p && sz.val > 0) break;
      p = childEnd;
    }
  }

  var AAC_SR_TABLE = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  function parseAacParams(track) {
    var profile = 2, srIdx = 4, ch = track.channels || 2;
    if (track.codecPrivate && track.codecPrivate.length >= 2) {
      var b0 = track.codecPrivate[0], b1 = track.codecPrivate[1];
      var obj = (b0 >> 3) & 31;
      if (obj >= 1 && obj <= 4) profile = obj;
      var idx = ((b0 & 7) << 1) | ((b1 >> 7) & 1);
      if (idx < AAC_SR_TABLE.length) srIdx = idx;
      var c = (b1 >> 3) & 15;
      if (c >= 1 && c <= 7) ch = c;
    } else {
      var best = 4, bestDiff = 1e9;
      for (var i = 0; i < AAC_SR_TABLE.length; i++) {
        var d = Math.abs(AAC_SR_TABLE[i] - (track.sampleRate || 44100));
        if (d < bestDiff) { bestDiff = d; best = i; }
      }
      srIdx = best;
    }
    return { profile: profile, srIdx: srIdx, ch: Math.min(7, Math.max(1, ch)), sr: AAC_SR_TABLE[srIdx] || track.sampleRate || 44100 };
  }

  function makeAdtsHeader(aacParams, frameLen) {
    var full = frameLen + 7;
    var h = new Uint8Array(7);
    h[0] = 0xFF; h[1] = 0xF1;
    h[2] = (((aacParams.profile - 1) & 3) << 6) | ((aacParams.srIdx & 15) << 2) | ((aacParams.ch >> 2) & 1);
    h[3] = ((aacParams.ch & 3) << 6) | ((full >> 11) & 3);
    h[4] = (full >> 3) & 255;
    h[5] = ((full & 7) << 5) | 0x1F;
    h[6] = 0xFC;
    return h;
  }

  function mkvCodecCategory(codecId) {
    var c = String(codecId || "");
    if (c === "A_AAC" || c.indexOf("A_AAC/") === 0) return "aac";
    if (c === "A_MPEG/L3") return "mp3";
    if (c === "A_OPUS") return "opus";
    if (c === "A_VORBIS") return "vorbis";
    if (c === "A_FLAC") return "flac";
    if (c === "A_PCM/INT/LIT") return "pcm-le";
    if (c === "A_PCM/INT/BIG") return "pcm-be";
    if (c === "A_PCM/FLOAT/IEEE") return "pcm-f32";
    return null;
  }

  async function decodeWithWebCodecs(codecName, track, packets) {
    var AudioDec = root && root.AudioDecoder;
    var EncChunk = root && root.EncodedAudioChunk;
    if (typeof AudioDec !== "function" || typeof EncChunk !== "function") return null;
    var cfg = {
      codec: codecName,
      sampleRate: Math.round(track.sampleRate || 48000),
      numberOfChannels: Math.max(1, track.channels || 2)
    };
    if (track.codecPrivate && track.codecPrivate.length) cfg.description = track.codecPrivate;
    var sup = await AudioDec.isConfigSupported(cfg);
    if (!sup || !sup.supported) return null;

    var chunksL = [], chunksR = [], totalF = 0, outSr = cfg.sampleRate;
    var decErr = null;
    var decoder = new AudioDec({
      output: function (ad) {
        try {
          outSr = ad.sampleRate || outSr;
          var nf = ad.numberOfFrames;
          var nc = ad.numberOfChannels;
          var l = new Float32Array(nf), r = new Float32Array(nf);
          if (ad.format && ad.format.indexOf("planar") >= 0) {
            ad.copyTo(l, { planeIndex: 0, format: "f32-planar" });
            if (nc > 1) ad.copyTo(r, { planeIndex: 1, format: "f32-planar" });
            else r.set(l);
          } else {
            var inter = new Float32Array(nf * nc);
            ad.copyTo(inter, { planeIndex: 0, format: "f32" });
            for (var i = 0; i < nf; i++) {
              l[i] = inter[i * nc];
              r[i] = nc > 1 ? inter[i * nc + 1] : l[i];
            }
          }
          chunksL.push(l); chunksR.push(r); totalF += nf;
        } finally {
          ad.close();
        }
      },
      error: function (e) { decErr = e; }
    });
    try {
      decoder.configure(cfg);
      for (var i = 0; i < packets.length; i++) {
        var pk = packets[i];
        decoder.decode(new EncChunk({
          type: "key",
          timestamp: Math.max(0, Math.round(pk.timeSec * 1e6)),
          data: pk.bytes
        }));
      }
      await decoder.flush();
      if (decErr) throw decErr;
    } finally {
      try { decoder.close(); } catch (e) {}
    }
    var fullL = new Float32Array(totalF), fullR = new Float32Array(totalF), pos = 0;
    for (var j = 0; j < chunksL.length; j++) {
      fullL.set(chunksL[j], pos);
      fullR.set(chunksR[j], pos);
      pos += chunksL[j].length;
    }
    return { l: fullL, r: fullR, sampleRate: outSr };
  }

  async function openMkv(file, opts) {
    if (!file || file.size < 32) return null;
    var magic = await readSlice(file, 0, 4);
    if (magic.length < 4 || magic[0] !== 0x1A || magic[1] !== 0x45 || magic[2] !== 0xDF || magic[3] !== 0xA3) {
      return null;
    }

    /* Buffered cursor over File.slice() so we never hold video data in RAM */
    var BUF_SIZE = 512 * 1024;
    var buf = new Uint8Array(0), bufPos = 0;

    async function ensure(filePos, need) {
      if (filePos >= bufPos && filePos + need <= bufPos + buf.length) return;
      var readLen = Math.max(BUF_SIZE, need);
      bufPos = filePos;
      buf = await readSlice(file, filePos, Math.min(file.size, filePos + readLen));
    }

    async function readHeaderAt(filePos) {
      if (filePos >= file.size) return null;
      await ensure(filePos, 16);
      var rel = filePos - bufPos;
      if (rel >= buf.length) return null;
      var id = readVint(buf, rel, true);
      if (!id) return null;
      var sz = readVint(buf, rel + id.len, false);
      if (!sz) return null;
      return { id: id.val, size: sz.val, headerLen: id.len + sz.len, dataPos: filePos + id.len + sz.len };
    }

    /* Skip EBML header */
    var ebmlHdr = await readHeaderAt(0);
    if (!ebmlHdr || ebmlHdr.id !== 0x1A45DFA3 || ebmlHdr.size < 0) return null;
    var segPos = ebmlHdr.dataPos + ebmlHdr.size;
    var segHdr = await readHeaderAt(segPos);
    if (!segHdr || segHdr.id !== 0x18538067) return null;
    var segEnd = segHdr.size < 0 ? file.size : Math.min(file.size, segHdr.dataPos + segHdr.size);

    var timestampScale = 1000000;
    var infoDuration = 0;
    var audioTracks = [];
    var chosenTrack = null;

    var pktCap = 2048;
    var pktOffsets = new Float64Array(pktCap);
    var pktSizes = new Uint32Array(pktCap);
    var pktTimes = new Float64Array(pktCap);
    var pktCount = 0;

    function pushPacket(off, sz, timeSec) {
      if (pktCount >= pktOffsets.length) {
        var nOff = new Float64Array(pktOffsets.length * 2);
        var nSz = new Uint32Array(pktSizes.length * 2);
        var nTm = new Float64Array(pktTimes.length * 2);
        nOff.set(pktOffsets); nSz.set(pktSizes); nTm.set(pktTimes);
        pktOffsets = nOff; pktSizes = nSz; pktTimes = nTm;
      }
      pktOffsets[pktCount] = off;
      pktSizes[pktCount] = sz;
      pktTimes[pktCount] = timeSec;
      pktCount++;
    }

    function selectAudioTrack() {
      if (chosenTrack) return chosenTrack;
      for (var i = 0; i < audioTracks.length; i++) {
        if (mkvCodecCategory(audioTracks[i].codecId)) {
          chosenTrack = audioTracks[i];
          return chosenTrack;
        }
      }
      return null;
    }

    function parseInfoBlock(u) {
      parseEbmlChildren(u, 0, u.length, function (id, s, e) {
        if (id === 0x2AD7B1) timestampScale = readUintBE(u, s, e - s) || 1000000;
        else if (id === 0x4489) infoDuration = readFloatBE(u, s, e - s);
      });
    }

    function parseTracksBlock(u) {
      parseEbmlChildren(u, 0, u.length, function (id, s, e) {
        if (id !== 0xAE) return;
        var t = { num: 0, type: 0, codecId: "", codecPrivate: null, codecDelayNs: 0, sampleRate: 48000, channels: 2, bitDepth: 16 };
        parseEbmlChildren(u, s, e, function (tid, ts, te) {
          if (tid === 0xD7) t.num = readUintBE(u, ts, te - ts);
          else if (tid === 0x83) t.type = readUintBE(u, ts, te - ts);
          else if (tid === 0x86) t.codecId = readAscii(u, ts, te - ts);
          else if (tid === 0x63A2) t.codecPrivate = u.slice(ts, te);
          else if (tid === 0x56AA) t.codecDelayNs = readUintBE(u, ts, te - ts);
          else if (tid === 0xE1) {
            parseEbmlChildren(u, ts, te, function (aid, as, ae) {
              if (aid === 0xB5) t.sampleRate = readFloatBE(u, as, ae - as) || t.sampleRate;
              else if (aid === 0x9F) t.channels = readUintBE(u, as, ae - as) || t.channels;
              else if (aid === 0x6264) t.bitDepth = readUintBE(u, as, ae - as) || t.bitDepth;
            });
          }
        });
        if (t.type === 2 && t.num > 0) audioTracks.push(t);
      });
      selectAudioTrack();
    }

    async function indexBlock(blockFilePos, blockSize, clusterTs) {
      if (!chosenTrack || blockSize < 5) return;
      await ensure(blockFilePos, Math.min(blockSize, 64));
      var rel = blockFilePos - bufPos;
      var tr = readVint(buf, rel, false);
      if (!tr || tr.val !== chosenTrack.num) return; /* Skip video / other tracks immediately! */
      var p = rel + tr.len;
      if (p + 3 > buf.length) return;
      var relTs = (buf[p] << 8) | buf[p + 1];
      if (relTs & 0x8000) relTs -= 65536;
      var flags = buf[p + 2];
      var lacing = (flags >> 1) & 3;
      var payloadRel = p + 3;
      var payloadFilePos = blockFilePos + (payloadRel - rel);
      var payloadSize = blockSize - (payloadRel - rel);
      var timeSec = Math.max(0, ((clusterTs + relTs) * timestampScale) / 1e9);

      if (lacing === 0) {
        if (payloadSize > 0) pushPacket(payloadFilePos, payloadSize, timeSec);
        return;
      }
      /* Parse Xiph (1), Fixed-size (2), or EBML (3) lacing */
      await ensure(payloadFilePos, Math.min(payloadSize, 512));
      var lr = payloadFilePos - bufPos;
      var numFrames = buf[lr] + 1;
      var lp = lr + 1;
      var frameLens = [];
      if (lacing === 2) {
        var rem = payloadSize - 1;
        var each = Math.floor(rem / numFrames);
        for (var fi = 0; fi < numFrames; fi++) frameLens.push(each);
      } else if (lacing === 1) {
        var used = 0;
        for (var xi = 0; xi < numFrames - 1; xi++) {
          var fl = 0;
          while (lp < buf.length && buf[lp] === 255) { fl += 255; lp++; }
          if (lp < buf.length) { fl += buf[lp++]; }
          frameLens.push(fl); used += fl;
        }
        frameLens.push(Math.max(0, payloadSize - (lp - lr) - used));
      } else if (lacing === 3) {
        var v0 = readVint(buf, lp, false);
        if (!v0) return;
        lp += v0.len;
        var prev = v0.val, sum = prev;
        frameLens.push(prev);
        for (var ei = 1; ei < numFrames - 1; ei++) {
          var dv = readVint(buf, lp, false);
          if (!dv) break;
          lp += dv.len;
          var bias = Math.pow(2, dv.len * 7 - 1) - 1;
          var cur = prev + (dv.val - bias);
          frameLens.push(cur);
          prev = cur; sum += cur;
        }
        frameLens.push(Math.max(0, payloadSize - (lp - lr) - sum));
      }
      var curOff = payloadFilePos + (lp - lr);
      for (var k = 0; k < frameLens.length; k++) {
        if (frameLens[k] > 0) pushPacket(curOff, frameLens[k], timeSec);
        curOff += frameLens[k];
      }
    }

    /* Walk Segment top-level elements */
    var pos = segHdr.dataPos;
    var guard = 0;
    while (pos < segEnd && guard++ < 200000) {
      var h = await readHeaderAt(pos);
      if (!h) break;
      var elemEnd = h.size < 0 ? segEnd : Math.min(segEnd, h.dataPos + h.size);
      if (h.id === 0x1549A966 && h.size > 0 && h.size < 4 * 1024 * 1024) {
        parseInfoBlock(await readSlice(file, h.dataPos, elemEnd));
      } else if (h.id === 0x1654AE6B && h.size > 0 && h.size < 4 * 1024 * 1024) {
        parseTracksBlock(await readSlice(file, h.dataPos, elemEnd));
      } else if (h.id === 0x1F43B675) {
        /* Cluster */
        if (!chosenTrack && audioTracks.length) selectAudioTrack();
        var clusterTs = 0;
        var cp = h.dataPos;
        var cGuard = 0;
        while (cp < elemEnd && cGuard++ < 200000) {
          var ch = await readHeaderAt(cp);
          if (!ch) break;
          /* Handle unknown-size Cluster ending when next top-level element starts */
          if (h.size < 0 && (ch.id === 0x1F43B675 || ch.id === 0x1C53BB6B || ch.id === 0x1254C367 || ch.id === 0x1654AE6B || ch.id === 0x1549A966)) {
            elemEnd = cp;
            break;
          }
          var cEnd = ch.size < 0 ? elemEnd : Math.min(elemEnd, ch.dataPos + ch.size);
          if (ch.id === 0xE7 && ch.size > 0 && ch.size <= 8) {
            await ensure(ch.dataPos, ch.size);
            clusterTs = readUintBE(buf, ch.dataPos - bufPos, ch.size);
          } else if (ch.id === 0xA3 && ch.size > 0) {
            await indexBlock(ch.dataPos, ch.size, clusterTs);
          } else if (ch.id === 0xA0 && ch.size > 0) {
            var bp = ch.dataPos;
            while (bp < cEnd) {
              var bh = await readHeaderAt(bp);
              if (!bh || bh.size < 0) break;
              var bEnd = Math.min(cEnd, bh.dataPos + bh.size);
              if (bh.id === 0xA1) await indexBlock(bh.dataPos, bh.size, clusterTs);
              if (bEnd <= bp) break;
              bp = bEnd;
            }
          }
          if (cEnd <= cp) break;
          cp = cEnd;
        }
      }
      if (elemEnd <= pos) break;
      pos = elemEnd;
    }

    if (!audioTracks.length) {
      var noAudioErr = new Error("Berkas MKV/WebM ini tidak memiliki trek audio.");
      noAudioErr.noaudio = true;
      throw noAudioErr;
    }
    if (!chosenTrack) {
      var names = audioTracks.map(function (t) { return t.codecId || "tidak dikenal"; }).join(", ");
      var unsupErr = new Error("Trek audio di dalam MKV/WebM memakai codec " + names + " yang tidak didukung browser. Gunakan audio AAC, MP3, Opus, Vorbis, FLAC, atau PCM.");
      unsupErr.noaudio = true;
      throw unsupErr;
    }
    if (pktCount < 1) {
      var emptyErr = new Error("Tidak ada paket audio yang terbaca dari berkas MKV/WebM ini.");
      emptyErr.noaudio = true;
      throw emptyErr;
    }

    var cat = mkvCodecCategory(chosenTrack.codecId);
    var lastTime = pktTimes[pktCount - 1];
    var estDurSec = infoDuration > 0 ? Math.max((infoDuration * timestampScale) / 1e9, lastTime) : (lastTime + 0.05);
    var totalOutSamples = Math.max(0, Math.floor(estDurSec * SR_OUT));
    var aacParams = cat === "aac" ? parseAacParams(chosenTrack) : null;
    var decodeFn = opts && opts.decodeTo44100;
    var resampleFn = opts && opts.resample;
    var trackSr = Math.round(aacParams ? aacParams.sr : (chosenTrack.sampleRate || 48000));

    function findPacketIndex(targetSec) {
      var lo = 0, hi = pktCount - 1;
      while (lo < hi) {
        var mid = (lo + hi) >> 1;
        if (pktTimes[mid] < targetSec) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }

    return {
      format: /\.webm$/i.test(file.name || "") ? "WebM" : "MKV",
      codec: chosenTrack.codecId,
      sampleRate: trackSr,
      samples: totalOutSamples,
      resampled: trackSr !== SR_OUT,
      note: ((/\.webm$/i.test(file.name || "") ? "WebM" : "MKV") + " (" + chosenTrack.codecId + ", " + trackSr + " Hz, " + pktCount + " paket audio, streaming lokal)."),
      extractPlayableAudio: async function (muxM4A) {
        if (cat !== "aac" && cat !== "mp3") return null;
        if (cat === "aac" && typeof muxM4A !== "function") return null;
        var frames = [];
        var totalBytes = 0;
        var MAX_EXTRACT_BYTES = 128 * 1024 * 1024;
        for (var i = 0; i < pktCount; i++) {
          totalBytes += pktSizes[i];
          if (totalBytes > MAX_EXTRACT_BYTES) return null;
        }
        /* Coalesce nearby slices to keep File.slice() overhead tiny even on 33,000+ packets */
        var idx = 0;
        var WIN = 1024 * 1024;
        while (idx < pktCount) {
          var startOff = pktOffsets[idx];
          var endOff = startOff + pktSizes[idx];
          var j = idx + 1;
          while (j < pktCount) {
            var nextEnd = pktOffsets[j] + pktSizes[j];
            if (pktOffsets[j] < startOff || nextEnd - startOff > WIN) break;
            endOff = Math.max(endOff, nextEnd);
            j++;
          }
          var block = await readSlice(file, startOff, endOff);
          for (var k = idx; k < j; k++) {
            var rel = pktOffsets[k] - startOff;
            frames.push(block.slice(rel, rel + pktSizes[k]));
          }
          idx = j;
        }
        if (!frames.length) return null;
        if (cat === "mp3") return new Blob(frames, { type: "audio/mpeg" });
        var asc;
        if (chosenTrack.codecPrivate && chosenTrack.codecPrivate.length >= 2) {
          asc = chosenTrack.codecPrivate;
        } else {
          var v = ((aacParams.profile & 31) << 11) | ((aacParams.srIdx & 15) << 7) | ((aacParams.ch & 15) << 3);
          asc = new Uint8Array([(v >> 8) & 255, v & 255]);
        }
        return muxM4A(frames, asc, trackSr, { priming: 0 });
      },
      read: async function (from, len) {
        var outL = new Float32Array(len), outR = new Float32Array(len);
        var t0 = from / SR_OUT;
        var t1 = (from + len) / SR_OUT;
        var padBefore = cat === "pcm-le" || cat === "pcm-be" || cat === "pcm-f32" ? 0.05 : 0.35;
        var padAfter = cat === "pcm-le" || cat === "pcm-be" || cat === "pcm-f32" ? 0.05 : 0.35;
        var p0 = Math.max(0, findPacketIndex(Math.max(0, t0 - padBefore)) - 2);
        var p1 = Math.min(pktCount, findPacketIndex(t1 + padAfter) + 4);
        if (p1 <= p0) return { l: outL, r: outR };

        var decL, decR, decSr = SR_OUT;
        var winStartSec = pktTimes[p0];

        async function readPacketsCoalesced(startIdx, endIdx) {
          var MAX_SPAN = 4 * 1024 * 1024;
          var pkts = new Array(endIdx - startIdx);
          var ci = startIdx;
          while (ci < endIdx) {
            var gStart = pktOffsets[ci];
            var gEnd = gStart + pktSizes[ci];
            var cj = ci + 1;
            while (cj < endIdx) {
              var off = pktOffsets[cj];
              var end = off + pktSizes[cj];
              if (off >= gStart && end - gStart <= MAX_SPAN) {
                if (end > gEnd) gEnd = end;
                cj++;
              } else {
                break;
              }
            }
            var spanBuf = await readSlice(file, gStart, gEnd);
            for (var ck = ci; ck < cj; ck++) {
              var rel = pktOffsets[ck] - gStart;
              pkts[ck - startIdx] = spanBuf.slice(rel, rel + pktSizes[ck]);
            }
            spanBuf = null;
            ci = cj;
          }
          return pkts;
        }

        var rawPackets = await readPacketsCoalesced(p0, p1);

        if (cat === "pcm-le" || cat === "pcm-be" || cat === "pcm-f32") {
          var totalB = 0;
          for (var pi = 0; pi < rawPackets.length; pi++) totalB += rawPackets[pi].length;
          var pcmBuf = new Uint8Array(totalB), po = 0;
          for (var pj = 0; pj < rawPackets.length; pj++) {
            var seg = rawPackets[pj];
            pcmBuf.set(seg, po); po += seg.length;
          }
          var pDec = decodePcmBytes(pcmBuf, chosenTrack.channels || 2, chosenTrack.bitDepth || 16, cat === "pcm-f32", cat !== "pcm-be");
          var pRs = resampleStereo(pDec.l, pDec.r, trackSr, SR_OUT, resampleFn);
          decL = pRs.l; decR = pRs.r;
        } else if (cat === "aac" || cat === "mp3") {
          var parts = [], tot = 0;
          for (var ai = 0; ai < rawPackets.length; ai++) {
            var rawPkt = rawPackets[ai];
            if (cat === "aac") {
              var ah = makeAdtsHeader(aacParams, rawPkt.length);
              parts.push(ah, rawPkt);
              tot += ah.length + rawPkt.length;
            } else {
              parts.push(rawPkt);
              tot += rawPkt.length;
            }
          }
          var joined = new Uint8Array(tot), jo = 0;
          for (var aj = 0; aj < parts.length; aj++) { joined.set(parts[aj], jo); jo += parts[aj].length; }
          var audio = await decodeFn(joined.buffer);
          decL = audio.getChannelData(0);
          decR = audio.numberOfChannels > 1 ? audio.getChannelData(1) : decL;
        } else {
          /* Opus / Vorbis / FLAC via WebCodecs AudioDecoder */
          var wcPkts = [];
          for (var wi = 0; wi < rawPackets.length; wi++) {
            wcPkts.push({
              timeSec: pktTimes[p0 + wi],
              bytes: rawPackets[wi]
            });
          }
          var wc = await decodeWithWebCodecs(cat, chosenTrack, wcPkts);
          if (!wc) {
            throw new Error("Browser ini belum mendukung dekoder WebCodecs untuk codec " + chosenTrack.codecId + " di dalam MKV/WebM. Coba Chrome/Edge terbaru atau ubah audio ke AAC/MP3.");
          }
          var wRs = resampleStereo(wc.l, wc.r, wc.sampleRate, SR_OUT, resampleFn);
          decL = wRs.l; decR = wRs.r;
        }

        var decStartSample = Math.round(winStartSec * SR_OUT);
        var srcAt = from - decStartSample;
        var dstAt = 0, n = len;
        if (srcAt < 0) { n += srcAt; dstAt -= srcAt; srcAt = 0; }
        n = Math.min(n, decL.length - srcAt, len - dstAt);
        if (n > 0) {
          outL.set(decL.subarray(srcAt, srcAt + n), dstAt);
          outR.set(decR.subarray(srcAt, srcAt + n), dstAt);
        }
        return { l: outL, r: outR };
      },
      release: function () { pktOffsets = null; pktSizes = null; pktTimes = null; }
    };
  }

  async function openStreaming(file, opts) {
    var r = await openWav(file, opts);
    if (r) return r;
    r = await openAiff(file, opts);
    if (r) return r;
    r = await openMkv(file, opts);
    if (r) return r;
    r = await openMp3(file, opts);
    if (r) return r;
    return null;
  }

  var api = {
    openWav: openWav,
    openAiff: openAiff,
    openMp3: openMp3,
    openMkv: openMkv,
    openStreaming: openStreaming
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MRMediaDemux = api;
})(typeof self !== "undefined" ? self : this);
