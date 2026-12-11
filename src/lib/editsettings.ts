// Hands a saved playlist from History to the Vibe Builder, so its settings can be changed there.
const KEY = 'listsmith.editRequest';

export function requestEdit(id: string) {
  try { sessionStorage.setItem(KEY, id); } catch { /* private mode */ }
}

/** The playlist History asked to edit, once. */
export function takeEditRequest(): string | null {
  try { const id = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return id; } catch { return null; }
}
