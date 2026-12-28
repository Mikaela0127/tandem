// React Native's console writes every enumerable field of an error into the device's log, and an error of
// ky holds AO3's whole answer, with the login session in its headers. The app can still read the fields.
export function hideFromLog(error) {
  for (const field of ['response', 'request', 'options']) {
    if (error?.[field]) Object.defineProperty(error, field, { enumerable: false });
  }
}

/**
 * What a line of the log says of an error. Its message can have the address of a page, which names the tag, the words
 * that were looked for or the reader, or the path of a file, which has the ids of a work and a chapter: the text ends
 * before those, and other long numbers go. A screen can still show the whole message.
 */
export function forLog(error) {
  const message = String(error?.message ?? error)
    .replace(/\S*\/[\s\S]*/, '…')
    .replace(/\d{4,}/g, '…');
  return [error?.name, error?.code, message].filter(Boolean).join(': ');
}
