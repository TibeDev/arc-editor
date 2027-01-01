# Third-party notices

## Allo

Arc bundles Allo Variable 1.1.1 as its interface font.

- Source: <https://github.com/joshpuckett/allo>
- Project: <https://allo.joshpuckett.me>
- Asset: `src/assets/fonts/AlloVariable.woff2`
- License copy: `src/assets/fonts/OFL.txt`

Copyright 2026 Josh Puckett (https://joshpuckett.me)
Copyright (c) 2016 The Inter Project Authors (https://github.com/rsms/inter)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL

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

PERMISSION AND CONDITIONS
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

## Speech to text

Arc statically links the sherpa-onnx speech recognition runtime for local dictation in Agents.

- sherpa-onnx 2.0.3 (Rust crates `sherpa-onnx`, `sherpa-onnx-sys` and the prebuilt C libraries): Apache-2.0. Source: <https://github.com/k2-fsa/sherpa-onnx>
- Bundled inside the sherpa-onnx static libraries: ONNX Runtime (MIT), kaldi-native-fbank, kaldi-decoder, kaldi-native-io, and kaldi-hmm-gmm (Apache-2.0), OpenFst (Apache-2.0), SentencePiece (Apache-2.0), KISS FFT (BSD-3-Clause), and utf8proc (MIT).
- cpal 0.18 microphone capture: Apache-2.0. Source: <https://github.com/RustAudio/cpal>
- Symphonia 0.6.1 (crates `symphonia`, `symphonia-core`, `symphonia-common`, `symphonia-metadata`, `symphonia-codec-aac`, `symphonia-format-isomp4`) decodes AAC (m4a) clips sent by Arc Mobile for remote dictation: MPL-2.0. Source: <https://github.com/pdeljanov/Symphonia>. The unmodified source is available from that repository and from crates.io.

Speech models are not bundled. Arc downloads one only after the user agrees, from pinned Hugging Face revisions, and verifies each file's SHA-256:

- `csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17` (Zipformer Small): Apache-2.0
- `csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26` (Zipformer): Apache-2.0
- `csukuangfj/sherpa-onnx-whisper-tiny.en` (OpenAI Whisper tiny.en exported to ONNX): MIT, Copyright (c) 2022 OpenAI


## Managed external tools

Arc can download and manage these curated tools under its app data directory when the user asks. Arc does not bundle them. Each download is pinned to a release asset and verified by SHA-256 before installation; the previous Arc-managed version is kept for rollback.

- ripgrep 16.0.0: MIT. Source: <https://github.com/BurntSushi/ripgrep>
- ast-grep 0.51.4: MIT. Source: <https://github.com/ast-grep/ast-grep>
- rtk 1.4.0 (rtk-oss CLI edition): Apache-2.0. Source: <https://github.com/rtk-ai/rtk>
- Downshift 0.52.2: Apache-2.0. Source: <https://github.com/tiagovilasboas/downshift>
- Sift 0.4.0: MIT. Source: <https://github.com/ctxrs/sift>
