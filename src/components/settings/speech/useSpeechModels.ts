import { useEffect, useState } from "react";
import type { SttModelInfo } from "../../../lib/stt";
import type { SpeechToTextModelId } from "../../../lib/settings";
import { sttApi } from "../../../lib/sttCommands";
import { errorMessage } from "../../../lib/errors";

export type SpeechModelsState = {
  models: SttModelInfo[];
  installing: SpeechToTextModelId | null;
  progress: { downloaded: number; total: number } | null;
  error: string;
  setError: (error: string) => void;
  refresh: () => Promise<void>;
  install: (id: SpeechToTextModelId) => Promise<void>;
  remove: (id: SpeechToTextModelId) => Promise<void>;
};

export function useSpeechModels(): SpeechModelsState {
  const [models, setModels] = useState<SttModelInfo[]>([]);
  const [installing, setInstalling] = useState<SpeechToTextModelId | null>(null);
  const [progress, setProgress] = useState<{ downloaded: number; total: number } | null>(null);
  const [error, setError] = useState("");

  const refresh = () => Promise.all([sttApi.models(), sttApi.status()])
    .then(([nextModels, status]) => {
      setModels(nextModels);
      setInstalling(status.installing);
    })
    .catch(() => undefined);

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (!installing || progress) return;
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => window.clearInterval(timer);
  }, [installing, progress]);

  const install = async (id: SpeechToTextModelId) => {
    setError("");
    setInstalling(id);
    setProgress({ downloaded: 0, total: models.find((model) => model.id === id)?.size ?? 0 });
    try {
      await sttApi.install(id, (event) => {
        if (event.kind === "progress") setProgress({ downloaded: event.downloaded, total: event.total });
      });
    } catch (installError) {
      setError(`Couldn't download the model. Check your connection and try again. ${errorMessage(installError)}`);
    } finally {
      setInstalling(null);
      setProgress(null);
      await refresh();
    }
  };

  const remove = async (id: SpeechToTextModelId) => {
    setError("");
    try {
      await sttApi.remove(id);
    } catch (removeError) {
      setError(errorMessage(removeError));
    }
    await refresh();
  };

  return { models, installing, progress, error, setError, refresh, install, remove };
}
