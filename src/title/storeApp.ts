/**
 * Whether the page was opened as an app from a store, rather than in a browser. Apps from Meta's store
 * are meant to open straight into VR, and are allowed to without a press of anything.
 */
export const isStoreApp = (): boolean => 'getDigitalGoodsService' in window;
