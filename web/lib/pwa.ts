import { useCallback, useSyncExternalStore } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: readonly string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent;
  }
}

type Listener = () => void;

const listeners = new Set<Listener>();
let initialized = false;
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installed = false;

function emit(): void {
  for (const listener of listeners) listener();
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mediaStandalone || iosStandalone || installed;
}

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const userAgent = navigator.userAgent;
  const appleMobile = /iPad|iPhone|iPod/.test(userAgent);
  const ipadDesktopMode = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return appleMobile || ipadDesktopMode;
}

function isEdgeAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return isEdgeAndroidUserAgent(navigator.userAgent);
}

/** Edge on Android only creates a browser-tied shortcut, not a standalone app. */
export function isEdgeAndroidUserAgent(userAgent: string): boolean {
  return /Android/i.test(userAgent) && /\bEdgA?\//.test(userAgent);
}

function getSnapshot(): string {
  return `${isStandaloneMode() ? '1' : '0'}${deferredPrompt ? '1' : '0'}${isIosDevice() ? '1' : '0'}${isEdgeAndroidDevice() ? '1' : '0'}`;
}

function getServerSnapshot(): string {
  return '0000';
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Install capture listeners and register the static app-shell service worker. */
export function initPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    // Edge Beta on Android can tie the installed shortcut to Edge itself, so
    // guide those users to install safely from Chrome instead of prompting here.
    if (isEdgeAndroidDevice()) {
      emit();
      return;
    }
    deferredPrompt = event;
    emit();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installed = true;
    emit();
  });

  if (typeof window.matchMedia === 'function') {
    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    if (typeof standaloneQuery.addEventListener === 'function') {
      standaloneQuery.addEventListener('change', emit);
    }
  }

  // Only register in production builds so Vite dev/HMR stays uncached.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .catch(() => {
          // Installability is an enhancement; never block the app on registration failure.
        });
    });
  }
}

export interface InstallPromptState {
  standalone: boolean;
  canPrompt: boolean;
  isIos: boolean;
  isEdgeAndroid: boolean;
  promptInstall: () => Promise<boolean>;
}

export function useInstallPrompt(): InstallPromptState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const standalone = snapshot[0] === '1';
  const canPrompt = snapshot[1] === '1';
  const isIos = snapshot[2] === '1';
  const isEdgeAndroid = snapshot[3] === '1';

  const promptInstall = useCallback(async (): Promise<boolean> => {
    const event = deferredPrompt;
    if (!event) return false;
    deferredPrompt = null;
    emit();
    await event.prompt();
    const choice = await event.userChoice;
    return choice.outcome === 'accepted';
  }, []);

  return { standalone, canPrompt, isIos, isEdgeAndroid, promptInstall };
}
