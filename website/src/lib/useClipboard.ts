import { useState, useCallback } from "react";

export function useClipboard(resetMs = 2000) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [fallbackKey, setFallbackKey] = useState<string | null>(null);

  const copy = useCallback(
    async (text: string, key = "default", selectElement?: HTMLElement | null) => {
      try {
        if (!navigator.clipboard || !navigator.clipboard.writeText) {
          throw new Error("Clipboard API unavailable");
        }
        await navigator.clipboard.writeText(text);
        setFallbackKey(null);
        setCopiedKey(key);
        window.setTimeout(() => {
          setCopiedKey((prev) => (prev === key ? null : prev));
        }, resetMs);
        return true;
      } catch {
        setCopiedKey(null);
        setFallbackKey(key);
        if (selectElement && typeof window !== "undefined") {
          const range = document.createRange();
          range.selectNodeContents(selectElement);
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
        }
        return false;
      }
    },
    [resetMs]
  );

  return { copiedKey, fallbackKey, copy };
}
