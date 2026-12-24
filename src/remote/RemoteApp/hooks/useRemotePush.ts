import { useEffect, useState } from "react";
import { errorMessage } from "../../../lib/errors";
import { disablePush, enablePush, pushAvailability } from "../../notifications";
import type { PushAvailability } from "../../notifications";

export function useRemotePush(sessionReady: boolean) {
  const [pushState, setPushState] = useState<PushAvailability | "loading">(
    "loading",
  );
  const [pushError, setPushError] = useState("");
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (!sessionReady) return;
    void pushAvailability()
      .then(setPushState)
      .catch(() => setPushState("unsupported"));
  }, [sessionReady]);

  const changePush = async (enable: boolean) => {
    setPushBusy(true);
    setPushError("");
    try {
      if (enable) await enablePush();
      else await disablePush();
      setPushState(await pushAvailability());
    } catch (error_) {
      setPushError(errorMessage(error_));
      setPushState(await pushAvailability().catch(() => "unsupported"));
    } finally {
      setPushBusy(false);
    }
  };

  return { pushState, pushError, pushBusy, changePush };
}
