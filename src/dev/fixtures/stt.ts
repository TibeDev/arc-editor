import type { SttModelInfo, SttStatus } from "../../lib/stt";

export const sttModels: SttModelInfo[] = [
  {
    id: "zipformer-20m-live",
    label: "Zipformer Small (live)",
    mode: "live",
    size: 43_649_301,
    pros: "Fastest, text appears while you speak, light on older CPUs.",
    cons: "Basic accuracy, no punctuation.",
    license: "Apache-2.0",
    installed: false,
  },
  {
    id: "zipformer-en-live",
    label: "Zipformer (live)",
    mode: "live",
    size: 72_654_782,
    pros: "Fast, text appears while you speak, good accuracy.",
    cons: "No punctuation.",
    license: "Apache-2.0",
    installed: true,
  },
  {
    id: "whisper-tiny-en",
    label: "Whisper Tiny (after stop)",
    mode: "afterStop",
    size: 103_627_191,
    pros: "Best accuracy, with punctuation and capitals.",
    cons: "Text appears after you stop, larger download.",
    license: "MIT",
    installed: false,
  },
];

export const sttStatus: SttStatus = {
  recording: false,
  installing: null,
  installed: ["zipformer-en-live"],
};
