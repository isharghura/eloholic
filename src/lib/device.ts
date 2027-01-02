/** Whether this is a phone or a tablet: a finger is the main way to point, whatever the window's size. */
export const isHandheld = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
