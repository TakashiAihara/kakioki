export type PendingCapture = {
  dataUrl: string;
  url: string;
  title: string;
  viewport: { width: number; height: number };
  devicePixelRatio: number;
  capturedAt: number;
};

export type ExtensionConfig = {
  serverUrl: string;
  token: string;
};
