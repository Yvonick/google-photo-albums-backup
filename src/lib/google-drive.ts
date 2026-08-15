export type GoogleConfig = {
  clientId: string;
  apiKey: string;
  projectNumber: string;
};

export type PickedDriveFile = {
  id: string;
  name: string;
  mimeType: string;
};

export type DriveFileMetadata = PickedDriveFile & {
  size: number;
  modifiedTime?: string;
  md5Checksum?: string;
  canDownload: boolean;
};

const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const ZIP_MIME_TYPES = [
  "application/zip",
  "application/x-zip-compressed",
  "application/octet-stream",
].join(",");

function loadScript(id: string, src: string): Promise<void> {
  const existing = document.getElementById(id) as HTMLScriptElement | null;
  if (existing?.dataset.loaded === "true") return Promise.resolve();

  return new Promise((resolve, reject) => {
    const script = existing ?? document.createElement("script");
    script.id = id;
    script.src = src;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => {
      script.dataset.loaded = "true";
      resolve();
    }, { once: true });
    script.addEventListener("error", () => reject(new Error(`Could not load ${src}`)), { once: true });
    if (!existing) document.head.append(script);
  });
}

function readPickerValue(document: GooglePickerDocument, key: string): string {
  const value = document[key];
  return typeof value === "string" ? value : "";
}

export class GoogleDriveSession {
  private accessToken = "";
  private expiresAt = 0;
  private tokenClient: GoogleTokenClient | null = null;
  private pickerReady = false;

  constructor(private readonly config: GoogleConfig) {}

  async initialize(): Promise<void> {
    await Promise.all([
      loadScript("google-identity-services", "https://accounts.google.com/gsi/client"),
      loadScript("google-api-loader", "https://apis.google.com/js/api.js"),
    ]);

    const google = window.google;
    if (!google?.accounts?.oauth2 || !window.gapi) {
      throw new Error("Google's sign-in libraries did not initialize.");
    }

    this.tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: this.config.clientId,
      scope: DRIVE_FILE_SCOPE,
      callback: () => undefined,
    });

    await new Promise<void>((resolve, reject) => {
      window.gapi?.load("picker", {
        callback: () => {
          this.pickerReady = true;
          resolve();
        },
        onerror: () => reject(new Error("Google Drive Picker could not be loaded.")),
      });
    });
  }

  get connected(): boolean {
    return Boolean(this.accessToken) && Date.now() < this.expiresAt;
  }

  get token(): string {
    if (!this.connected) {
      throw new Error("Your Google session has expired. Connect again before continuing.");
    }
    return this.accessToken;
  }

  async connect(forceConsent = false): Promise<void> {
    const client = this.tokenClient;
    if (!client) throw new Error("Google sign-in is not ready yet.");

    const response = await new Promise<GoogleTokenResponse>((resolve, reject) => {
      client.callback = resolve;
      client.error_callback = (error) => reject(new Error(error.message || error.type || "Google sign-in was closed."));
      client.requestAccessToken({ prompt: forceConsent || !this.accessToken ? "consent" : "" });
    });

    if (response.error || !response.access_token) {
      throw new Error(response.error_description || response.error || "Google did not return an access token.");
    }

    this.accessToken = response.access_token;
    const lifetimeSeconds = Math.max(60, Number(response.expires_in ?? 3600));
    this.expiresAt = Date.now() + lifetimeSeconds * 1000 - 30_000;
  }

  async pickZipFiles(): Promise<PickedDriveFile[]> {
    if (!this.connected) await this.connect();
    const google = window.google;
    if (!google?.picker || !this.pickerReady) throw new Error("Google Drive Picker is not ready.");

    const view = new google.picker.DocsView()
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false)
      .setMimeTypes(ZIP_MIME_TYPES)
      .setMode(google.picker.DocsViewMode.LIST);

    return new Promise<PickedDriveFile[]>((resolve, reject) => {
      const picker = new google.picker.PickerBuilder()
        .addView(view)
        .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
        .setOAuthToken(this.token)
        .setDeveloperKey(this.config.apiKey)
        .setAppId(this.config.projectNumber)
        .setOrigin(window.location.origin)
        .setTitle("Select every Google Takeout ZIP part")
        .setCallback((data) => {
          const action = data[google.picker.Response.ACTION];
          if (action === google.picker.Action.CANCEL) {
            resolve([]);
            return;
          }
          if (action !== google.picker.Action.PICKED) return;

          const rawDocuments = data[google.picker.Response.DOCUMENTS];
          if (!Array.isArray(rawDocuments)) {
            reject(new Error("Drive Picker returned no files."));
            return;
          }
          const files = rawDocuments.map((document: GooglePickerDocument) => ({
            id: readPickerValue(document, google.picker.Document.ID),
            name: readPickerValue(document, google.picker.Document.NAME),
            mimeType: readPickerValue(document, google.picker.Document.MIME_TYPE),
          })).filter((file) => Boolean(file.id));
          resolve(files);
        })
        .build();
      picker.setVisible(true);
    });
  }

  async getMetadata(file: PickedDriveFile): Promise<DriveFileMetadata> {
    const fields = "id,name,mimeType,size,modifiedTime,md5Checksum,capabilities(canDownload)";
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?fields=${encodeURIComponent(fields)}&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${this.token}` } },
    );
    if (!response.ok) throw new Error(await driveError(response, `Could not read metadata for ${file.name}.`));

    const data = await response.json() as {
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime?: string;
      md5Checksum?: string;
      capabilities?: { canDownload?: boolean };
    };
    const size = Number(data.size);
    if (!Number.isSafeInteger(size) || size <= 0) throw new Error(`${data.name} does not report a valid file size.`);

    return {
      id: data.id,
      name: data.name,
      mimeType: data.mimeType,
      size,
      modifiedTime: data.modifiedTime,
      md5Checksum: data.md5Checksum,
      canDownload: data.capabilities?.canDownload !== false,
    };
  }

  disconnect(): void {
    if (!this.accessToken) return;
    window.google?.accounts.oauth2.revoke(this.accessToken, () => undefined);
    this.accessToken = "";
    this.expiresAt = 0;
  }
}

export async function driveError(response: Response, fallback: string): Promise<string> {
  if (response.status === 401) return "Your Google session expired. Connect again and retry.";
  if (response.status === 403) return "Google Drive did not grant access to this file. Select it again in Drive Picker.";
  try {
    const data = await response.json() as { error?: { message?: string } };
    return data.error?.message || fallback;
  } catch {
    return fallback;
  }
}
