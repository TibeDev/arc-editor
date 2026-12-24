import { useEffect, useEffectEvent, useState } from "react";

export type AsyncState<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: T }
  | { status: "error"; error: string };

export type AsyncResourceResult<T> = {
  state: AsyncState<T>;
  retry: () => void;
};

export function useAsyncResource<T>(
  key: string | null,
  load: () => Promise<T>,
): AsyncResourceResult<T> {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; value: AsyncState<T> }>({
    key: "",
    value: { status: "idle" },
  });
  const runLoad = useEffectEvent(load);
  const requestKey = key === null ? null : `${key}:${attempt}`;
  useEffect(() => {
    if (requestKey === null) return;
    let active = true;
    runLoad()
      .then((data) => {
        if (active)
          setResult({ key: requestKey, value: { status: "success", data } });
      })
      .catch((error: unknown) => {
        if (active)
          setResult({
            key: requestKey,
            value: { status: "error", error: String(error) },
          });
      });
    return () => {
      active = false;
    };
  }, [requestKey]);
  const retry = () => setAttempt((value) => value + 1);
  if (requestKey === null) return { state: { status: "idle" }, retry };
  if (result.key === requestKey) return { state: result.value, retry };
  return { state: { status: "loading" }, retry };
}
