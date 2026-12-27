import { useState } from 'react';
import { useInstallPrompt } from '../lib/pwa.js';
import { Sheet } from './Sheet.tsx';

export function InstallAppButton() {
  const { standalone, canPrompt, isIos, isEdgeAndroid, promptInstall } = useInstallPrompt();
  const [helpOpen, setHelpOpen] = useState(false);

  if (standalone) return null;

  const handleClick = async () => {
    if (canPrompt) {
      try {
        await promptInstall();
        return;
      } catch {
        setHelpOpen(true);
        return;
      }
    }
    setHelpOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label="Install app"
        className="inline-flex min-h-[48px] shrink-0 items-center rounded-xl border-2 border-green-700 bg-white px-3 text-base font-bold text-green-800 hover:bg-green-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-green-300"
      >
        Install
      </button>

      <Sheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title={isEdgeAndroid ? 'Install with Chrome instead' : 'Install Time Tracker'}
      >
        {isEdgeAndroid ? (
          <>
            <div
              role="alert"
              className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-base font-semibold text-amber-900"
            >
              Edge Beta on Android can uninstall the browser itself when its home-screen app is
              uninstalled.
            </div>
            <p className="mt-3 text-base text-slate-700">
              For safety, install Time Tracker using Chrome:
            </p>
            <ol className="mt-3 list-decimal space-y-3 pl-5 text-base text-slate-800">
              <li>Open this page in Chrome.</li>
              <li>
                Tap <strong>Install</strong>.
              </li>
              <li>
                To remove it later, uninstall only <strong>Time Tracker</strong>.
              </li>
            </ol>
            <p className="mt-3 text-base text-slate-700">
              Already added from Edge? Long-press its home-screen icon and tap{' '}
              <strong>Remove</strong> — don&apos;t uninstall it from phone Settings.
            </p>
          </>
        ) : (
          <>
            <p className="text-base text-slate-700">
              Time Tracker will open full screen from your home screen, like an app.
            </p>
            {isIos ? (
              <ol className="mt-4 list-decimal space-y-3 pl-5 text-base text-slate-800">
                <li>
                  Tap the <strong>Share</strong> button in your browser.
                </li>
                <li>
                  Tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong>.
                </li>
              </ol>
            ) : (
              <ol className="mt-4 list-decimal space-y-3 pl-5 text-base text-slate-800">
                <li>Open your browser menu (three dots or share icon).</li>
                <li>
                  Tap <strong>Install app</strong> or <strong>Add to Home Screen</strong>.
                </li>
                <li>Tap confirm.</li>
              </ol>
            )}
          </>
        )}
      </Sheet>
    </>
  );
}
