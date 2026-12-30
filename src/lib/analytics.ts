// Google Analytics 4. The tag itself is in components/Analytics.astro and only runs on the real domain.
// Outbound clicks are not sent from here: enhanced measurement of the property covers them.

/** The measurement ID of the old wiki. It is public: every page of the site carries it. */
export const GA_ID = 'G-E44ZG1HNM0';

export type AnalyticsEvent = { name: 'search'; search_term: string };

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

/** Sends an event, and does nothing where analytics is not running. */
export function track({ name, ...params }: AnalyticsEvent): void {
  window.gtag?.('event', name, params);
}
