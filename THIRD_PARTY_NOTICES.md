# Third-Party Notices & Model Provenance — Music Remover

Music Remover bundles and loads third-party open-source software libraries, variable fonts, and ONNX neural audio separation models. Every component listed below remains subject to its respective upstream copyright notice and license terms.

---

## 1. Bundled Runtime & Encoding Libraries

### 1.1 ONNX Runtime Web (`v1.22.0`)
- **Bundled Files:**
  - `ort/ort.wasm.min.js`
  - `ort/ort.webgpu.min.js`
  - `ort/ort-wasm-simd-threaded.mjs`
  - `ort/ort-wasm-simd-threaded.wasm`
  - `ort/ort-wasm-simd-threaded.jsep.mjs`
  - `ort/ort-wasm-simd-threaded.jsep.wasm`
- **Copyright:** Copyright (c) Microsoft Corporation. All rights reserved.
- **Upstream Repository:** `https://github.com/microsoft/onnxruntime` (`v1.22.0`)
- **License:** MIT License (`SPDX-License-Identifier: MIT`) — see Section 4.1 below.

### 1.2 lamejs (`lib/lame.min.js`)
- **Bundled File:** `lib/lame.min.js`
- **Origin:** JavaScript port of the LAME MP3 encoder / Jump3r (`zhuker/lamejs`), used strictly inside the isolated `encoder.js` Web Worker for client-side MP3 export.
- **Upstream Source Repository:** `https://github.com/zhuker/lamejs` (derived from LAME, `https://lame.sourceforge.io/`, and Jump3r, `https://github.com/nwaldispuehl/jump3r`).
- **License:** GNU Lesser General Public License v3.0 (`SPDX-License-Identifier: LGPL-3.0-only` / `LGPL-3.0-or-later`) — see Section 4.3 below.
- **Corresponding Source & Relinking Notice:** Because `lib/lame.min.js` is distributed in minified form with comments stripped, the complete unminified corresponding source code is available at `https://github.com/zhuker/lamejs`. Users may replace `lib/lame.min.js` with any API-compatible build exporting `lamejs.Mp3Encoder` without modifying the rest of Music Remover.

---

## 2. Bundled Self-Hosted Fonts

All font binaries are served locally from `fonts/` with zero external font CDN requests and are licensed under the **SIL Open Font License, Version 1.1** (`SPDX-License-Identifier: OFL-1.1`) — see Section 4.2 below.

| Bundled File | Family & Embedded Version | Embedded Copyright Notice | Upstream Repository |
| :--- | :--- | :--- | :--- |
| `fonts/outfit-latin-wght-normal.woff2` | Outfit `v1.100` | Copyright 2021 The Outfit Project Authors | `https://github.com/Outfitio/Outfit-Fonts` |
| `fonts/fraunces-latin-wght-normal.woff2` | Fraunces `v1.000` | Copyright 2020 The Fraunces Project Authors | `https://github.com/undercasetype/Fraunces` |
| `fonts/jetbrains-mono-latin-wght-normal.woff2` | JetBrains Mono `v2.211` | Copyright 2020 The JetBrains Mono Project Authors | `https://github.com/JetBrains/JetBrainsMono` |

---

## 3. Bundled & On-Demand AI Vocal Separation Models

Model integrity (exact byte size and SHA-256 digest) is enforced in `models-config.js` and verified via `crypto.subtle.digest("SHA-256", ...)` before caching in `mr-models-v1` or loading into ONNX Runtime.

### 3.1 Bundled FP16 ONNX Models (`models/`)
These three FP16-weight ONNX models are quantized derivatives of Ultimate Vocal Remover (`UVR5`) MDX-Net checkpoints:

| Model ID | Bundled File(s) | Exact Size (Bytes) | SHA-256 | Upstream Origin & License |
| :--- | :--- | ---: | :--- | :--- |
| `u9482_16` | `models/UVR_MDXNET_9482.fp16.onnx` | `14,871,124` | `9589279000cfd99067dfe5e66057156f64201899306d89d866c9538735d50be0` | Ultimate Vocal Remover (`Anjok07/ultimatevocalremovergui`, MIT) |
| `u9703_16` | `models/UVR_MDXNET_1_9703.fp16.onnx` | `14,871,124` | `21170482d5553916d6e409b46ef5d350fe98c390708f11c33ae6543f39f84e0a` | Ultimate Vocal Remover (`Anjok07/ultimatevocalremovergui`, MIT) |
| `kim16` | `models/Kim_Vocal_2.fp16.onnx.part1` + `part2` | `33,398,584` | `4751039bb3c9424aab3405f9a4b67571823ed652eba76246c618343c162e82bb` | Kimberley Jensen / UVR5 (`Anjok07/ultimatevocalremovergui`, MIT) |

