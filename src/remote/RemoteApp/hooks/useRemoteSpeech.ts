import { useMemo, useState } from "react";
import { browserAgentsHost } from "../../../components/agents/host";
import type { Bootstrap } from "../../session";
import {
  createRemoteSpeechAdapter,
  effectiveSpeechMode,
  readSpeechMode,
  saveSpeechMode,
} from "../../speech";
import type { RemoteSpeechMode } from "../../speech";

export function useRemoteSpeech(session: Bootstrap | null) {
  const [speechMode, setSpeechMode] = useState<RemoteSpeechMode>(readSpeechMode);
  const speech = session?.speechToText;
  const activeSpeechMode = effectiveSpeechMode(speech, speechMode);
  const changeSpeechMode = (mode: RemoteSpeechMode) => {
    setSpeechMode(mode);
    saveSpeechMode(mode);
  };
  const agentsHost = useMemo(
    () => ({
      ...browserAgentsHost,
      windowsPaths: session?.platform === "windows",
      speechToText: createRemoteSpeechAdapter(speech, activeSpeechMode),
    }),
    [session?.platform, speech, activeSpeechMode],
  );
  return { speech, activeSpeechMode, changeSpeechMode, agentsHost };
}
