import { ao3Pacer } from '../ao3Pace';
import { showPauseNotice } from '../pauseNotice';
import { AO3_USER_AGENT } from '../userAgent';

// Service for fetching autocomplete suggestions from AO3

const AO3_BASE_URL = 'https://archiveofourown.org/autocomplete';

// Answers already given, the latest last: typing back to a word, or coming back to the
// page, does not ask AO3 again.
const KEPT_ANSWERS = 60;
const KEPT_FOR_MS = 10 * 60 * 1000;
const answers = new Map();

const keptAnswer = url => {
    const kept = answers.get(url);
    if (!kept) return null;
    const age = Date.now() - kept.at;
    if (age >= 0 && age < KEPT_FOR_MS) return kept.names;
    answers.delete(url);
    return null;
};

const keepAnswer = (url, names) => {
    answers.delete(url);
    answers.set(url, { at: Date.now(), names });
    if (answers.size > KEPT_ANSWERS) answers.delete(answers.keys().next().value);
};

/**
 * Fetch autocomplete suggestions from AO3
 * @param {string} type - Type of autocomplete (character, relationship, freeform, fandom)
 * @param {string} term - Search term
 * @returns {Promise<Array>} Array of suggestion objects with id and name
 */
export const fetchAutocompleteSuggestions = async (type, term) => {
    if (!term || term.length < 2) {
        return [];
    }

    try {
        // Keyboards put in curly signs by themselves, and most of AO3's tags have straight ones.
        const words = term.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
        const url = `${AO3_BASE_URL}/${type}?term=${encodeURIComponent(words)}`;
        const kept = keptAnswer(url);
        if (kept) return kept;
        // Interactive, through ao3Pace: during a pause AO3 asked for it fails at once
        // without reaching AO3, and a 429 here starts that pause.
        const data = await ao3Pacer.run(async () => {
            const response = await fetch(url, {
                method: 'GET',
                headers: {
                    'Accept': 'application/json',
                    'Content-Type': 'application/json',
                    'User-Agent': AO3_USER_AGENT,
                },
            });

            if (!response.ok) {
                const error = new Error(`HTTP error! status: ${response.status}`);
                error.status = response.status;
                error.response = response;
                throw error;
            }

            return response.json();
        }, { url, onBlocked: showPauseNotice });

        // Ensure we return an array of objects with id and name properties
        if (!Array.isArray(data)) return [];
        keepAnswer(url, data);
        return data;
    } catch (error) {
        throw error;
    }
};

/**
 * Fetch character suggestions
 * @param {string} term - Character name to search for
 * @returns {Promise<Array>} Array of character suggestions
 */
export const fetchCharacterSuggestions = (term) => {
    return fetchAutocompleteSuggestions('character', term);
};

/**
 * Fetch relationship suggestions
 * @param {string} term - Relationship to search for
 * @returns {Promise<Array>} Array of relationship suggestions
 */
export const fetchRelationshipSuggestions = (term) => {
    return fetchAutocompleteSuggestions('relationship', term);
};

/**
 * Fetch freeform tag suggestions
 * @param {string} term - Tag to search for
 * @returns {Promise<Array>} Array of freeform tag suggestions
 */
export const fetchFreeformSuggestions = (term) => {
    return fetchAutocompleteSuggestions('freeform', term);
};

/**
 * Fetch fandom suggestions
 * @param {string} term - Fandom to search for
 * @returns {Promise<Array>} Array of fandom suggestions
 */
export const fetchFandomSuggestions = (term) => {
    return fetchAutocompleteSuggestions('fandom', term);
};

export default {
    fetchCharacterSuggestions,
    fetchRelationshipSuggestions,
    fetchFreeformSuggestions,
    fetchFandomSuggestions,
    fetchAutocompleteSuggestions
};
