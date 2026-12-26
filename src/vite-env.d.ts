import type { PilotApi } from './agent/pilotApi.ts';

declare global {
  interface Window {
    /** Present only when the page is loaded with ?agent=flat or ?agent=vr. */
    pilot?: PilotApi;
  }
}
