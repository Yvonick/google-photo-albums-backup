export {};

declare global {
  type GoogleTokenResponse = {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
    scope?: string;
  };

  type GoogleTokenClient = {
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
    requestAccessToken: (config?: { prompt?: string }) => void;
  };

  type GooglePickerDocument = Record<string, unknown>;

  type GooglePickerBuilder = {
    addView: (view: unknown) => GooglePickerBuilder;
    enableFeature: (feature: unknown) => GooglePickerBuilder;
    setAppId: (appId: string) => GooglePickerBuilder;
    setCallback: (callback: (data: Record<string, unknown>) => void) => GooglePickerBuilder;
    setDeveloperKey: (key: string) => GooglePickerBuilder;
    setOAuthToken: (token: string) => GooglePickerBuilder;
    setOrigin: (origin: string) => GooglePickerBuilder;
    setTitle: (title: string) => GooglePickerBuilder;
    build: () => { setVisible: (visible: boolean) => void };
  };

  type GoogleDocsView = {
    setIncludeFolders: (include: boolean) => GoogleDocsView;
    setMimeTypes: (mimeTypes: string) => GoogleDocsView;
    setMode: (mode: unknown) => GoogleDocsView;
    setSelectFolderEnabled: (enabled: boolean) => GoogleDocsView;
  };

  interface Window {
    gapi?: {
      load: (name: string, config: { callback: () => void; onerror: () => void }) => void;
    };
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: GoogleTokenResponse) => void;
            error_callback?: (error: { type?: string; message?: string }) => void;
          }) => GoogleTokenClient;
          revoke: (token: string, callback: () => void) => void;
        };
      };
      picker: {
        Action: { PICKED: unknown; CANCEL: unknown };
        DocsView: new () => GoogleDocsView;
        DocsViewMode: { LIST: unknown };
        Document: {
          ID: string;
          NAME: string;
          MIME_TYPE: string;
        };
        Feature: { MULTISELECT_ENABLED: unknown };
        PickerBuilder: new () => GooglePickerBuilder;
        Response: { ACTION: string; DOCUMENTS: string };
        ViewId: { DOCS: unknown };
      };
    };
  }
}
