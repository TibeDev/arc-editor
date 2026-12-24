import { useEffect, useEffectEvent, useRef } from "react";
import type { RefObject } from "react";
import type { SpeechToTextAdapter } from "../../../../../lib/stt";
import { spacedDictation, useSpeechToText } from "../../../../../lib/stt";
import { matchesShortcut, releasesShortcut } from "../../../../../lib/shortcuts";
import { selectRange } from "./agentComposerDom";

export function useComposerDictation({
  adapter,
  editorRef,
  syncValue,
  getRange,
  shortcutEnabled,
}: {
  adapter: SpeechToTextAdapter | undefined;
  editorRef: RefObject<HTMLDivElement | null>;
  syncValue: () => void;
  getRange: () => Range | null;
  shortcutEnabled: boolean;
}) {
  const dictationRangeRef = useRef<Range | null>(null);

  const insertDictation = (text: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    let range = dictationRangeRef.current;
    if (!range || !editor.contains(range.startContainer)) {
      range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
    }
    const before = document.createRange();
    before.selectNodeContents(editor);
    before.setEnd(range.startContainer, range.startOffset);
    const chunk = spacedDictation(text, before.toString());
    if (!chunk) return;
    const node = document.createTextNode(chunk);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    dictationRangeRef.current = range;
    if (document.activeElement === editor) selectRange(range);
    syncValue();
  };

  const speech = useSpeechToText(adapter, insertDictation);
  const dictating =
    speech.state.phase === "starting" || speech.state.phase === "recording";
  const dictationActive = speech.state.phase !== "idle";
  const pushToTalk = adapter?.activation === "push-to-talk";
  const startDictation = () => {
    dictationRangeRef.current = getRange()?.cloneRange() ?? null;
    void speech.start();
  };
  const shortcut = adapter?.shortcut ?? "";
  const onShortcutKeyDown = useEffectEvent(
    (event: KeyboardEvent, held: { value: boolean }) => {
      if (!matchesShortcut(event, shortcut)) return;
      event.preventDefault();
      if (event.repeat) return;
      if (pushToTalk) {
        if (held.value || dictating) return;
        held.value = true;
        startDictation();
      } else if (dictating) {
        void speech.stop();
      } else if (speech.state.phase === "idle") {
        startDictation();
      }
    },
  );
  const onShortcutKeyUp = useEffectEvent(
    (event: KeyboardEvent, held: { value: boolean }) => {
      if (held.value && releasesShortcut(event, shortcut)) {
        held.value = false;
        void speech.stop();
      }
    },
  );
  const releaseShortcut = useEffectEvent((held: { value: boolean }) => {
    if (!held.value) return;
    held.value = false;
    void speech.stop();
  });

  useEffect(() => {
    if (!shortcut || !shortcutEnabled) return;
    const held = { value: false };
    const onScreen = () => (editorRef.current?.getClientRects().length ?? 0) > 0;
    const onKeyDown = (event: KeyboardEvent) => {
      if (onScreen()) onShortcutKeyDown(event, held);
    };
    const release = () => releaseShortcut(held);
    const onKeyUp = (event: KeyboardEvent) => onShortcutKeyUp(event, held);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", release);
      release();
    };
  }, [shortcut, shortcutEnabled, editorRef]);

  return {
    speech,
    dictating,
    dictationActive,
    pushToTalk,
    shortcut,
    startDictation,
  };
}
