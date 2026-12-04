/** Fired on `window` when the owner changes the app switches (realtime or demo). */
export const SETTINGS_CHANGED = 'mm:settings-changed'

/** Days a suspension can run from the owner console; null means until lifted. */
export const SUSPEND_CHOICES: (number | null)[] = [1, 7, 30, null]
