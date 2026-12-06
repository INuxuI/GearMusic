import { useEffect, useRef, useState } from "react";

const AUDIO_EXTENSION = /\.(mp3|flac|m4a|aac|ogg|opus|wav|webm)$/i;

const carriesFiles = (event: DragEvent) =>
  Array.from(event.dataTransfer?.types ?? []).includes("Files");

const draggedFileCount = (event: DragEvent) =>
  Array.from(event.dataTransfer?.items ?? []).filter(
    (item) => item.kind === "file",
  ).length;

export function isAudioFile(file: File): boolean {
  return AUDIO_EXTENSION.test(file.name);
}

export function isAudioPath(path: string): boolean {
  return AUDIO_EXTENSION.test(path);
}

export function useAudioFileDrop(
  onDrop: (files: File[], paths?: string[]) => void,
) {
  const [dragging, setDragging] = useState(false);
  const [fileCount, setFileCount] = useState(0);
  const depth = useRef(0);
  const onDropRef = useRef(onDrop);

  useEffect(() => {
    onDropRef.current = onDrop;
  }, [onDrop]);

  useEffect(() => {
    // WebView2 intercepts OS drops before the DOM sees them, so Tauri exposes
    // the native paths instead. Keep the HTML5 listeners for the Electron build.
    const bridge = window.gearmusicElectron;
    if (!bridge?.onExternalFileDrop) return;
    return bridge.onExternalFileDrop((event) => {
      if (event.type === "enter") {
        const paths = event.paths ?? [];
        if (paths.length === 0) return;
        setFileCount(paths.length);
        setDragging(true);
        return;
      }
      if (event.type === "leave") {
        setDragging(false);
        return;
      }
      if (event.type === "drop") {
        const paths = event.paths ?? [];
        setDragging(false);
        setFileCount(paths.length);
        onDropRef.current([], paths);
      }
    });
  }, []);

  useEffect(() => {
    const enter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth.current += 1;
      setFileCount(draggedFileCount(event));
      setDragging(true);
    };
    const over = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const leave = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth.current = 0;
      setDragging(false);
      onDropRef.current(Array.from(event.dataTransfer?.files ?? []));
    };

    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  return { dragging, fileCount };
}
