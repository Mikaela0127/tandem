// The warning square of AO3's four-square icons, worked out from a work's archive
// warning tags the way AO3 does it (otwarchive, TagsHelper#get_warnings_class).

export const NONE_APPLY = 'No Archive Warnings Apply';
export const CHOSE_NOT_TO_WARN = 'Creator Chose Not To Use Archive Warnings';

// 'Yes' (a real warning), CHOSE_NOT_TO_WARN, or 'No'. The opt-out wins over
// "No Archive Warnings Apply", and a real warning wins over both.
export function warningStatusOf(warnings) {
  if (warnings.some(w => w !== NONE_APPLY && w !== CHOSE_NOT_TO_WARN)) return 'Yes';
  return warnings.includes(CHOSE_NOT_TO_WARN) ? CHOSE_NOT_TO_WARN : 'No';
}

// The status of a saved work. Up to 0.1.2 a work's page was saved as 'Yes' whatever
// its warning tags said, so a saved 'Yes' is checked against the saved tags.
export function savedWarningStatus(status, warnings) {
  return status === 'Yes' && warnings.length > 0 ? warningStatusOf(warnings) : status;
}
