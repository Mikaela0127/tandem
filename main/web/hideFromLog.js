// React Native's console writes every enumerable field of an error into the device's log, and an error of
// ky holds AO3's whole answer, with the login session in its headers. The app can still read the fields.
export function hideFromLog(error) {
  for (const field of ['response', 'request', 'options']) {
    if (error?.[field]) Object.defineProperty(error, field, { enumerable: false });
  }
}