### 3.2 On-Demand Remote ONNX Models (Commit-Pinned HuggingFace URLs)
These models are **not** stored in this Git repository; the browser downloads them directly from immutable 40-character HuggingFace commit URLs on demand (`credentials: "omit"`, `referrerPolicy: "no-referrer"`):

| Model ID | File(s) | HuggingFace Repo & Pinned Commit | Upstream Origin & License Notes |
| :--- | :--- | :--- | :--- |
| `sp32` | `vocals.onnx`, `accompaniment.onnx` | `csukuangfj/sherpa-onnx-spleeter-2stems` @ `7001ba316a615cacddb3f9ef3ec416661a277e26` | ONNX export via `k2-fsa/sherpa-onnx` (Apache-2.0) of Deezer Spleeter 2-stems (`deezer/spleeter`, MIT). HF mirror card omits explicit tag; upstream Deezer Spleeter is MIT. |
| `sp16` | `vocals.fp16.onnx`, `accompaniment.fp16.onnx` | `csukuangfj/sherpa-onnx-spleeter-2stems-fp16` @ `93ba771920ade509f8cbd6825b1a90856c797e08` | FP16 ONNX export via `k2-fsa/sherpa-onnx` (Apache-2.0) of Deezer Spleeter 2-stems (`deezer/spleeter`, MIT). |
| `u9482` | `UVR_MDXNET_9482.onnx` | `seanghay/uvr_models` @ `6f4fc0cfb0717c9033ffed12471a53008f145b20` | UVR5 MDX-Net (`Anjok07/ultimatevocalremovergui`, MIT). HF mirror card omits explicit tag. |
| `kim` | `Kim_Vocal_2.onnx` | `Blane187/all_public_uvr_models` @ `fddec39677560e41e3194f24a9e4c4cd32ef0e83` | UVR5 Kim Vocal 2 (`license: mit` on HuggingFace model card; `Anjok07/ultimatevocalremovergui`, MIT). |

---

## 4. License Texts

### 4.1 MIT License (ONNX Runtime Web, Deezer Spleeter, UVR5 MDX-Net)
- Canonical text: `https://opensource.org/license/mit`
- Applies to `ort/*` (`Copyright (c) Microsoft Corporation`) and upstream MIT-licensed model releases.

```text
MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### 4.2 SIL Open Font License, Version 1.1 (Outfit, Fraunces, JetBrains Mono)
- Canonical text: `https://openfontlicense.org/open-font-license-official-text/`
- Applies to `fonts/outfit-latin-wght-normal.woff2`, `fonts/fraunces-latin-wght-normal.woff2`, and `fonts/jetbrains-mono-latin-wght-normal.woff2`.

```text
Copyright 2021 The Outfit Project Authors (https://github.com/Outfitio/Outfit-Fonts)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded, 
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

### 4.3 GNU Lesser General Public License, Version 3.0 (`lib/lame.min.js`)
- Canonical text: `https://www.gnu.org/licenses/lgpl-3.0.txt` (incorporating GNU GPL v3.0 at `https://www.gnu.org/licenses/gpl-3.0.txt`)
- Full official LGPL v3.0 text is included below:

