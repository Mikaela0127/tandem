// The search form as it is stored (storage/jsonSearches), with nothing filled in.
export const NO_FILTERS = { sortBy: 'revised_at', sortDirection: 'desc' };

const filled = value => (Array.isArray(value) ? value.length > 0 : !!value);

/** Whether a stored form asks for anything: more than the order works come in anyway. */
export const searchesFor = preset =>
  Object.entries(preset ?? {}).some(
    ([field, value]) => filled(value) && value !== NO_FILTERS[field],
  );
