// Where the app is. Each exit in the public record has a page of its own two folders down, and every link has to work there too.
const PAGE = /\/v\/([a-z]+-0x[0-9a-f]{40}(?:-\d{1,3})?)\/?(?:index\.html)?$/i;
const { origin = '', pathname = '/' } = globalThis.location ?? {}; // the tests read this without a browser
export const HOME = origin + pathname.replace(/\/v\/.*$/, '/').replace(/index\.html$/, '');

/** What the address bar asks for: what's after the #, or the exit that the page is about. */
export const wanted = () => {
  try {
    return (
      decodeURIComponent(window.location.hash.slice(1)) ||
      (PAGE.exec(window.location.pathname)?.[1] ?? '').toLowerCase()
    );
  } catch {
    return '';
  }
};
/** Puts it in the address bar. */
export const keepIn = (what) => wanted() !== what && window.history.replaceState(null, '', `${HOME}#${what}`);
/** A link to an exit. What's in the record has a page, so the link says what it's about wherever it's pasted. */
export const linkTo = (key, recorded) => (recorded ? `${HOME}v/${key}/` : `${HOME}#${key}`);
