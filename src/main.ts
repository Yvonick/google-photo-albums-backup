import "./style.css";
import { GoogleDriveSession, type DriveFileMetadata, type GoogleConfig } from "./lib/google-drive";
import type { ArchitectureManifest, ParseProgress } from "./lib/takeout";

const TAKEOUT_URL = "https://takeout.google.com/settings/takeout/custom/photos";

const config: GoogleConfig = {
  clientId: import.meta.env.VITE_GOOGLE_CLIENT_ID ?? "",
  apiKey: import.meta.env.VITE_GOOGLE_API_KEY ?? "",
  projectNumber: import.meta.env.VITE_GOOGLE_CLOUD_PROJECT_NUMBER ?? "",
};
const configReady = Object.values(config).every(Boolean);

document.querySelector<HTMLDivElement>("#app")!.innerHTML = `
  <header class="site-header">
    <a class="brand" href="#top" aria-label="Album Archive home">
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" role="img"><path d="M6 9.5A3.5 3.5 0 0 1 9.5 6h13A3.5 3.5 0 0 1 26 9.5v13a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 6 22.5v-13Z"/><path d="m9 21 5-5 3 3 2-2 4 4"/><circle cx="20.5" cy="11.5" r="2"/></svg>
      </span>
      <span>Album Archive</span>
    </a>
    <div class="header-actions">
      <span class="local-badge"><span class="pulse-dot"></span> Browser-only</span>
      <a class="text-link" href="https://github.com/Yvonick/google-photo-albums-backup" target="_blank" rel="noreferrer">GitHub <span aria-hidden="true">↗</span></a>
    </div>
  </header>

  <main id="top">
    <section class="hero">
      <p class="eyebrow">Google Photos, minus the gigabytes</p>
      <h1>Keep the story.<br><em>Skip the photo files.</em></h1>
      <p class="hero-copy">Preserve album names, membership, metadata, comments, likes, and identity hints. Your Takeout archive stays in Google Drive and is read directly in your browser.</p>
      <div class="trust-row" aria-label="Privacy guarantees">
        <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>No archive upload</span>
        <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>No server storage</span>
        <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>Open-source parser</span>
      </div>
    </section>

    <section class="workflow" aria-labelledby="workflow-title">
      <div class="section-heading">
        <div><p class="eyebrow">Three steps</p><h2 id="workflow-title">From Google to a small manifest</h2></div>
        <p>Google does not expose existing albums through its Photos API. Takeout is the official bridge.</p>
      </div>

      <article class="step-card" id="takeout-step">
        <div class="step-number">01</div>
        <div class="step-body">
          <div class="step-title-row">
            <div><p class="kicker">On Google Takeout</p><h3>Send your Photos export to Drive</h3></div>
            <span class="step-status neutral">Required once</span>
          </div>
          <p>Google prepares the archive and places it in your Drive. You never download it to your computer.</p>
          <ol class="instruction-list">
            <li><span>1</span><p>Open Takeout with <strong>Google Photos</strong> selected.</p></li>
            <li><span>2</span><p>For delivery method choose <strong>Add to Drive</strong>.</p></li>
            <li><span>3</span><p>Choose <strong>.zip</strong>, create the export, and wait for Google's email.</p></li>
          </ol>
          <a class="button primary" href="${TAKEOUT_URL}" target="_blank" rel="noreferrer">Prepare export in Google Takeout <span aria-hidden="true">↗</span></a>
          <p class="fine-print">The archive counts against your Google Drive quota until you delete it.</p>
        </div>
      </article>

      <article class="step-card" id="connect-step">
        <div class="step-number">02</div>
        <div class="step-body">
          <div class="step-title-row">
            <div><p class="kicker">In this browser</p><h3>Connect Drive and select the ZIP parts</h3></div>
            <span class="step-status" id="connection-status">Not connected</span>
          </div>
          <p>We request the narrow <code>drive.file</code> permission. The app can read only files you explicitly select with Google Drive Picker.</p>
          <div class="config-warning" id="config-warning" hidden>
            <strong>Developer setup needed</strong>
            <span>Add the three Google Cloud values from <code>.env.example</code> before connecting.</span>
          </div>
          <div class="button-row">
            <button class="button secondary" id="connect-button" type="button">Connect Google Drive</button>
            <button class="button secondary" id="picker-button" type="button" disabled>Select Takeout ZIPs</button>
          </div>
          <div class="selected-files" id="selected-files" aria-live="polite"></div>
        </div>
      </article>

      <article class="step-card" id="parse-step">
        <div class="step-number">03</div>
        <div class="step-body">
          <div class="step-title-row">
            <div><p class="kicker">Private local processing</p><h3>Build the album manifest</h3></div>
            <span class="step-status" id="parse-status">Waiting</span>
          </div>
          <p>The worker reads ZIP indexes and JSON sidecars. For JPEG identity hints it decompresses only an initial prefix when possible; photo files are never saved.</p>
          <label class="option-row">
            <input type="checkbox" id="exif-option" checked />
            <span><strong>Read JPEG EXIF identity hints</strong><small>Recommended when Takeout does not provide a stable Photos URL. Adds range requests.</small></span>
          </label>
          <div class="progress-panel" id="progress-panel" hidden>
            <div class="progress-label"><span id="progress-phase">Indexing archive</span><span id="progress-count">0 / 0</span></div>
            <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
            <p id="progress-detail">Starting…</p>
          </div>
          <div class="button-row">
            <button class="button primary" id="parse-button" type="button" disabled>Build manifest</button>
            <button class="button ghost" id="cancel-button" type="button" hidden>Cancel</button>
          </div>
          <div class="result-panel" id="result-panel" hidden aria-live="polite">
            <div class="result-icon" aria-hidden="true">✓</div>
            <div><p class="kicker">Manifest ready</p><h3 id="result-title">Your archive structure is preserved.</h3><p id="result-summary"></p></div>
            <button class="button dark" id="download-button" type="button">Download JSON</button>
          </div>
          <div class="error-panel" id="error-panel" hidden role="alert"></div>
        </div>
      </article>
    </section>

    <section class="privacy-section" aria-labelledby="privacy-title">
      <div>
        <p class="eyebrow">What crosses the network</p>
        <h2 id="privacy-title">Designed to leave no media footprint</h2>
      </div>
      <div class="network-grid">
        <div><span class="network-icon google">G</span><p><strong>Google only</strong><br>Sign-in, Picker, and selected byte ranges travel between your browser and Google.</p></div>
        <div><span class="network-icon blocked">×</span><p><strong>Our server</strong><br>No Takeout archive, photo byte, access token, or manifest is sent to an application backend.</p></div>
        <div><span class="network-icon local">⌄</span><p><strong>Your device</strong><br>The final, compact JSON manifest is downloaded only when you choose.</p></div>
      </div>
    </section>
  </main>

  <footer><span>Album Archive MVP · schema 0.1.0</span><span>Built for authored memories, not media hoarding.</span></footer>
`;

