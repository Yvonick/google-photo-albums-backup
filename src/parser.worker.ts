/// <reference lib="webworker" />

import type { DriveFileMetadata } from "./lib/google-drive";
import { DriveRangeSource } from "./lib/range-source";
import { buildTakeoutManifest, type ParseProgress } from "./lib/takeout";

type StartMessage = {
  type: "start";
  accessToken: string;
  files: DriveFileMetadata[];
  readExif: boolean;
};

type CancelMessage = { type: "cancel" };

let activeController: AbortController | null = null;

self.addEventListener("message", async (event: MessageEvent<StartMessage | CancelMessage>) => {
  if (event.data.type === "cancel") {
    activeController?.abort();
    return;
  }
  if (event.data.type !== "start") return;
  const request = event.data;

  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;

  try {
    const sources = request.files.map((metadata) => ({
      metadata,
      source: new DriveRangeSource(metadata, request.accessToken),
    }));
    const manifest = await buildTakeoutManifest(sources, {
      readExif: request.readExif,
      signal: controller.signal,
      onProgress: (progress: ParseProgress) => self.postMessage({ type: "progress", progress }),
    });
    self.postMessage({ type: "complete", manifest });
  } catch (error) {
    self.postMessage({
      type: "error",
      error: error instanceof Error ? error.message : String(error),
      aborted: controller.signal.aborted,
    });
  } finally {
    if (activeController === controller) activeController = null;
  }
});
