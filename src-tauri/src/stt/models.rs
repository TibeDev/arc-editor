use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum SttMode {
    Live,
    AfterStop,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SttFileRole {
    Encoder,
    Decoder,
    Joiner,
    Tokens,
}

#[derive(Debug)]
pub(crate) struct SttModelFile {
    pub(crate) role: SttFileRole,
    pub(crate) name: &'static str,
    pub(crate) size: u64,
    pub(crate) sha256: &'static str,
}

#[derive(Debug)]
pub(crate) struct SttModel {
    pub(crate) id: &'static str,
    pub(crate) label: &'static str,
    pub(crate) mode: SttMode,
    pub(crate) pros: &'static str,
    pub(crate) cons: &'static str,
    pub(crate) license: &'static str,
    pub(crate) repo: &'static str,
    pub(crate) revision: &'static str,
    pub(crate) files: &'static [SttModelFile],
}

impl SttModel {
    pub(crate) fn size(&self) -> u64 {
        self.files.iter().map(|file| file.size).sum()
    }

    pub(crate) fn file_url(&self, file: &SttModelFile) -> String {
        format!(
            "https://huggingface.co/{}/resolve/{}/{}",
            self.repo, self.revision, file.name
        )
    }

    pub(crate) fn file(&self, role: SttFileRole) -> Option<&SttModelFile> {
        self.files.iter().find(|file| file.role == role)
    }
}

pub(crate) const DEFAULT_MODEL_ID: &str = "zipformer-en-live";

pub(crate) const MODELS: &[SttModel] = &[
    SttModel {
        id: "zipformer-20m-live",
        label: "Zipformer Small (live)",
        mode: SttMode::Live,
        pros: "Fastest, text appears while you speak, light on older CPUs.",
        cons: "Basic accuracy, no punctuation.",
        license: "Apache-2.0",
        repo: "csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17",
        revision: "d42f2d9f7ca24806fb667456a18a9f1b60f70d16",
        files: &[
            SttModelFile {
                role: SttFileRole::Encoder,
                name: "encoder-epoch-99-avg-1.int8.onnx",
                size: 42_845_182,
                sha256: "3810755ce7c3ab26b42a8bcf39d191308fa27fb0f53358823ba46141d03b7eb3",
            },
            SttModelFile {
                role: SttFileRole::Decoder,
                name: "decoder-epoch-99-avg-1.int8.onnx",
                size: 539_499,
                sha256: "21e2a2acd961b3ac72f55be2f10f1a285e1b0b0ba010d7c0b6eab141411b163c",
            },
            SttModelFile {
                role: SttFileRole::Joiner,
                name: "joiner-epoch-99-avg-1.int8.onnx",
                size: 259_572,
                sha256: "e085d73b593cf9b0707f370dbd656d58327d3fe36d80d849202ef81df02cb01e",
            },
            SttModelFile {
                role: SttFileRole::Tokens,
                name: "tokens.txt",
                size: 5_048,
                sha256: "49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb",
            },
        ],
    },
    SttModel {
        id: DEFAULT_MODEL_ID,
        label: "Zipformer (live)",
        mode: SttMode::Live,
        pros: "Fast, text appears while you speak, good accuracy.",
        cons: "No punctuation.",
        license: "Apache-2.0",
        repo: "csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26",
        revision: "672fbf1b30579d6585301139bb363f42a0ad4a24",
        files: &[
            SttModelFile {
                role: SttFileRole::Encoder,
                name: "encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx",
                size: 71_083_163,
                sha256: "563fde436d16cf7607cf408cd6b30909819d03162652ef389c2450ced3f45ac1",
            },
            SttModelFile {
                role: SttFileRole::Decoder,
                name: "decoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx",
                size: 1_307_236,
                sha256: "98da299f471e38bb4e1a8df579b8cc9122d6039576a77e357b3c60f17dd83b02",
            },
            SttModelFile {
                role: SttFileRole::Joiner,
                name: "joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx",
                size: 259_335,
                sha256: "d944208d660d67c8d72cd2acaeac971fa5ceb8c80e76c1968148846fedd6e297",
            },
            SttModelFile {
                role: SttFileRole::Tokens,
                name: "tokens.txt",
                size: 5_048,
                sha256: "49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb",
            },
        ],
    },
    SttModel {
        id: "whisper-tiny-en",
        label: "Whisper Tiny (after stop)",
        mode: SttMode::AfterStop,
        pros: "Best accuracy, with punctuation and capitals.",
        cons: "Text appears after you stop, larger download.",
        license: "MIT",
        repo: "csukuangfj/sherpa-onnx-whisper-tiny.en",
        revision: "d026532c022fa99fd789d6b32446a1df7b6bfc43",
        files: &[
            SttModelFile {
                role: SttFileRole::Encoder,
                name: "tiny.en-encoder.int8.onnx",
                size: 12_937_772,
                sha256: "0ce578b827c94a961aacb8fa14b02f096504b337e5c94be37c36238cbe3e8bc6",
            },
            SttModelFile {
                role: SttFileRole::Decoder,
                name: "tiny.en-decoder.int8.onnx",
                size: 89_853_865,
                sha256: "06c0e6ff6348d427e51839219d1c886c18cfdf411e629e33f5e1679bff9c1527",
            },
            SttModelFile {
                role: SttFileRole::Tokens,
                name: "tiny.en-tokens.txt",
                size: 835_554,
                sha256: "306cd27f03c1a714eca7108e03d66b7dc042abe8c258b44c199a7ed9838dd930",
            },
        ],
    },
    SttModel {
        id: "whisper-small-en",
        label: "Whisper Small (after stop)",
        mode: SttMode::AfterStop,
        pros: "Better accuracy than Tiny, with punctuation and capitals.",
        cons: "Text appears after you stop, larger download.",
        license: "MIT",
        repo: "csukuangfj/sherpa-onnx-whisper-small.en",
        revision: "d9533f69affd85061aee349af7fea5cb2996dbbe",
        files: &[
            SttModelFile {
                role: SttFileRole::Encoder,
                name: "small.en-encoder.int8.onnx",
                size: 112_442_483,
                sha256: "8bdac288f369aa94ee2194059238c465ed82ea9d47ee8fa4a8c0a891873e462f",
            },
            SttModelFile {
                role: SttFileRole::Decoder,
                name: "small.en-decoder.int8.onnx",
                size: 262_223_042,
                sha256: "710ccf890e10f3faa15f51ec346081a2723c9f3adb6e4da81c6573a5a6f877fb",
            },
            SttModelFile {
                role: SttFileRole::Tokens,
                name: "small.en-tokens.txt",
                size: 835_554,
                sha256: "306cd27f03c1a714eca7108e03d66b7dc042abe8c258b44c199a7ed9838dd930",
            },
        ],
    },
    SttModel {
        id: "whisper-medium-en",
        label: "Whisper Medium (after stop)",
        mode: SttMode::AfterStop,
        pros: "High accuracy, with punctuation and capitals.",
        cons: "Text appears after you stop, big download, slower on older CPUs.",
        license: "MIT",
        repo: "csukuangfj/sherpa-onnx-whisper-medium.en",
        revision: "251ab4521f354490e8f2c206fbd0b7f3f6b0a7ec",
        files: &[
            SttModelFile {
                role: SttFileRole::Encoder,
                name: "medium.en-encoder.int8.onnx",
                size: 374_196_283,
                sha256: "5a8e3a36619e0b67db9320eef3152db59d4b440f5ce0212d2c162a61b750bf80",
            },
            SttModelFile {
                role: SttFileRole::Decoder,
                name: "medium.en-decoder.int8.onnx",
                size: 571_055_161,
                sha256: "7303be339ed4e51f4ffb7ae84f3803b10cf8e67e1dcf8a98cb4d843f0dea0141",
            },
            SttModelFile {
                role: SttFileRole::Tokens,
                name: "medium.en-tokens.txt",
                size: 835_554,
                sha256: "306cd27f03c1a714eca7108e03d66b7dc042abe8c258b44c199a7ed9838dd930",
            },
        ],
    },
    SttModel {
        id: "whisper-large-v3",
        label: "Whisper Large v3 (after stop)",
        mode: SttMode::AfterStop,
        pros: "Best accuracy, with punctuation and capitals.",
        cons: "Text appears after you stop, very large download, needs plenty of RAM.",
        license: "MIT",
        repo: "csukuangfj/sherpa-onnx-whisper-large-v3",
        revision: "2a6507094dd6020d939d78e3f1834a1d06267fca",
        files: &[
            SttModelFile {
                role: SttFileRole::Encoder,
                name: "large-v3-encoder.int8.onnx",
                size: 766_671_985,
                sha256: "d531cf17248acc43e8c09b472a0877055e770877857a5332fc1304b36534ec85",
            },
            SttModelFile {
                role: SttFileRole::Decoder,
                name: "large-v3-decoder.int8.onnx",
                size: 1_008_265_203,
                sha256: "ebc6bfd88e162a46cb3edee8a7e727e1dcbc65cabecb19e2573695e4d495e1af",
            },
            SttModelFile {
                role: SttFileRole::Tokens,
                name: "large-v3-tokens.txt",
                size: 816_730,
                sha256: "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126",
            },
        ],
    },
];

pub(crate) fn find_model(id: &str) -> Result<&'static SttModel, String> {
    MODELS
        .iter()
        .find(|model| model.id == id)
        .ok_or_else(|| format!("Unknown speech model: {id}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stt::download::validate_file_name;
    use std::collections::HashSet;

    #[test]
    fn catalog_ids_are_unique_and_default_exists() {
        let ids: HashSet<_> = MODELS.iter().map(|model| model.id).collect();
        assert_eq!(ids.len(), MODELS.len());
        assert!(find_model(DEFAULT_MODEL_ID).is_ok());
        assert!(find_model("../escape").is_err());
    }

    #[test]
    fn catalog_files_are_pinned_and_complete() {
        for model in MODELS {
            assert_eq!(model.revision.len(), 40, "{}", model.id);
            assert!(model.revision.chars().all(|c| c.is_ascii_hexdigit()));
            for file in model.files {
                validate_file_name(file.name).unwrap();
                assert_eq!(file.sha256.len(), 64, "{}", file.name);
                assert!(file.sha256.chars().all(|c| c.is_ascii_hexdigit()));
                assert!(file.size > 0);
                assert!(model
                    .file_url(file)
                    .starts_with("https://huggingface.co/csukuangfj/"));
            }
            assert!(model.file(SttFileRole::Encoder).is_some());
            assert!(model.file(SttFileRole::Decoder).is_some());
            assert!(model.file(SttFileRole::Tokens).is_some());
            assert_eq!(
                model.file(SttFileRole::Joiner).is_some(),
                model.mode == SttMode::Live,
                "{}",
                model.id
            );
        }
    }
}
