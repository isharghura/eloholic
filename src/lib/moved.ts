/** The site's first address. It still serves the app, with whatever people saved there. */
const OLD_HOST = 'eloholic.pages.dev'

/**
 * Whether this is the old address. Games, reviews and settings are kept by the browser per
 * address, so they don't follow to the new one on their own: a backup has to carry them.
 */
export const onOldAddress = (host = location.hostname) => host === OLD_HOST
