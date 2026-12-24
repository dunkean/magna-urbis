/** How the rest of the interface asks for the notes without holding them. */
export type NotesWish = 'place' | 'book';
const EVENT = 'bt-notes';
export const askNotes = (wish: NotesWish): void => void window.dispatchEvent(new CustomEvent(EVENT, { detail: wish }));
export const onNotesAsked = (run: (wish: NotesWish) => void): void => window.addEventListener(EVENT, event => run((event as CustomEvent<NotesWish>).detail));