```text
GNU LESSER GENERAL PUBLIC LICENSE
                       Version 3, 29 June 2007

 Copyright (C) 2007 Free Software Foundation, Inc. <https://fsf.org/>
 Everyone is permitted to copy and distribute verbatim copies
 of this license document, but changing it is not allowed.


  This version of the GNU Lesser General Public License incorporates
the terms and conditions of version 3 of the GNU General Public
License, supplemented by the additional permissions listed below.

  0. Additional Definitions.

  As used herein, "this License" refers to version 3 of the GNU Lesser
General Public License, and the "GNU GPL" refers to version 3 of the GNU
General Public License.

  "The Library" refers to a covered work governed by this License,
other than an Application or a Combined Work as defined below.

  An "Application" is any work that makes use of an interface provided
by the Library, but which is not otherwise based on the Library.
Defining a subclass of a class defined by the Library is deemed a mode
of using an interface provided by the Library.

  A "Combined Work" is a work produced by combining or linking an
Application with the Library.  The particular version of the Library
with which the Combined Work was made is also called the "Linked
Version".

  The "Minimal Corresponding Source" for a Combined Work means the
Corresponding Source for the Combined Work, excluding any source code
for portions of the Combined Work that, considered in isolation, are
based on the Application, and not on the Linked Version.

  The "Corresponding Application Code" for a Combined Work means the
object code and/or source code for the Application, including any data
and utility programs needed for reproducing the Combined Work from the
Application, but excluding the System Libraries of the Combined Work.

  1. Exception to Section 3 of the GNU GPL.

  You may convey a covered work under sections 3 and 4 of this License
without being bound by section 3 of the GNU GPL.

  2. Conveying Modified Versions.

  If you modify a copy of the Library, and, in your modifications, a
facility refers to a function or data to be supplied by an Application
that uses the facility (other than as an argument passed when the
facility is invoked), then you may convey a copy of the modified
version:

   a) under this License, provided that you make a good faith effort to
   ensure that, in the event an Application does not supply the
   function or data, the facility still operates, and performs
   whatever part of its purpose remains meaningful, or

   b) under the GNU GPL, with none of the additional permissions of
   this License applicable to that copy.

  3. Object Code Incorporating Material from Library Header Files.

  The object code form of an Application may incorporate material from
a header file that is part of the Library.  You may convey such object
code under terms of your choice, provided that, if the incorporated
material is not limited to numerical parameters, data structure
layouts and accessors, or small macros, inline functions and templates
(ten or fewer lines in length), you do both of the following:

   a) Give prominent notice with each copy of the object code that the
   Library is used in it and that the Library and its use are
   covered by this License.

   b) Accompany the object code with a copy of the GNU GPL and this license
   document.

  4. Combined Works.

  You may convey a Combined Work under terms of your choice that,
taken together, effectively do not restrict modification of the
portions of the Library contained in the Combined Work and reverse
engineering for debugging such modifications, if you also do each of
the following:

   a) Give prominent notice with each copy of the Combined Work that
   the Library is used in it and that the Library and its use are
   covered by this License.

   b) Accompany the Combined Work with a copy of the GNU GPL and this license
   document.

   c) For a Combined Work that displays copyright notices during
   execution, include the copyright notice for the Library among
   these notices, as well as a reference directing the user to the
   copies of the GNU GPL and this license document.

   d) Do one of the following:

       0) Convey the Minimal Corresponding Source under the terms of this
       License, and the Corresponding Application Code in a form
       suitable for, and under terms that permit, the user to
       recombine or relink the Application with a modified version of
       the Linked Version to produce a modified Combined Work, in the
       manner specified by section 6 of the GNU GPL for conveying
       Corresponding Source.

       1) Use a suitable shared library mechanism for linking with the
       Library.  A suitable mechanism is one that (a) uses at run time
       a copy of the Library already present on the user's computer
       system, and (b) will operate properly with a modified version
       of the Library that is interface-compatible with the Linked
       Version.

   e) Provide Installation Information, but only if you would otherwise
   be required to provide such information under section 6 of the
   GNU GPL, and only to the extent that such information is
   necessary to install and execute a modified version of the
   Combined Work produced by recombining or relinking the
   Application with a modified version of the Linked Version. (If
   you use option 4d0, the Installation Information must accompany
   the Minimal Corresponding Source and Corresponding Application
   Code. If you use option 4d1, you must provide the Installation
   Information in the manner specified by section 6 of the GNU GPL
   for conveying Corresponding Source.)

  5. Combined Libraries.

  You may place library facilities that are a work based on the
Library side by side in a single library together with other library
facilities that are not Applications and are not covered by this
License, and convey such a combined library under terms of your
choice, if you do both of the following:

   a) Accompany the combined library with a copy of the same work based
   on the Library, uncombined with any other library facilities,
   conveyed under the terms of this License.

   b) Give prominent notice with the combined library that part of it
   is a work based on the Library, and explaining where to find the
   accompanying uncombined form of the same work.

  6. Revised Versions of the GNU Lesser General Public License.

  The Free Software Foundation may publish revised and/or new versions
of the GNU Lesser General Public License from time to time. Such new
versions will be similar in spirit to the present version, but may
differ in detail to address new problems or concerns.

  Each version is given a distinguishing version number. If the
Library as you received it specifies that a certain numbered version
of the GNU Lesser General Public License "or any later version"
applies to it, you have the option of following the terms and
conditions either of that published version or of any later version
published by the Free Software Foundation. If the Library as you
received it does not specify a version number of the GNU Lesser
General Public License, you may choose any version of the GNU Lesser
General Public License ever published by the Free Software Foundation.

  If the Library as you received it specifies that a proxy can decide
whether future versions of the GNU Lesser General Public License shall
apply, that proxy's public statement of acceptance of any version is
permanent authorization for you to choose that version for the
Library.
```
