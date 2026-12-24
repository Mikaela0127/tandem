import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  DeviceEventEmitter,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../components/common/AppModal';
import { useDialogInsets } from '../utils/dialogInsets';
import CustomDropdown from '../components/common/CustomDropdown';
import {
  containsPreset,
  getAllPresets,
  getTempPreset,
  pushJsonPreset,
  removePreset,
  setTempPreset,
} from '../storage/jsonSearches';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { column, IS_TABLET } from '../utils/tablet';
import { useTextScale } from '../utils/windowSize';
import { backdropColor, dialogShadow, hairline, radius } from '../utils/tokens';

const AO3_BASE_URL = 'https://archiveofourown.org/autocomplete';

/**
 * Debounce function to limit how often a function is called.
 */
const debounce = (func, delay) => {
  let timeoutId;
  return (...args) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => func.apply(null, args), delay);
  };
};

/**
 * Fetches autocomplete suggestions from the AO3 API.
 * @param {string} type - The type of tag to search for (e.g., 'fandom', 'character').
 * @param {string} term - The search term.
 * @returns {Promise<Array>} A promise that resolves to an array of suggestions.
 */
const fetchAutocompleteSuggestions = async (type, term) => {
  if (!term || term.length < 2) {
    return [];
  }
  const validTypes = ['character', 'relationship', 'freeform', 'fandom'];
  if (!validTypes.includes(type)) {
    console.error(`Invalid autocomplete type: ${type}`);
    return [];
  }
  try {
    const url = `${AO3_BASE_URL}/${type}?term=${encodeURIComponent(term)}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    const data = await response.json();
    return Array.isArray(data)
      ? data.map(item => ({ id: item.id, name: item.name }))
      : [];
  } catch (error) {
    console.error(`Error fetching ${type} autocomplete:`, error);
    return [];
  }
};

export const fetchFandomSuggestions = term =>
  fetchAutocompleteSuggestions('fandom', term);
export const fetchCharacterSuggestions = term =>
  fetchAutocompleteSuggestions('character', term);
export const fetchRelationshipSuggestions = term =>
  fetchAutocompleteSuggestions('relationship', term);
export const fetchFreeformSuggestions = term =>
  fetchAutocompleteSuggestions('freeform', term);

// Kept above a field for its label.
const LABEL_ROOM = 48;
// Brings a field to the top of the form (AdvancedSearchScreen); nothing on phones.
const BringToTop = createContext(undefined);

// What the parts of the form hold themselves, kept by the form: another text size draws
// them anew.
const Kept = createContext(null);
const useKept = (key, initial) => {
  const kept = useContext(Kept);
  const [value, setValue] = useState(() => (kept?.has(key) ? kept.get(key) : initial));
  const change = next => {
    kept?.set(key, next);
    setValue(next);
  };
  return [value, change];
};

/**
 * A reusable component for text inputs with autocomplete and tag-style multi-selection.
 */
const AutocompleteInput = ({
  label,
  placeholder,
  fetchSuggestions,
  selectedItems,
  onItemsChange,
  theme,
  redText = false,
}) => {
  const [inputValue, setInputValue] = useKept(`${label} ${redText}`, '');
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const { t } = useTranslation();
  const input = useRef(null);
  const bringToTop = useContext(BringToTop);
  const suggesting = isFocused && suggestions.length > 0;

  // The keyboard would lie over the suggestions: the form keeps only the field itself
  // above it.
  useEffect(() => {
    if (suggesting) bringToTop?.(input.current);
  }, [suggesting, bringToTop]);

  const debouncedFetch = useMemo(
    () =>
      debounce(async term => {
        if (term) {
          setLoading(true);
          const result = await fetchSuggestions(term);
          setSuggestions(result);
          setLoading(false);
        } else {
          setSuggestions([]);
        }
      }, 300),
    [fetchSuggestions],
  );

  const handleInputChange = text => {
    setInputValue(text);
    debouncedFetch(text);
  };

  const addItem = item => {
    // Avoid adding duplicates
    if (
      !selectedItems.find(
        selected => selected.name.toLowerCase() === item.name.toLowerCase(),
      )
    ) {
      onItemsChange([...selectedItems, item]);
    }
    setInputValue('');
    setSuggestions([]);
  };

  const handleSelectSuggestion = item => {
    addItem(item);
  };

  const handleRemoveItem = itemToRemove => {
    onItemsChange(selectedItems.filter(item => item.id !== itemToRemove.id));
  };

  const handleSubmit = () => {
    if (inputValue.trim()) {
      const newItem = {
        id: `custom-${inputValue.trim()}`,
        name: inputValue.trim(),
      };
      addItem(newItem);
    }
  };

  return (
    <View style={styles.inputGroup}>
      <Text style={[styles.label, { color: theme.textColor }]}>{label}</Text>
      <View
        style={[
          styles.autocompleteContainer,
          {
            borderColor: theme.borderColor,
            backgroundColor: theme.inputBackground,
          },
          isFocused && { borderColor: theme.primaryColor, borderWidth: 1.5 },
        ]}
      >
        <View style={styles.tagsContainer}>
          {selectedItems.map(item => (
            <View
              key={item.id}
              style={[
                styles.tag,
                { backgroundColor: redText ? theme.warningBackground : theme.accentFill },
              ]}
            >
              <Text
                style={[
                  styles.tagText,
                  { color: redText ? theme.warningTextColor : theme.onAccent },
                ]}
              >
                {item.name}
              </Text>
              <TouchableOpacity
                onPress={() => handleRemoveItem(item)}
                accessibilityRole="button"
                accessibilityLabel={`${t('general_delete')} ${item.name}`}
                style={[
                  styles.tagDelete,
                  { backgroundColor: (redText ? theme.warningTextColor : theme.onAccent) + '20' },
                ]}
              >
                <Text
                  style={[
                    styles.tagDeleteText,
                    { color: redText ? theme.warningTextColor : theme.onAccent },
                  ]}
                >
                  ×
                </Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
        <TextInput
          ref={input}
          style={[styles.autocompleteInput, { color: theme.textColor }]}
          placeholder={selectedItems.length === 0 ? placeholder : ''}
          placeholderTextColor={theme.placeholderColor}
          accessibilityLabel={label}
          value={inputValue}
          onChangeText={handleInputChange}
          onSubmitEditing={handleSubmit}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
        />
      </View>
      {loading && (
        <ActivityIndicator
          size="small"
          color={theme.primaryColor}
          style={{ marginTop: 8 }}
        />
      )}
      {suggesting && (
        <View
          style={[
            styles.suggestionsContainer,
            {
              borderColor: theme.borderColor,
              backgroundColor: theme.cardBackground,
            },
          ]}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.suggestionsScrollView}
            nestedScrollEnabled={true}
          >
            {suggestions.map(item => (
              <TouchableOpacity
                key={item.id}
                style={[styles.suggestionItem, { borderBottomColor: theme.borderColor }]}
                onPress={() => handleSelectSuggestion(item)}
                accessibilityRole="button"
              >
                <Text style={{ color: theme.textColor }}>{item.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
};

// These fields take ">1000" or "<500": the number pads have no such signs.
const COMPARISON_KEYBOARD = Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default';

const FilterSection = ({ title, children, theme, defaultOpen = false }) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useKept(title, defaultOpen);
  return (
    <View
      style={[
        styles.sectionContainer,
        {
          borderColor: theme.borderColor,
          backgroundColor: theme.cardBackground,
        },
      ]}
    >
      <TouchableOpacity
        onPress={() => setIsOpen(!isOpen)}
        style={[
          styles.sectionHeader,
          { backgroundColor: theme.inputBackground },
        ]}
        accessibilityRole="button"
        // In words: `expanded` says nothing on iOS while it is false, and gives TalkBack an
        // action that does not reach the app.
        accessibilityLabel={title}
        accessibilityValue={{ text: t(isOpen ? 'general_expanded' : 'general_collapsed') }}
      >
        <Text style={[styles.sectionTitle, { color: theme.textColor }]}>
          {title}
        </Text>
        <Text
          style={[styles.sectionToggle, { color: theme.secondaryTextColor }]}
        >
          {isOpen ? '−' : '+'}
        </Text>
      </TouchableOpacity>
      {isOpen && <View style={styles.sectionContent}>{children}</View>}
    </View>
  );
};

const CheckboxGroup = ({ title, options, selected, onSelect, theme }) => {
  const handleToggle = value => {
    const newSelected = selected.includes(value)
      ? selected.filter(item => item !== value)
      : [...selected, value];
    onSelect(newSelected);
  };

  return (
    <View style={styles.groupContainer}>
      <Text
        style={[styles.groupTitle, { color: theme.textColor }]}
        accessibilityRole="header"
      >
        {title}
      </Text>
      {options.map(option => (
        <TouchableOpacity
          key={option.value}
          style={styles.checkItem}
          onPress={() => handleToggle(option.value)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: selected.includes(option.value) }}
          accessibilityLabel={option.label}
        >
          <View
            style={[
              styles.checkbox,
              { borderColor: theme.placeholderColor },
              selected.includes(option.value) && {
                backgroundColor: theme.accentFill,
                borderColor: theme.primaryColor,
              },
            ]}
          >
            {selected.includes(option.value) && (
              <Text style={[styles.checkboxMark, { color: theme.onAccent }]}>✓</Text>
            )}
          </View>
          <Text style={[styles.checkLabel, { color: theme.textColor }]}>
            {option.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
};

const RadioGroup = ({ title, options, selected, onSelect, theme }) => {
  return (
    <View style={styles.groupContainer}>
      <Text
        style={[styles.groupTitle, { color: theme.textColor }]}
        accessibilityRole="header"
      >
        {title}
      </Text>
      {options.map(option => (
        <TouchableOpacity
          key={option.value}
          style={styles.checkItem}
          onPress={() => onSelect(option.value)}
          accessibilityRole="radio"
          accessibilityState={{ checked: selected === option.value }}
        >
          <View
            style={[
              styles.radio,
              { borderColor: theme.placeholderColor },
              selected === option.value && { borderColor: theme.primaryColor },
            ]}
          >
            {selected === option.value && (
              <View
                style={[
                  styles.radioInner,
                  { backgroundColor: theme.primaryColor },
                ]}
              />
            )}
          </View>
          <Text style={[styles.checkLabel, { color: theme.textColor }]}>
            {option.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
};

const ToggleCheckbox = ({ label, checked, onToggle, theme }) => {
  return (
    <TouchableOpacity
      style={styles.checkItem}
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
    >
      <View
        style={[
          styles.checkbox,
          { borderColor: theme.placeholderColor },
          checked && {
            backgroundColor: theme.accentFill,
            borderColor: theme.primaryColor,
          },
        ]}
      >
        {checked && <Text style={[styles.checkboxMark, { color: theme.onAccent }]}>✓</Text>}
      </View>
      <Text style={[styles.checkLabel, { color: theme.textColor }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
};

// Without `onClose` it stands beside the results (Browse, on a wide tablet window) and
// leaves out the close button.
const AdvancedSearchScreen = ({
  currentTheme,
  onClose,
  onSearch,
  savedFilters = {},
  tagMode = { active: false, tagName: null },
}) => {
  const { t } = useTranslation();
  const textScale = useTextScale();
  const { bottom: bottomInset, left: leftInset, right } = useSafeAreaInsets();
  // Beside the results it is not at the left edge of the screen.
  const left = onClose ? leftInset : 0;
  const dialogInsets = useDialogInsets();
  const dialogRoom = { paddingTop: dialogInsets.top, paddingBottom: dialogInsets.bottom };

  const sortOptions = [
    { label: t('screen_advancedSearch_sort_best_match'), value: '_score' },
    {
      label: t('screen_advancedSearch_sort_creator'),
      value: 'authors_to_sort_on',
    },
    { label: t('screen_advancedSearch_sort_title'), value: 'title_to_sort_on' },
    { label: t('screen_advancedSearch_sort_date_posted'), value: 'created_at' },
    {
      label: t('screen_advancedSearch_sort_date_updated'),
      value: 'revised_at',
    },
    { label: t('screen_advancedSearch_sort_word_count'), value: 'word_count' },
    { label: t('screen_advancedSearch_sort_hits'), value: 'hits' },
    { label: t('screen_advancedSearch_sort_kudos'), value: 'kudos_count' },
    {
      label: t('screen_advancedSearch_sort_comments'),
      value: 'comments_count',
    },
    {
      label: t('screen_advancedSearch_sort_bookmarks'),
      value: 'bookmarks_count',
    },
  ];
  const sortDirectionOptions = [
    { label: t('screen_advancedSearch_sort_ascending'), value: 'asc' },
    { label: t('screen_advancedSearch_sort_descending'), value: 'desc' },
  ];
  const ratingOptions = [
    { label: t('screen_advancedSearch_rating_not_rated'), value: '9' },
    { label: t('screen_advancedSearch_rating_general_audiences'), value: '10' },
    { label: t('screen_advancedSearch_rating_teen_and_up'), value: '11' },
    { label: t('screen_advancedSearch_rating_mature'), value: '12' },
    { label: t('screen_advancedSearch_rating_explicit'), value: '13' },
  ];
  const warningOptions = [
    {
      label: t('screen_advancedSearch_warning_creator_chose_not_to_use'),
      value: '14',
    },
    {
      label: t('screen_advancedSearch_warning_graphic_depictions'),
      value: '17',
    },
    {
      label: t('screen_advancedSearch_warning_major_character_death'),
      value: '18',
    },
    {
      label: t('screen_advancedSearch_warning_no_archive_warnings'),
      value: '16',
    },
    { label: t('screen_advancedSearch_warning_rape_noncon'), value: '19' },
    { label: t('screen_advancedSearch_warning_underage_sex'), value: '20' },
  ];
  const categoryOptions = [
    { label: t('screen_advancedSearch_category_ff'), value: '116' },
    { label: t('screen_advancedSearch_category_fm'), value: '22' },
    { label: t('screen_advancedSearch_category_gen'), value: '21' },
    { label: t('screen_advancedSearch_category_mm'), value: '23' },
    { label: t('screen_advancedSearch_category_multi'), value: '2246' },
    { label: t('screen_advancedSearch_category_other'), value: '24' },
  ];
  const crossoverOptions = [
    { label: t('screen_advancedSearch_crossover_include'), value: '' },
    { label: t('screen_advancedSearch_crossover_exclude'), value: 'F' },
    { label: t('screen_advancedSearch_crossover_only'), value: 'T' },
  ];
  const excludeRatingOptions = [
    { label: t('screen_advancedSearch_rating_not_rated'), value: 'Not Rated' },
    {
      label: t('screen_advancedSearch_rating_general_audiences'),
      value: 'General Audiences',
    },
    {
      label: t('screen_advancedSearch_rating_teen_and_up'),
      value: 'Teen And Up Audiences',
    },
    { label: t('screen_advancedSearch_rating_mature'), value: 'Mature' },
    { label: t('screen_advancedSearch_rating_explicit'), value: 'Explicit' },
  ];
  const excludeWarningOptions = [
    {
      label: t('screen_advancedSearch_warning_creator_chose_not_to_use'),
      value: 'Creator Chose Not To Use Archive Warnings',
    },
    {
      label: t('screen_advancedSearch_warning_graphic_depictions'),
      value: 'Graphic Depictions Of Violence',
    },
    {
      label: t('screen_advancedSearch_warning_major_character_death'),
      value: 'Major Character Death',
    },
    {
      label: t('screen_advancedSearch_warning_no_archive_warnings'),
      value: 'No Archive Warnings Apply',
    },
    {
      label: t('screen_advancedSearch_warning_rape_noncon'),
      value: 'Rape/Non-Con',
    },
    {
      label: t('screen_advancedSearch_warning_underage_sex'),
      value: 'Underage Sex',
    },
  ];
  const completionOptions = [
    { label: t('screen_advancedSearch_completion_all'), value: '' },
    { label: t('screen_advancedSearch_completion_complete_only'), value: 'T' },
    { label: t('screen_advancedSearch_completion_wip_only'), value: 'F' },
  ];
  const languageOptions = [
    { label: t('screen_advancedSearch_language_any'), value: '' },
    { label: 'English', value: 'en' },
    { label: 'Español', value: 'es' },
    { label: 'Français', value: 'fr' },
    { label: 'Deutsch', value: 'de' },
    { label: 'Português brasileiro', value: 'ptBR' },
    { label: 'Português europeu', value: 'ptPT' },
    { label: '日本語', value: 'ja' },
    { label: '中文-普通话 國語', value: 'zh' },
    { label: '한국어', value: 'ko' },
    { label: 'Русский', value: 'ru' },
    { label: 'Italiano', value: 'it' },
    { label: 'العربية', value: 'ar' },
    { label: 'Nederlands', value: 'nl' },
    { label: 'Polski', value: 'pl' },
    { label: 'Türkçe', value: 'tr' },
    { label: 'Tiếng Việt', value: 'vi' },
    { label: 'Bahasa Indonesia', value: 'id' },
    { label: 'ไทย', value: 'th' },
    { label: 'فارسی', value: 'fa' },
    { label: 'עברית', value: 'he' },
    { label: 'हिन्दी', value: 'hi' },
    { label: 'বাংলা', value: 'bn' },
    { label: 'Filipino', value: 'fil' },
    { label: 'українська', value: 'uk' },
    { label: 'ελληνικά', value: 'el' },
    { label: 'Română', value: 'ro' },
    { label: 'magyar', value: 'hu' },
    { label: 'Svenska', value: 'sv' },
    { label: 'Čeština', value: 'cs' },
    { label: 'Dansk', value: 'da' },
    { label: 'suomi', value: 'fi' },
    { label: 'Norsk', value: 'no' },
    { label: 'Bahasa Malaysia', value: 'ms' },
    { label: 'Hrvatski', value: 'hr' },
    { label: 'Català', value: 'ca' },
    { label: 'Eesti', value: 'et' },
    { label: 'Slovenčina', value: 'sk' },
    { label: 'Afrikaans', value: 'afr' },
    { label: 'Български', value: 'bg' },
    { label: 'Latviešu', value: 'lv' },
    { label: 'Lietuvių', value: 'lt' },
    { label: 'Slovenščina', value: 'slv' },
    { label: 'Srpski', value: 'sr' },
    { label: 'Kiswahili', value: 'sw' },
    { label: 'Kurdî', value: 'ku' },
    { label: 'اردو', value: 'urd' },
    { label: 'தமிழ்', value: 'ta' },
    { label: 'తెలుగు', value: 'tel' },
    { label: 'ਪੰਜਾਬੀ', value: 'pa' },
    { label: 'മലയാളം', value: 'ml' },
    { label: 'ქართული', value: 'kat' },
    { label: 'հայերեն', value: 'hy' },
    { label: 'Kreyòl ayisyen', value: 'ht' },
    { label: 'Gaeilge', value: 'ga' },
    { label: 'Cymraeg', value: 'cy' },
    { label: 'Asturianu', value: 'ast' },
    { label: 'Euskara', value: 'eu' },
    { label: 'Galego', value: 'gl' },
    { label: 'Brezhoneg', value: 'br' },
    { label: 'Esperanto', value: 'eo' },
    { label: 'American Sign Language', value: 'ase' },
    { label: 'British Sign Language', value: 'bfi' },
    { label: 'Langue des signes québécoise', value: 'fcs' },
    { label: '中文-广东话 粵語', value: 'yue' },
    { label: '中文-闽南话 臺語', value: 'nan' },
    { label: '中文-客家话', value: 'hak' },
    { label: '中文-吴语', value: 'wuu' },
    { label: 'ʻŌlelo Hawaiʻi', value: 'haw' },
    { label: 'te reo Māori', value: 'mri' },
    { label: 'Chinuk Wawa', value: 'chn' },
    { label: 'Anishinaabemowin', value: 'oji' },
    { label: 'Diné bizaad', value: 'nav' },
    { label: 'Lingua latina', value: 'la' },
    { label: 'Eald Englisċ', value: 'ang' },
    { label: 'tlhIngan-Hol', value: 'tlh' },
    { label: 'Quenya', value: 'qya' },
    { label: 'Sindarin', value: 'sjn' },
    { label: 'toki pona', value: 'tok' },
    { label: 'Volapük', value: 'vol' },
    { label: 'af Soomaali', value: 'so' },
    { label: 'Aynu itak | アイヌ イタㇰ', value: 'ain' },
    { label: '𒀝𒅗𒁺𒌑', value: 'akk' },
    { label: 'አማርኛ', value: 'amh' },
    { label: '𓂋𓏺𓈖 𓆎𓅓𓏏𓊖', value: 'egy' },
    { label: 'ܐܪܡܝܐ | ארמיא', value: 'arc' },
    { label: 'Azərbaycan dili | آذربایجان دیلی', value: 'azj' },
    { label: 'Basa Jawa', value: 'jv' },
    { label: 'Башҡорт теле', value: 'ba' },
    { label: 'беларуская', value: 'be' },
    { label: 'Boarisch', value: 'bar' },
    { label: 'Bosanski', value: 'bos' },
    { label: 'Буряад хэлэн | ᠪᠤᠷᠢᠶᠠᠳ ᠮᠣᠩᠭᠣᠯ ᠬᠡᠯᠡ', value: 'bua' },
    { label: 'Cebuano', value: 'ceb' },
    { label: 'къырымтатар тили | qırımtatar tili', value: 'crh' },
    { label: 'Creolese', value: 'gyn' },
    { label: 'Hausa | هَرْشَن هَوْسَ', value: 'hau' },
    { label: 'Interlingua', value: 'ia' },
    { label: 'isiZulu', value: 'zu' },
    { label: 'Íslenska', value: 'is' },
    { label: 'Kalaallisut', value: 'kal' },
    { label: 'Хальмг Өөрдин келн', value: 'xal' },
    { label: 'ಕನ್ನಡ', value: 'kan' },
    { label: 'Kernewek', value: 'cor' },
    { label: 'ភាសាខ្មែរ', value: 'khm' },
    { label: 'Khuzdul', value: 'qkz' },
    { label: 'Кыргызча', value: 'kir' },
    { label: 'Lëtzebuergesch', value: 'lb' },
    { label: 'македонски', value: 'mk' },
    { label: 'Malti', value: 'mt' },
    { label: 'ᠮᠠᠨᠵᡠ ᡤᡳᠰᡠᠨ', value: 'mnc' },
    { label: "Mando'a", value: 'qmd' },
    { label: 'मराठी', value: 'mr' },
    { label: 'Mikisúkî', value: 'mik' },
    { label: 'ᠮᠣᠩᠭᠣᠯ ᠪᠢᠴᠢᠭ᠌ | Монгол Кирилл үсэг', value: 'mon' },
    { label: 'မြန်မာဘာသာ', value: 'my' },
    { label: 'Эрзянь кель', value: 'myv' },
    { label: 'Nāhuatl', value: 'nah' },
    { label: 'Nawat', value: 'ppl' },
    { label: 'Нохчийн мотт', value: 'ce' },
    { label: 'O’odham Ñiok', value: 'ood' },
    { label: 'لسان عثمانى', value: 'ota' },
    { label: 'پښتو', value: 'ps' },
    { label: 'Plattdüütsch', value: 'nds' },
    { label: 'Pulaar', value: 'fuc' },
    { label: 'qazaqşa | қазақша', value: 'kaz' },
    { label: 'Uncategorized Constructed Languages', value: 'qlq' },
    { label: 'RRomani Ćhib', value: 'rom' },
    { label: 'Sámi', value: 'smi' },
    { label: 'саха тыла', value: 'sah' },
    { label: 'Scots', value: 'sco' },
    { label: 'Shqip', value: 'sq' },
    { label: 'සිංහල', value: 'si' },
    { label: 'Slověnьskъ Językъ', value: 'sla' },
    { label: 'Sprēkō Þiudiskō', value: 'gem' },
    { label: 'татар теле', value: 'tat' },
    { label: 'ትግርኛ', value: 'tir' },
    { label: 'Thermian', value: 'tqx' },
    { label: 'བོད་སྐད་', value: 'bod' },
    { label: 'ϯⲙⲉⲧⲣⲉⲙⲛ̀ⲭⲏⲙⲓ', value: 'cop' },
    { label: 'Trinidadian Creole', value: 'trf' },
    { label: 'τσακώνικα', value: 'tsd' },
    { label: 'ᏣᎳᎩ ᎦᏬᏂᎯᏍᏗ', value: 'chr' },
    { label: 'Unangam Tunuu', value: 'ale' },
    { label: 'ئۇيغۇر تىلى', value: 'uig' },
    { label: 'יידיש', value: 'yi' },
    { label: 'maayaʼ tʼàan', value: 'yua' },
    { label: '𒅴𒂠', value: 'sux' },
    { label: '𐌲𐌿𐍄𐌹𐍃𐌺𐌰', value: 'got' },
    { label: 'Furlan', value: 'fur' },
    { label: 'Friisk', value: 'frr' },
    { label: 'Frysk', value: 'fry' },
    { label: 'Gàidhlig', value: 'gd' },
    { label: 'Finuʼ Chamorro', value: 'cha' },
  ];

  const stringToItems = str =>
    str
      ? str
          .split(',')
          .map((name, index) => ({ id: `${name}-${index}`, name: name.trim() }))
      : [];

  const normalizeItems = items => {
    if (!Array.isArray(items)) return [];
    return items
      .map((item, index) => {
        if (typeof item === 'string') {
          const name = item.trim();
          return name ? { id: `${name}-${index}`, name } : null;
        }
        if (item && typeof item === 'object') {
          const name = (item.name ?? '').toString().trim();
          if (!name) return null;
          const id = item.id ?? `${name}-${index}`;
          return { id, name };
        }
        return null;
      })
      .filter(Boolean);
  };

  const [restoredCanonicalTag, setRestoredCanonicalTag] = useState(
    tagMode.active ? tagMode.tagName : null,
  );
  const [canonicalTagDismissed, setCanonicalTagDismissed] = useState(false);

  const activeCanonicalTag = canonicalTagDismissed
    ? null
    : restoredCanonicalTag;

  const form = useRef(null);
  const formOffset = useRef(0);
  const onFormScroll = useCallback(event => {
    formOffset.current = event.nativeEvent.contentOffset.y;
  }, []);
  const [kept] = useState(() => new Map());
  // Drawn anew for another text size, the form goes back to about where it was.
  const drawnScale = useRef(textScale);
  useEffect(() => {
    if (!IS_TABLET || drawnScale.current === textScale) return undefined;
    const y = (formOffset.current * textScale) / drawnScale.current;
    drawnScale.current = textScale;
    const frame = requestAnimationFrame(() => form.current?.scrollTo({ y, animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [textScale]);
  const bringToTop = useCallback(field => {
    form.current?.getNativeScrollRef()?.measureInWindow((_x, top) =>
      field?.measureInWindow((_fieldX, fieldTop) =>
        form.current?.scrollTo({ y: Math.max(0, formOffset.current + fieldTop - top - LABEL_ROOM) }),
      ),
    );
  }, []);

  const [presets, setPresets] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showPresetModal, setShowPresetModal] = useState(false);

  const [presetName, setPresetName] = useState('');
  const [presetExists, setPresetExists] = useState();
  const trimmedPresetName = presetName.trim();

  useEffect(() => {
    containsPreset(trimmedPresetName).then(setPresetExists);
    // Asked again when the dialog opens: the name may have been saved since.
  }, [trimmedPresetName, showAddModal]);

  const [anyField, setAnyField] = useState(
    savedFilters['work_search[query]'] || '',
  );
  const [title, setTitle] = useState(savedFilters['work_search[title]'] || '');
  const [creator, setCreator] = useState(
    savedFilters['work_search[creators]'] || '',
  );
  const [date, setDate] = useState(
    savedFilters['work_search[revised_at]'] || '',
  );
  const [completionStatus, setCompletionStatus] = useState(
    savedFilters['work_search[complete]'] || '',
  );
  const [crossoverStatus, setCrossoverStatus] = useState(
    savedFilters['work_search[crossover]'] || '',
  );
  const [singleChapter, setSingleChapter] = useState(
    savedFilters['work_search[single_chapter]'] === '1',
  );
  const [wordCount, setWordCount] = useState(
    savedFilters['work_search[word_count]'] || '',
  );
  const [language, setLanguage] = useState(
    savedFilters['work_search[language_id]'] || '',
  );

  const [fandoms, setFandoms] = useState(
    stringToItems(savedFilters['work_search[fandom_names]']),
  );
  const [rating, setRating] = useState(
    savedFilters['work_search[rating_ids]'] || '',
  );
  const [warnings, setWarnings] = useState(
    savedFilters['work_search[archive_warning_ids][]'] || [],
  );
  const [categories, setCategories] = useState(
    savedFilters['work_search[category_ids][]'] || [],
  );
  const [characters, setCharacters] = useState(
    stringToItems(savedFilters['work_search[character_names]']),
  );
  const [relationships, setRelationships] = useState(
    stringToItems(savedFilters['work_search[relationship_names]']),
  );
  const [additionalTags, setAdditionalTags] = useState(
    stringToItems(savedFilters['work_search[freeform_names]']),
  );

  const [excludedFandoms, setExcludedFandoms] = useState([]);
  const [excludedCharacters, setExcludedCharacters] = useState([]);
  const [excludedRelationships, setExcludedRelationships] = useState([]);
  const [excludedAdditionalTags, setExcludedAdditionalTags] = useState(
    stringToItems(savedFilters['work_search[excluded_tag_names]']),
  );
  const [excludedRatings, setExcludedRatings] = useState([]);
  const [excludedWarnings, setExcludedWarnings] = useState([]);

  const [hits, setHits] = useState(savedFilters['work_search[hits]'] || '');
  const [kudos, setKudos] = useState(
    savedFilters['work_search[kudos_count]'] || '',
  );
  const [comments, setComments] = useState(
    savedFilters['work_search[comments_count]'] || '',
  );
  const [bookmarks, setBookmarks] = useState(
    savedFilters['work_search[bookmarks_count]'] || '',
  );

  const [sortBy, setSortBy] = useState(
    savedFilters['work_search[sort_column]'] || 'revised_at',
  );
  const [sortDirection, setSortDirection] = useState(
    savedFilters['work_search[sort_direction]'] || 'desc',
  );

  useEffect(() => {
    if (
      //This is fucking bad but it works really well so i'm not changing it
      anyField !== '' ||
      title !== '' ||
      creator !== '' ||
      date !== '' ||
      completionStatus !== '' ||
      crossoverStatus !== '' ||
      singleChapter !== false ||
      wordCount !== '' ||
      language !== '' ||
      fandoms.length !== 0 ||
      rating !== '' ||
      warnings.length !== 0 ||
      categories.length !== 0 ||
      characters.length !== 0 ||
      relationships.length !== 0 ||
      additionalTags.length !== 0 ||
      excludedFandoms.length !== 0 ||
      excludedCharacters.length !== 0 ||
      excludedRelationships.length !== 0 ||
      excludedAdditionalTags.length !== 0 ||
      excludedRatings.length !== 0 ||
      excludedWarnings.length !== 0 ||
      hits !== '' ||
      kudos !== '' ||
      comments !== '' ||
      bookmarks !== '' ||
      sortBy !== 'revised_at' ||
      sortDirection !== 'desc'
    ) {
      console.log('Filters applied, skipping loading temporary preset');
    } else {
      loadTempPreset();
    }
    loadPresetsFromStorage();
  }, []);

  useEffect(() => {
     const events = DeviceEventEmitter.addListener('tempPreset', p => {
       loadTempPreset();
     });

    return () => events.remove();
  }, []);

  useEffect(() => {
    //TODO: Fix this properly, this is a half backed fix but it works okay ?
    if (!sortDirection) {
      setSortDirection('desc');
    }
    if (!sortBy) {
      setSortBy('_score');
    }
  }, [sortBy, sortDirection]);

  const loadPresetsFromStorage = async () => {
    try {
      const loadedPresets = await getAllPresets();
      setPresets(loadedPresets);
      console.log(loadedPresets);
    } catch (error) {
      console.error('Error loading presets:', error);
    }
  };

  const handleSearch = useCallback(() => {
    const filters = {};
    const itemsToString = items => items.map(item => item.name).join(',');

    saveTempPreset();

    if (anyField) filters['work_search[query]'] = anyField;
    if (title) filters['work_search[title]'] = title;
    if (creator) filters['work_search[creators]'] = creator;
    if (date) filters['work_search[revised_at]'] = date;
    if (completionStatus) filters['work_search[complete]'] = completionStatus;
    if (crossoverStatus) filters['work_search[crossover]'] = crossoverStatus;
    if (singleChapter) filters['work_search[single_chapter]'] = '1';
    if (wordCount) filters['work_search[word_count]'] = wordCount;
    if (language) filters['work_search[language_id]'] = language;

    if (fandoms.length > 0)
      filters['work_search[fandom_names]'] = itemsToString(fandoms);
    if (rating) filters['work_search[rating_ids]'] = rating;
    if (warnings.length > 0)
      filters['work_search[archive_warning_ids][]'] = warnings;
    if (categories.length > 0)
      filters['work_search[category_ids][]'] = categories;
    if (characters.length > 0)
      filters['work_search[character_names]'] = itemsToString(characters);
    if (relationships.length > 0)
      filters['work_search[relationship_names]'] = itemsToString(relationships);
    if (additionalTags.length > 0)
      filters['work_search[freeform_names]'] = itemsToString(additionalTags);

    const allExcluded = [
      ...excludedFandoms,
      ...excludedCharacters,
      ...excludedRelationships,
      ...excludedAdditionalTags,
      ...excludedRatings.map(name => ({ name })),
      ...excludedWarnings.map(name => ({ name })),
    ];
    if (allExcluded.length > 0)
      filters['work_search[excluded_tag_names]'] = itemsToString(allExcluded);

    if (hits) filters['work_search[hits]'] = hits;
    if (kudos) filters['work_search[kudos_count]'] = kudos;
    if (comments) filters['work_search[comments_count]'] = comments;
    if (bookmarks) filters['work_search[bookmarks_count]'] = bookmarks;

    filters['work_search[sort_column]'] = sortBy;
    filters['work_search[sort_direction]'] = sortDirection;

    onSearch(filters, activeCanonicalTag);
  }, [
    anyField,
    title,
    creator,
    date,
    completionStatus,
    crossoverStatus,
    singleChapter,
    wordCount,
    language,
    fandoms,
    rating,
    warnings,
    categories,
    characters,
    relationships,
    additionalTags,
    excludedFandoms,
    excludedCharacters,
    excludedRelationships,
    excludedAdditionalTags,
    excludedRatings,
    excludedWarnings,
    hits,
    kudos,
    comments,
    bookmarks,
    sortBy,
    sortDirection,
    onSearch,
    tagMode,
    activeCanonicalTag,
  ]);

  function addPreset() {
    if (!trimmedPresetName) return;
    savePreset(trimmedPresetName);
    setShowAddModal(false);
  }

  async function savePreset(name) {
    const newPreset = {
      name: name,
      timestamp: Date.now(),
      preset: {
        anyField,
        title,
        creator,
        date,
        completionStatus,
        crossoverStatus,
        singleChapter,
        wordCount,
        language,
        fandoms,
        rating,
        warnings,
        categories,
        characters,
        relationships,
        additionalTags,
        excludedFandoms,
        excludedCharacters,
        excludedRelationships,
        excludedAdditionalTags,
        excludedRatings,
        excludedWarnings,
        hits,
        kudos,
        comments,
        bookmarks,
        sortBy,
        sortDirection,
        canonicalTagName: activeCanonicalTag,
      },
    };

    await pushJsonPreset(newPreset);
    await loadPresetsFromStorage();
  }

  async function saveTempPreset() {
    const newPreset = {
      timestamp: Date.now(),
      preset: {
        anyField,
        title,
        creator,
        date,
        completionStatus,
        crossoverStatus,
        singleChapter,
        wordCount,
        language,
        fandoms,
        rating,
        warnings,
        categories,
        characters,
        relationships,
        additionalTags,
        excludedFandoms,
        excludedCharacters,
        excludedRelationships,
        excludedAdditionalTags,
        excludedRatings,
        excludedWarnings,
        hits,
        kudos,
        comments,
        bookmarks,
        sortBy,
        sortDirection,
        canonicalTagName: activeCanonicalTag,
      },
    };

    await setTempPreset(newPreset);
  }

  async function loadTempPreset() {
    let presetToLoad;
    try {
      presetToLoad = await getTempPreset();
    } catch (error) {
      console.error('Error loading temporary preset:', error);
      return;
    }

    if (!presetToLoad || !presetToLoad.preset) {
      return;
    }

    console.log('Preset: ', presetToLoad);

    setAnyField(presetToLoad.preset.anyField || '');
    setTitle(presetToLoad.preset.title || '');
    setCreator(presetToLoad.preset.creator || '');
    setDate(presetToLoad.preset.date || '');
    setCompletionStatus(presetToLoad.preset.completionStatus || '');
    setCrossoverStatus(presetToLoad.preset.crossoverStatus || '');
    setSingleChapter(presetToLoad.preset.singleChapter || false);
    setWordCount(presetToLoad.preset.wordCount || '');
    setLanguage(presetToLoad.preset.language || '');

    setFandoms(normalizeItems(presetToLoad.preset.fandoms));
    setRating(presetToLoad.preset.rating || '');
    setWarnings(presetToLoad.preset.warnings || []);
    setCategories(presetToLoad.preset.categories || []);
    setCharacters(normalizeItems(presetToLoad.preset.characters));
    setRelationships(normalizeItems(presetToLoad.preset.relationships));
    setAdditionalTags(normalizeItems(presetToLoad.preset.additionalTags));
    setExcludedFandoms(normalizeItems(presetToLoad.preset.excludedFandoms));
    setExcludedCharacters(
      normalizeItems(presetToLoad.preset.excludedCharacters),
    );
    setExcludedRelationships(
      normalizeItems(presetToLoad.preset.excludedRelationships),
    );
    setExcludedAdditionalTags(
      normalizeItems(
        presetToLoad.preset.excludedAdditionalTags ||
          presetToLoad.preset.excludedTags,
      ),
    );
    setExcludedRatings(presetToLoad.preset.excludedRatings || []);
    setExcludedWarnings(presetToLoad.preset.excludedWarnings || []);
    setRestoredCanonicalTag(presetToLoad.preset.canonicalTagName || null);
    setCanonicalTagDismissed(false);

    setHits(presetToLoad.preset.hits || '');
    setKudos(presetToLoad.preset.kudos || '');
    setComments(presetToLoad.preset.comments || '');
    setBookmarks(presetToLoad.preset.bookmarks || '');
    setSortBy(presetToLoad.preset.sortBy || '');
    setSortDirection(presetToLoad.preset.sortDirection || '');

    setPresetName(presetToLoad.name || '');
  }

  function loadPreset(presetToLoad) {
    setAnyField(presetToLoad.preset.anyField || '');
    setTitle(presetToLoad.preset.title || '');
    setCreator(presetToLoad.preset.creator || '');
    setDate(presetToLoad.preset.date || '');
    setCompletionStatus(presetToLoad.preset.completionStatus || '');
    setCrossoverStatus(presetToLoad.preset.crossoverStatus || '');
    setSingleChapter(presetToLoad.preset.singleChapter || false);
    setWordCount(presetToLoad.preset.wordCount || '');
    setLanguage(presetToLoad.preset.language || '');

    setFandoms(normalizeItems(presetToLoad.preset.fandoms));
    setRating(presetToLoad.preset.rating || '');
    setWarnings(presetToLoad.preset.warnings || []);
    setCategories(presetToLoad.preset.categories || []);
    setCharacters(normalizeItems(presetToLoad.preset.characters));
    setRelationships(normalizeItems(presetToLoad.preset.relationships));
    setAdditionalTags(normalizeItems(presetToLoad.preset.additionalTags));
    setExcludedFandoms(normalizeItems(presetToLoad.preset.excludedFandoms));
    setExcludedCharacters(
      normalizeItems(presetToLoad.preset.excludedCharacters),
    );
    setExcludedRelationships(
      normalizeItems(presetToLoad.preset.excludedRelationships),
    );
    setExcludedAdditionalTags(
      normalizeItems(
        presetToLoad.preset.excludedAdditionalTags ||
          presetToLoad.preset.excludedTags,
      ),
    );
    setExcludedRatings(presetToLoad.preset.excludedRatings || []);
    setExcludedWarnings(presetToLoad.preset.excludedWarnings || []);
    setRestoredCanonicalTag(presetToLoad.preset.canonicalTagName || null);
    setCanonicalTagDismissed(false);

    setHits(presetToLoad.preset.hits || '');
    setKudos(presetToLoad.preset.kudos || '');
    setComments(presetToLoad.preset.comments || '');
    setBookmarks(presetToLoad.preset.bookmarks || '');
    setSortBy(presetToLoad.preset.sortBy || '');
    setSortDirection(presetToLoad.preset.sortDirection || '');

    setPresetName(presetToLoad.name || '');
  }

  const deletePreset = async index => {
    await removePreset(index);
    await loadPresetsFromStorage();
  };

  return (
    // This panel opens under TopBar, which already clears the status bar, and
    // covers the bottom navigation, so the list's end needs the inset, and the sides do
    // when the phone is turned.
    <View
      key={textScale}
      style={[
        styles.screen,
        { backgroundColor: currentTheme.backgroundColor, paddingLeft: left, paddingRight: right },
      ]}
    >
      {/* Add preset modal */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={showAddModal}
        onRequestClose={() => setShowAddModal(!showAddModal)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modal}
          onAccessibilityEscape={() => setShowAddModal(false)}
        >
          <View
            style={[
              styles.modalBg,
              {
                backgroundColor: currentTheme.cardBackground,
                borderColor: currentTheme.borderColor,
              },
            ]}
          >
            <View
              style={[
                styles.header,
                { borderBottomColor: currentTheme.borderColor },
              ]}
            >
              <Text
                style={[styles.headerTitle, { color: currentTheme.textColor }]}
                accessibilityRole="header"
              >
                {t('screen_advancedSearch_save_preset_modal_title')}
              </Text>
              <TouchableOpacity
                onPress={() => setShowAddModal(false)}
                accessibilityRole="button"
                accessibilityLabel={t('general_close')}
              >
                <Icon
                  style={[styles.icon, { color: currentTheme.iconColor }]}
                  name={'close'}
                />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled">
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: currentTheme.textColor }]}>
                  {t('screen_advancedSearch_preset_name_label')}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      color: currentTheme.textColor,
                      borderColor: currentTheme.borderColor,
                      backgroundColor: currentTheme.inputBackground,
                    },
                  ]}
                  placeholder={t(
                    'screen_advancedSearch_preset_name_placeholder',
                  )}
                  placeholderTextColor={currentTheme.placeholderColor}
                  accessibilityLabel={t('screen_advancedSearch_preset_name_label')}
                  value={presetName}
                  onChangeText={setPresetName}
                  returnKeyType="done"
                  onSubmitEditing={addPreset}
                />
              </View>
              <TouchableOpacity
                style={[
                  styles.modalButton,
                  { backgroundColor: currentTheme.accentFill },
                  !trimmedPresetName && styles.disabledButton,
                ]}
                disabled={!trimmedPresetName}
                onPress={addPreset}
                accessibilityRole="button"
              >
                <Text style={[styles.buttonText, { color: currentTheme.onAccent }]}>
                  {presetExists
                    ? t('screen_advancedSearch_update_button')
                    : t('screen_advancedSearch_add_button')}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Preset modal */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={showPresetModal}
        onRequestClose={() => setShowPresetModal(!showPresetModal)}
      >
        <View
          style={[styles.modal, dialogRoom]}
          onAccessibilityEscape={() => setShowPresetModal(false)}
        >
          <View
            style={[
              styles.modalBg,
              {
                backgroundColor: currentTheme.cardBackground,
                borderColor: currentTheme.borderColor,
              },
            ]}
          >
            <View
              style={[
                styles.header,
                { borderBottomColor: currentTheme.borderColor },
              ]}
            >
              <Text
                style={[styles.headerTitle, { color: currentTheme.textColor }]}
                accessibilityRole="header"
              >
                {t('screen_advancedSearch_presets_button')}
              </Text>
              <TouchableOpacity
                onPress={() => setShowPresetModal(false)}
                accessibilityRole="button"
                accessibilityLabel={t('general_close')}
              >
                <Icon
                  style={[styles.icon, { color: currentTheme.iconColor }]}
                  name={'close'}
                />
              </TouchableOpacity>
            </View>
            <View style={[styles.modalContent, styles.modalScroll]}>
              <ScrollView>
                {presets.map((p, index) => (
                  <TouchableOpacity
                    key={index}
                    onPress={() => {
                      loadPreset(presets[index]);
                      setShowPresetModal(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={p.name}
                    accessibilityActions={[
                      { name: 'delete', label: t('general_delete') },
                    ]}
                    onAccessibilityAction={event => {
                      if (event.nativeEvent.actionName === 'delete') {
                        deletePreset(index);
                      }
                    }}
                  >
                    <View
                      style={[
                        styles.modalPresetObject,
                        {
                          backgroundColor: currentTheme.inputBackground,
                          borderColor: currentTheme.borderColor,
                        },
                      ]}
                    >
                      <Text style={[{ color: currentTheme.textColor }]}>
                        {p.name}
                      </Text>
                      <TouchableOpacity
                        onPress={() => deletePreset(index)}
                        accessibilityRole="button"
                        accessibilityLabel={`${t('general_delete')} ${p.name}`}
                      >
                        <Icon
                          style={[
                            styles.iconDelete,
                            { color: currentTheme.warningTextColor },
                          ]}
                          name={'delete'}
                        />
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                ))}
                {presets.length === 0 && (
                  <Text style={[{ color: currentTheme.textColor }]}>
                    {t('screen_advancedSearch_no_presets')}
                  </Text>
                )}
              </ScrollView>
            </View>
          </View>
        </View>
      </Modal>

      <View style={[styles.panelHeader, { borderBottomColor: currentTheme.borderColor }]}>
        <View style={[styles.header, styles.panelHeaderRow, column, IS_TABLET && styles.tabletHeader]}>
          <Text
            style={[
              styles.headerTitle,
              { color: currentTheme.textColor },
              IS_TABLET && styles.tabletHeaderTitle,
            ]}
            accessibilityRole="header"
          >
            {t('screen_advancedSearch_title')}
          </Text>
          <TouchableOpacity onPress={() => setShowPresetModal(true)} accessibilityRole="button">
            <Text
              style={[styles.closeButton, { color: currentTheme.primaryColor }]}
            >
              {t('screen_advancedSearch_presets_button')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setShowAddModal(true)} accessibilityRole="button">
            <Text
              style={[styles.closeButton, { color: currentTheme.primaryColor }]}
            >
              {t('screen_advancedSearch_save_button')}
            </Text>
          </TouchableOpacity>
          {onClose && (
            <TouchableOpacity onPress={onClose} accessibilityRole="button">
              <Text
                style={[styles.closeButton, { color: currentTheme.primaryColor }]}
              >
                {t('screen_advancedSearch_close_button')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <Kept.Provider value={kept}>
      <BringToTop.Provider value={IS_TABLET ? bringToTop : undefined}>
      <ScrollView
        ref={form}
        onScroll={IS_TABLET ? onFormScroll : undefined}
        scrollEventThrottle={100}
        style={styles.container}
        contentContainerStyle={[
          styles.contentContainer,
          // Beside the results the bottom navigation lies over its end.
          { paddingBottom: (onClose ? 16 : 100) + bottomInset },
          column,
        ]}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
      >
        {activeCanonicalTag ? (
          <View
            style={[
              styles.canonicalTagBanner,
              {
                backgroundColor: currentTheme.primaryColor + '22',
                borderColor: currentTheme.primaryColor,
              },
            ]}
          >
            <Icon
              name="local-offer"
              size={14}
              style={{ color: currentTheme.primaryColor, marginRight: 6 }}
            />
            <Text
              style={[
                styles.canonicalTagBannerText,
                { color: currentTheme.primaryColor, flex: 1 },
              ]}
            >
              {t('screen_advancedSearch_canonical_tag_banner', {
                tag: activeCanonicalTag,
              })}
            </Text>
            <TouchableOpacity
              onPress={() => setCanonicalTagDismissed(true)}
              style={styles.canonicalTagDismiss}
              accessibilityRole="button"
              accessibilityLabel={t('screen_advancedSearch_remove_canonical_tag', {
                tag: activeCanonicalTag,
              })}
            >
              <Icon
                name="close"
                size={14}
                style={{ color: currentTheme.primaryColor }}
              />
            </TouchableOpacity>
          </View>
        ) : (
          <View
            style={[
              styles.canonicalTagBanner,
              {
                backgroundColor: currentTheme.warningMessageBackground,
                borderColor: currentTheme.warningMessageTextColor,
              },
            ]}
          >
            <Icon
              name="local-offer"
              size={14}
              style={{
                color: currentTheme.warningMessageTextColor,
                marginRight: 6,
              }}
            />
            <Text
              style={[
                styles.canonicalTagBannerText,
                { color: currentTheme.warningMessageTextColor, flex: 1 },
              ]}
            >
              {t('screen_advancedSearch_no_canonical_tag_banner')}
            </Text>
          </View>
        )}

        <FilterSection
          title={t('screen_advancedSearch_filter_work_info')}
          theme={currentTheme}
          defaultOpen={true}
        >
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_any_field')}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: currentTheme.textColor,
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
              placeholder={t('screen_advancedSearch_placeholder_any_field')}
              placeholderTextColor={currentTheme.placeholderColor}
              accessibilityLabel={t('screen_advancedSearch_label_any_field')}
              value={anyField}
              onChangeText={setAnyField}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_title')}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: currentTheme.textColor,
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
              placeholder={t('screen_advancedSearch_placeholder_title')}
              placeholderTextColor={currentTheme.placeholderColor}
              accessibilityLabel={t('screen_advancedSearch_label_title')}
              value={title}
              onChangeText={setTitle}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_creator')}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: currentTheme.textColor,
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
              placeholder={t('screen_advancedSearch_placeholder_creator')}
              placeholderTextColor={currentTheme.placeholderColor}
              accessibilityLabel={t('screen_advancedSearch_label_creator')}
              value={creator}
              onChangeText={setCreator}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_date')}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: currentTheme.textColor,
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
              placeholder={t('screen_advancedSearch_placeholder_date')}
              placeholderTextColor={currentTheme.placeholderColor}
              accessibilityLabel={t('screen_advancedSearch_label_date')}
              value={date}
              onChangeText={setDate}
            />
          </View>
          <RadioGroup
            title={t('screen_advancedSearch_label_completion_status')}
            options={completionOptions}
            selected={completionStatus}
            onSelect={setCompletionStatus}
            theme={currentTheme}
          />
          <RadioGroup
            title={t('screen_advancedSearch_label_crossovers')}
            options={crossoverOptions}
            selected={crossoverStatus}
            onSelect={setCrossoverStatus}
            theme={currentTheme}
          />
          <View style={styles.groupContainer}>
            <ToggleCheckbox
              label={t('screen_advancedSearch_label_single_chapter')}
              checked={singleChapter}
              onToggle={() => setSingleChapter(!singleChapter)}
              theme={currentTheme}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_word_count')}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: currentTheme.textColor,
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
              placeholder={t('screen_advancedSearch_placeholder_word_count')}
              placeholderTextColor={currentTheme.placeholderColor}
              accessibilityLabel={t('screen_advancedSearch_label_word_count')}
              value={wordCount}
              onChangeText={setWordCount}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_language')}
            </Text>
            <View
              style={[
                styles.CustomDropdownContainer,
                {
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
            >
              <CustomDropdown
                theme={currentTheme}
                selectedValue={language}
                onValueChange={itemValue => setLanguage(itemValue)}
                style={{ color: currentTheme.textColor }}
                dropdownIconColor={currentTheme.textColor}
                accessibilityLabel={t('screen_advancedSearch_label_language')}
              >
                {languageOptions.map(opt => (
                  <CustomDropdown.Item
                    key={opt.value}
                    label={opt.label}
                    value={opt.value}
                  />
                ))}
              </CustomDropdown>
            </View>
          </View>
        </FilterSection>

        <FilterSection
          title={t('screen_advancedSearch_filter_work_tags')}
          theme={currentTheme}
        >
          <AutocompleteInput
            label={t('screen_advancedSearch_label_fandoms')}
            placeholder={t('screen_advancedSearch_placeholder_fandoms')}
            fetchSuggestions={fetchFandomSuggestions}
            selectedItems={fandoms}
            onItemsChange={setFandoms}
            theme={currentTheme}
          />
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_rating')}
            </Text>
            <View
              style={[
                styles.CustomDropdownContainer,
                {
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
            >
              <CustomDropdown
                theme={currentTheme}
                selectedValue={rating}
                onValueChange={itemValue => setRating(itemValue)}
                style={{ color: currentTheme.textColor }}
                dropdownIconColor={currentTheme.textColor}
                accessibilityLabel={t('screen_advancedSearch_label_rating')}
              >
                <CustomDropdown.Item
                  label={t('screen_advancedSearch_rating_any')}
                  value=""
                />
                {ratingOptions.map(opt => (
                  <CustomDropdown.Item
                    key={opt.value}
                    label={opt.label}
                    value={opt.value}
                  />
                ))}
              </CustomDropdown>
            </View>
          </View>
          <CheckboxGroup
            title={t('screen_advancedSearch_label_warnings')}
            options={warningOptions}
            selected={warnings}
            onSelect={setWarnings}
            theme={currentTheme}
          />
          <CheckboxGroup
            title={t('screen_advancedSearch_label_categories')}
            options={categoryOptions}
            selected={categories}
            onSelect={setCategories}
            theme={currentTheme}
          />
          <AutocompleteInput
            label={t('screen_advancedSearch_label_characters')}
            placeholder={t('screen_advancedSearch_placeholder_characters')}
            fetchSuggestions={fetchCharacterSuggestions}
            selectedItems={characters}
            onItemsChange={setCharacters}
            theme={currentTheme}
          />
          <AutocompleteInput
            label={t('screen_advancedSearch_label_relationships')}
            placeholder={t('screen_advancedSearch_placeholder_relationships')}
            fetchSuggestions={fetchRelationshipSuggestions}
            selectedItems={relationships}
            onItemsChange={setRelationships}
            theme={currentTheme}
          />
          <AutocompleteInput
            label={t('screen_advancedSearch_label_additional_tags')}
            placeholder={t('screen_advancedSearch_placeholder_additional_tags')}
            fetchSuggestions={fetchFreeformSuggestions}
            selectedItems={additionalTags}
            onItemsChange={setAdditionalTags}
            theme={currentTheme}
          />
        </FilterSection>

        {activeCanonicalTag && (
          <FilterSection
            title={t('screen_advancedSearch_filter_exclude')}
            theme={currentTheme}
          >
            <AutocompleteInput
              label={t('screen_advancedSearch_label_exclude_fandoms')}
              placeholder={t('screen_advancedSearch_placeholder_fandoms')}
              fetchSuggestions={fetchFandomSuggestions}
              selectedItems={excludedFandoms}
              onItemsChange={setExcludedFandoms}
              theme={{
                ...currentTheme,
                primaryColor: currentTheme.warningTextColor,
              }}
              redText={true}
            />
            <AutocompleteInput
              label={t('screen_advancedSearch_label_exclude_characters')}
              placeholder={t('screen_advancedSearch_placeholder_characters')}
              fetchSuggestions={fetchCharacterSuggestions}
              selectedItems={excludedCharacters}
              onItemsChange={setExcludedCharacters}
              theme={{
                ...currentTheme,
                primaryColor: currentTheme.warningTextColor,
              }}
              redText={true}
            />
            <AutocompleteInput
              label={t('screen_advancedSearch_label_exclude_relationships')}
              placeholder={t('screen_advancedSearch_placeholder_relationships')}
              fetchSuggestions={fetchRelationshipSuggestions}
              selectedItems={excludedRelationships}
              onItemsChange={setExcludedRelationships}
              theme={{
                ...currentTheme,
                primaryColor: currentTheme.warningTextColor,
              }}
              redText={true}
            />
            <AutocompleteInput
              label={t('screen_advancedSearch_label_exclude_additional_tags')}
              placeholder={t(
                'screen_advancedSearch_placeholder_additional_tags',
              )}
              fetchSuggestions={fetchFreeformSuggestions}
              selectedItems={excludedAdditionalTags}
              onItemsChange={setExcludedAdditionalTags}
              theme={{
                ...currentTheme,
                primaryColor: currentTheme.warningTextColor,
              }}
              redText={true}
            />
            <CheckboxGroup
              title={t('screen_advancedSearch_label_exclude_ratings')}
              options={excludeRatingOptions}
              selected={excludedRatings}
              onSelect={setExcludedRatings}
              theme={currentTheme}
            />
            <CheckboxGroup
              title={t('screen_advancedSearch_label_exclude_warnings')}
              options={excludeWarningOptions}
              selected={excludedWarnings}
              onSelect={setExcludedWarnings}
              theme={currentTheme}
            />
          </FilterSection>
        )}

        <FilterSection
          title={t('screen_advancedSearch_filter_stats')}
          theme={currentTheme}
        >
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_hits')}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: currentTheme.textColor,
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
              placeholder={t('screen_advancedSearch_placeholder_hits')}
              placeholderTextColor={currentTheme.placeholderColor}
              accessibilityLabel={t('screen_advancedSearch_label_hits')}
              value={hits}
              onChangeText={setHits}
              keyboardType={COMPARISON_KEYBOARD}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_kudos')}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: currentTheme.textColor,
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
              placeholder={t('screen_advancedSearch_placeholder_kudos')}
              placeholderTextColor={currentTheme.placeholderColor}
              accessibilityLabel={t('screen_advancedSearch_label_kudos')}
              value={kudos}
              onChangeText={setKudos}
              keyboardType={COMPARISON_KEYBOARD}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_comments')}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: currentTheme.textColor,
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
              placeholder={t('screen_advancedSearch_placeholder_comments')}
              placeholderTextColor={currentTheme.placeholderColor}
              accessibilityLabel={t('screen_advancedSearch_label_comments')}
              value={comments}
              onChangeText={setComments}
              keyboardType={COMPARISON_KEYBOARD}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_bookmarks')}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: currentTheme.textColor,
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
              placeholder={t('screen_advancedSearch_placeholder_bookmarks')}
              placeholderTextColor={currentTheme.placeholderColor}
              accessibilityLabel={t('screen_advancedSearch_label_bookmarks')}
              value={bookmarks}
              onChangeText={setBookmarks}
              keyboardType={COMPARISON_KEYBOARD}
            />
          </View>
        </FilterSection>

        <FilterSection
          title={t('screen_advancedSearch_filter_search_options')}
          theme={currentTheme}
          defaultOpen={true}
        >
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_sort_by')}
            </Text>
            <View
              style={[
                styles.CustomDropdownContainer,
                {
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
            >
              <CustomDropdown
                theme={currentTheme}
                selectedValue={sortBy}
                onValueChange={itemValue => setSortBy(itemValue)}
                style={{ color: currentTheme.textColor }}
                dropdownIconColor={currentTheme.textColor}
                accessibilityLabel={t('screen_advancedSearch_label_sort_by')}
              >
                {sortOptions.map(opt => (
                  <CustomDropdown.Item
                    key={opt.value}
                    label={opt.label}
                    value={opt.value}
                  />
                ))}
              </CustomDropdown>
            </View>
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_label_sort_direction')}
            </Text>
            <View
              style={[
                styles.CustomDropdownContainer,
                {
                  borderColor: currentTheme.borderColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
            >
              <CustomDropdown
                theme={currentTheme}
                selectedValue={sortDirection}
                onValueChange={itemValue => setSortDirection(itemValue)}
                style={{ color: currentTheme.textColor }}
                dropdownIconColor={currentTheme.textColor}
                accessibilityLabel={t('screen_advancedSearch_label_sort_direction')}
              >
                {sortDirectionOptions.map(opt => (
                  <CustomDropdown.Item
                    key={opt.value}
                    label={opt.label}
                    value={opt.value}
                  />
                ))}
              </CustomDropdown>
            </View>
          </View>
        </FilterSection>
        <TouchableOpacity
          style={[
            styles.button,
            { backgroundColor: currentTheme.accentFill },
          ]}
          onPress={handleSearch}
          accessibilityRole="button"
        >
          <Text style={[styles.buttonText, { color: currentTheme.onAccent }]}>
            {t('screen_advancedSearch_search_button')}
          </Text>
        </TouchableOpacity>
      </ScrollView>
      </BringToTop.Provider>
      </Kept.Provider>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: hairline,
  },
  // The line under it runs over the full width, also where the row is a centred column.
  panelHeader: { borderBottomWidth: hairline },
  panelHeaderRow: { borderBottomWidth: 0 },
  headerTitle: { fontSize: 20, fontWeight: '600' },
  // The buttons stay together at the end instead of spreading over a wide window, and go
  // to a second line where a narrow one has no room for them.
  tabletHeader: { flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 16, rowGap: 8 },
  tabletHeaderTitle: { flexGrow: 1 },
  closeButton: { fontSize: 16, fontWeight: '600' },
  container: { flex: 1 },
  contentContainer: { padding: 16 },
  inputGroup: { marginBottom: 16 },
  label: { fontSize: 16, fontWeight: '500', marginBottom: 8 },
  input: {
    borderWidth: hairline,
    borderRadius: radius.controlInner,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  CustomDropdownContainer: {
    borderWidth: hairline,
    borderRadius: radius.controlInner,
    justifyContent: 'center',
  },
  sectionContainer: {
    borderWidth: hairline,
    borderRadius: radius.surface,
    marginBottom: 16,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
  },
  sectionTitle: { fontSize: 18, fontWeight: '600' },
  sectionToggle: { fontSize: 24, fontWeight: 'bold' },
  sectionContent: { padding: 12 },
  groupContainer: { marginBottom: 16 },
  groupTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
    marginTop: 8,
  },
  checkItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  checkLabel: { fontSize: 16, marginLeft: 12, flex: 1 },
  checkbox: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderRadius: radius.cell,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxMark: { fontWeight: 'bold' },
  radio: {
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: { width: 12, height: 12, borderRadius: radius.pill },
  button: {
    padding: 15,
    borderRadius: radius.controlInner,
    alignItems: 'center',
    marginTop: 20,
  },
  buttonText: { fontSize: 18, fontWeight: '600' },
  autocompleteContainer: {
    borderWidth: hairline,
    borderRadius: radius.controlInner,
    paddingHorizontal: 10,
    paddingVertical: 5,
    minHeight: 48,
    justifyContent: 'center',
  },
  autocompleteInput: {
    fontSize: 16,
    paddingVertical: 5,
    flexGrow: 1,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    paddingVertical: 5,
    paddingHorizontal: 10,
    margin: 3,
  },
  tagText: {
    fontSize: 14,
    marginRight: 6,
  },
  tagDelete: {
    borderRadius: radius.pill,
    width: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tagDeleteText: {
    fontWeight: 'bold',
    fontSize: 14,
    lineHeight: 18,
  },
  suggestionsContainer: {
    maxHeight: 150,
    borderWidth: hairline,
    borderRadius: radius.panel,
    marginTop: 4,
    zIndex: 10,
  },
  suggestionItem: {
    padding: 12,
    borderBottomWidth: hairline,
  },
  modal: {
    flex: 1,
    backgroundColor: backdropColor,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBg: {
    borderRadius: radius.surface,
    width: '80%',
    maxWidth: 480,
    maxHeight: '90%',
    borderWidth: hairline,
    ...dialogShadow,
  },
  // What does not fit scrolls, as on a phone held sideways.
  modalScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  modalContent: {
    padding: 16,
  },
  disabledButton: {
    opacity: 0.5,
  },
  modalButton: {
    padding: 15,
    borderRadius: radius.controlInner,
    alignItems: 'center',
  },
  modalPresetObject: {
    borderRadius: radius.inset,
    borderWidth: hairline,
    margin: 4,
    padding: 8,
    display: 'flex',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  icon: {
    fontSize: 32,
  },
  iconDelete: {
    fontSize: 24,
  },
  canonicalTagBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: hairline,
    borderRadius: radius.inset,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 16,
  },
  canonicalTagDismiss: {
    marginLeft: 8,
    padding: 2,
  },
  canonicalTagBannerText: {
    fontSize: 13,
    flexShrink: 1,
  },
});

export default AdvancedSearchScreen;