const connectButton = document.querySelector<HTMLButtonElement>("#connect-button")!;
const pickerButton = document.querySelector<HTMLButtonElement>("#picker-button")!;
const parseButton = document.querySelector<HTMLButtonElement>("#parse-button")!;
const cancelButton = document.querySelector<HTMLButtonElement>("#cancel-button")!;
const downloadButton = document.querySelector<HTMLButtonElement>("#download-button")!;
const connectionStatus = document.querySelector<HTMLElement>("#connection-status")!;
const parseStatus = document.querySelector<HTMLElement>("#parse-status")!;
const selectedFiles = document.querySelector<HTMLElement>("#selected-files")!;
const configWarning = document.querySelector<HTMLElement>("#config-warning")!;
const progressPanel = document.querySelector<HTMLElement>("#progress-panel")!;
const progressPhase = document.querySelector<HTMLElement>("#progress-phase")!;
const progressCount = document.querySelector<HTMLElement>("#progress-count")!;
const progressFill = document.querySelector<HTMLElement>("#progress-fill")!;
const progressDetail = document.querySelector<HTMLElement>("#progress-detail")!;
const resultPanel = document.querySelector<HTMLElement>("#result-panel")!;
const resultTitle = document.querySelector<HTMLElement>("#result-title")!;
const resultSummary = document.querySelector<HTMLElement>("#result-summary")!;
const errorPanel = document.querySelector<HTMLElement>("#error-panel")!;
const exifOption = document.querySelector<HTMLInputElement>("#exif-option")!;

