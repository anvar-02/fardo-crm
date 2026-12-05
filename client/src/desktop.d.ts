export {};

declare global {
  interface Window {
    fardoDesktop?: {
      getConfig: () => Promise<{ packaged: boolean; serverUrl: string }>;
      setServerUrl: (url: string) => Promise<void>;
    };
  }
}