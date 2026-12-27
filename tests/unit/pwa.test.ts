import { describe, expect, it } from 'vitest';
import { isEdgeAndroidUserAgent } from '../../web/lib/pwa.js';

describe('Edge Android detection', () => {
  it('detects Edge stable and Beta on Android', () => {
    expect(
      isEdgeAndroidUserAgent(
        'Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.2903.87',
      ),
    ).toBe(true);
    expect(
      isEdgeAndroidUserAgent(
        'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Mobile Safari/537.36 EdgA/132.0.2957.55',
      ),
    ).toBe(true);
  });

  it('ignores Chrome, Samsung Internet, and desktop Edge', () => {
    expect(
      isEdgeAndroidUserAgent(
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe(false);
    expect(
      isEdgeAndroidUserAgent(
        'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe(false);
    expect(
      isEdgeAndroidUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86',
      ),
    ).toBe(false);
  });
});