let session: GoogleDriveSession | null = null;
let files: DriveFileMetadata[] = [];
let worker: Worker | null = null;
let manifest: ArchitectureManifest | null = null;
let objectUrl = "";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[unit]}`;
}

function setBusy(button: HTMLButtonElement, busy: boolean, label: string): void {
  button.disabled = busy;
  button.dataset.originalLabel ||= button.textContent ?? "";
  button.textContent = busy ? label : button.dataset.originalLabel;
}

function showError(message: string): void {
  errorPanel.textContent = message;
  errorPanel.hidden = false;
}

function clearError(): void {
  errorPanel.hidden = true;
  errorPanel.textContent = "";
}

function renderFiles(): void {
  selectedFiles.replaceChildren();
  if (!files.length) return;
  const heading = document.createElement("p");
  heading.className = "file-heading";
  heading.textContent = `${files.length} archive part${files.length === 1 ? "" : "s"} selected`;
  selectedFiles.append(heading);
  for (const file of files) {
    const row = document.createElement("div");
    row.className = "file-row";
    const icon = document.createElement("span");
    icon.className = "zip-icon";
    icon.textContent = "ZIP";
    const details = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = file.name;
    const size = document.createElement("small");
    size.textContent = formatBytes(file.size);
    details.append(name, size);
    const check = document.createElement("span");
    check.className = "file-check";
    check.textContent = "✓";
    row.append(icon, details, check);
    selectedFiles.append(row);
  }
}

function updateProgress(progress: ParseProgress): void {
  const labels: Record<ParseProgress["phase"], string> = {
    indexing: "Reading ZIP index",
    metadata: "Reading metadata",
    exif: exifOption.checked ? "Reading EXIF prefixes" : "Mapping media",
    finalizing: "Building manifest",
  };
  progressPanel.hidden = false;
  progressPhase.textContent = labels[progress.phase];
  progressCount.textContent = `${progress.completed.toLocaleString()} / ${progress.total.toLocaleString()}`;
  const percentage = progress.total ? Math.min(100, (progress.completed / progress.total) * 100) : 0;
  progressFill.style.width = `${percentage}%`;
  progressDetail.textContent = [progress.archiveName, progress.detail].filter(Boolean).join(" · ");
}

async function initializeGoogle(): Promise<void> {
  if (!configReady) {
    configWarning.hidden = false;
    connectButton.disabled = true;
    return;
  }
  session = new GoogleDriveSession(config);
  setBusy(connectButton, true, "Loading Google…");
  try {
    await session.initialize();
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(connectButton, false, "");
  }
}

connectButton.addEventListener("click", async () => {
  if (!session) return;
  clearError();
  setBusy(connectButton, true, "Connecting…");
  try {
    await session.connect();
    connectionStatus.textContent = "Connected";
    connectionStatus.className = "step-status success";
    connectButton.textContent = "Google Drive connected";
    connectButton.dataset.originalLabel = "Google Drive connected";
    pickerButton.disabled = false;
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(connectButton, false, "");
  }
});

pickerButton.addEventListener("click", async () => {
  if (!session) return;
  clearError();
  setBusy(pickerButton, true, "Opening Drive…");
  try {
    const picked = await session.pickZipFiles();
    if (!picked.length) return;
    const metadata = await Promise.all(picked.map((file) => session!.getMetadata(file)));
    const nonZip = metadata.filter((file) => !file.name.toLowerCase().endsWith(".zip"));
    if (nonZip.length) throw new Error(`Select ZIP archives only. Not a ZIP: ${nonZip.map((file) => file.name).join(", ")}`);
    files = metadata.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    renderFiles();
    parseButton.disabled = false;
    parseStatus.textContent = "Ready";
    parseStatus.className = "step-status ready";
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(pickerButton, false, "");
  }
});

parseButton.addEventListener("click", () => {
  if (!session || !files.length) return;
  clearError();
  resultPanel.hidden = true;
  manifest = null;
  worker?.terminate();
  worker = new Worker(new URL("./parser.worker.ts", import.meta.url), { type: "module" });
  parseButton.disabled = true;
  pickerButton.disabled = true;
  cancelButton.hidden = false;
  parseStatus.textContent = "Working";
  parseStatus.className = "step-status working";

  worker.addEventListener("message", (event: MessageEvent<{
    type: "progress" | "complete" | "error";
    progress?: ParseProgress;
    manifest?: ArchitectureManifest;
    error?: string;
    aborted?: boolean;
  }>) => {
    if (event.data.type === "progress" && event.data.progress) updateProgress(event.data.progress);
    if (event.data.type === "error") {
      finishParsing();
      parseStatus.textContent = event.data.aborted ? "Cancelled" : "Needs attention";
      parseStatus.className = "step-status";
      if (!event.data.aborted) showError(event.data.error || "Parsing failed.");
    }
    if (event.data.type === "complete" && event.data.manifest) {
      manifest = event.data.manifest;
      finishParsing();
      parseStatus.textContent = "Complete";
      parseStatus.className = "step-status success";
      progressFill.style.width = "100%";
      resultTitle.textContent = `${manifest.coverage.albumCount.toLocaleString()} albums mapped.`;
      const bytesRead = manifest.source.archives.reduce((sum, archive) => sum + archive.bytesReadByApp, 0);
      const archiveBytes = manifest.source.archives.reduce((sum, archive) => sum + archive.size, 0);
      const percent = archiveBytes ? ((bytesRead / archiveBytes) * 100).toFixed(2) : "0";
      resultSummary.textContent = `${manifest.coverage.mediaEntryCount.toLocaleString()} album entries · ${formatBytes(bytesRead)} read from ${formatBytes(archiveBytes)} of archives (${percent}%).`;
      resultPanel.hidden = false;
    }
  });

  worker.postMessage({
    type: "start",
    accessToken: session.token,
    files,
    readExif: exifOption.checked,
  });
});

function finishParsing(): void {
  parseButton.disabled = false;
  pickerButton.disabled = false;
  cancelButton.hidden = true;
  worker?.terminate();
  worker = null;
}

cancelButton.addEventListener("click", () => worker?.postMessage({ type: "cancel" }));

downloadButton.addEventListener("click", () => {
  if (!manifest) return;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `google-photos-album-architecture-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
});

window.addEventListener("beforeunload", () => {
  worker?.terminate();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
});

void initializeGoogle();
