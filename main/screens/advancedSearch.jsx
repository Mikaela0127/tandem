import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  PixelRatio,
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
  pushJsonPreset,
  removePreset,
} from '../storage/jsonSearches';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { column, IS_TABLET } from '../utils/tablet';
import { useTextScale } from '../utils/windowSize';
import { backdropColor, dialogShadow, hairline, radius } from '../utils/tokens';
import { withTypedTags } from '../utils/searchForm';
import { conditionsOf, summaryOf } from '../utils/searchConditions';
import { searchOptions } from '../utils/searchOptions';
import {
  clearSearch,
  editDraft,
  leaveField,
  loadDraft,
  searchDraft,
  typeTag,
  useDraft,
  useSearch,
} from '../utils/currentSearch';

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

/**
 * A reusable component for text inputs with autocomplete and tag-style multi-selection.
 */
const AutocompleteInput = ({
  field,
  label,
  placeholder,
  fetchSuggestions,
  theme,
  redText = false,
}) => {
  const draft = useDraft();
  const selectedItems = draft.form[field];
  const inputValue = draft.typing[field] ?? '';
  const onItemsChange = items => editDraft({ [field]: items });
  const setInputValue = text => typeTag(field, text);
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const { t } = useTranslation();
  const input = useRef(null);
  const bringToTop = useContext(BringToTop);
  // None for a text that is gone, as after a preset was picked.
  const suggesting = isFocused && !!inputValue && suggestions.length > 0;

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

/**
 * A section of the form. Closed, it says beside its title what is chosen in it, or under the
 * title where that leaves no room.
 */
const FilterSection = ({ title, summary, isOpen, onToggle, children, theme }) => {
  const { t } = useTranslation();
  const [under, setUnder] = useState(false);
  const told = isOpen ? '' : summary;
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
        onPress={onToggle}
        style={[
          styles.sectionHeader,
          { backgroundColor: theme.inputBackground },
        ]}
        accessibilityRole="button"
        // In words: `expanded` says nothing on iOS while it is false, and gives TalkBack an
        // action that does not reach the app.
        accessibilityLabel={[title, told].filter(Boolean).join(', ')}
        accessibilityValue={{ text: t(isOpen ? 'general_expanded' : 'general_collapsed') }}
      >
        <View style={styles.sectionNames}>
          <Text style={[styles.sectionTitle, { color: theme.textColor }]}>
            {title}
          </Text>
          {told ? (
            <Text
              numberOfLines={PixelRatio.getFontScale() > 1.3 ? 2 : 1}
              onLayout={event => setUnder(event.nativeEvent.layout.x === 0)}
              style={[
                styles.sectionSummary,
                { color: theme.primaryColor },
                !under && styles.sectionSummaryBeside,
              ]}
            >
              {told}
            </Text>
          ) : null}
        </View>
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

// Open at first on a tablet and a Mac. A phone shows what is chosen in all five at a glance.
const OPEN_SECTIONS = IS_TABLET ? { info: true, options: true } : {};

/**
 * The filter form: a draft of the search on show (see utils/currentSearch). Without `onClose`
 * it stands beside the results (Browse, on a wide tablet window) and leaves out the close
 * button. `open`: whether it is to be seen.
 */
const AdvancedSearchScreen = ({ currentTheme, onClose, onSearch, open }) => {
  const { t } = useTranslation();
  const textScale = useTextScale();
  const { bottom: bottomInset, left: leftInset, right } = useSafeAreaInsets();
  // Beside the results it is not at the left edge of the screen.
  const left = onClose ? leftInset : 0;
  const dialogInsets = useDialogInsets();
  const dialogRoom = { paddingTop: dialogInsets.top, paddingBottom: dialogInsets.bottom };

  const options = searchOptions(t);
  const { form: draft, typing } = useDraft();
  const { form: applied, number } = useSearch();
  const set = field => value => editDraft({ [field]: value });
  // What would be searched for now.
  const filledIn = withTypedTags(draft, typing);
  const conditions = conditionsOf(filledIn, t);
  // The sheet of a work's tags excludes some without a canonical tag, too. These can be
  // replaced here: their section stays when the last one is taken out.
  const hasExcludes = [...conditions, ...conditionsOf(applied, t)].some(condition => condition.excluded);

  const [openSections, setOpenSections] = useState(OPEN_SECTIONS);
  const section = name => ({
    summary: summaryOf(name, conditions, filledIn, t),
    isOpen: !!openSections[name],
    onToggle: () => {
      leaveField();
      setOpenSections(now => ({ ...now, [name]: !now[name] }));
    },
    theme: currentTheme,
  });
  const form = useRef(null);
  // A phone's form is ready for the next time once it is out of sight: closed, at its top.
  useEffect(() => {
    if (IS_TABLET || open) return;
    setOpenSections(OPEN_SECTIONS);
    form.current?.scrollTo({ y: 0, animated: false });
  }, [open]);
  const formOffset = useRef(0);
  const onFormScroll = useCallback(event => {
    formOffset.current = event.nativeEvent.contentOffset.y;
  }, []);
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

  useEffect(() => {
    loadPresetsFromStorage();
  }, []);
  // The name of a picked preset is for saving it again, not for the next search.
  useEffect(() => setPresetName(''), [number]);

  const loadPresetsFromStorage = async () => {
    try {
      const loadedPresets = await getAllPresets();
      setPresets(loadedPresets);
      console.log(loadedPresets);
    } catch (error) {
      console.error('Error loading presets:', error);
    }
  };

  const handleSearch = () => {
    searchDraft();
    onSearch();
  };

  const handleClear = () => {
    leaveField();
    clearSearch();
  };

  function addPreset() {
    if (!trimmedPresetName) return;
    savePreset(trimmedPresetName);
    setShowAddModal(false);
  }

  async function savePreset(name) {
    const newPreset = {
      name: name,
      timestamp: Date.now(),
      preset: { ...filledIn, typed: '' },
    };

    await pushJsonPreset(newPreset);
    await loadPresetsFromStorage();
  }

  function loadPreset({ name, preset }) {
    leaveField();
    loadDraft(preset);
    setPresetName(name || '');
  }

  const deletePreset = async index => {
    await removePreset(index);
    await loadPresetsFromStorage();
  };

  // The buttons of the title row.
  const together = IS_TABLET || textScale > 1.2;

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
        <View style={[styles.header, styles.panelHeaderRow, column, together && styles.headerTogether]}>
          <Text
            style={[
              styles.headerTitle,
              { color: currentTheme.textColor },
              together && styles.headerTitleTogether,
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
        {draft.canonicalTagName ? (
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
                tag: draft.canonicalTagName,
              })}
            </Text>
            <TouchableOpacity
              onPress={() => {
                leaveField();
                editDraft({ canonicalTagName: null });
              }}
              style={styles.canonicalTagDismiss}
              accessibilityRole="button"
              accessibilityLabel={t('screen_advancedSearch_remove_canonical_tag', {
                tag: draft.canonicalTagName,
              })}
            >
              <Icon
                name="close"
                size={14}
                style={{ color: currentTheme.primaryColor }}
              />
            </TouchableOpacity>
          </View>
        ) : hasExcludes ? null : (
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
          {...section('info')}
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
              value={draft.anyField}
              onChangeText={set('anyField')}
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
              value={draft.title}
              onChangeText={set('title')}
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
              value={draft.creator}
              onChangeText={set('creator')}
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
              value={draft.date}
              onChangeText={set('date')}
            />
          </View>
          <RadioGroup
            title={t('screen_advancedSearch_label_completion_status')}
            options={options.completionStatus}
            selected={draft.completionStatus}
            onSelect={set('completionStatus')}
            theme={currentTheme}
          />
          <RadioGroup
            title={t('screen_advancedSearch_label_crossovers')}
            options={options.crossoverStatus}
            selected={draft.crossoverStatus}
            onSelect={set('crossoverStatus')}
            theme={currentTheme}
          />
          <View style={styles.groupContainer}>
            <ToggleCheckbox
              label={t('screen_advancedSearch_label_single_chapter')}
              checked={draft.singleChapter}
              onToggle={() => editDraft({ singleChapter: !draft.singleChapter })}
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
              value={draft.wordCount}
              onChangeText={set('wordCount')}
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
                selectedValue={draft.language}
                onValueChange={set('language')}
                style={{ color: currentTheme.textColor }}
                dropdownIconColor={currentTheme.textColor}
                accessibilityLabel={t('screen_advancedSearch_label_language')}
              >
                {options.language.map(opt => (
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
          {...section('tags')}
        >
          <AutocompleteInput
            field="fandoms"
            label={t('screen_advancedSearch_label_fandoms')}
            placeholder={t('screen_advancedSearch_placeholder_fandoms')}
            fetchSuggestions={fetchFandomSuggestions}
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
                selectedValue={draft.rating}
                onValueChange={set('rating')}
                style={{ color: currentTheme.textColor }}
                dropdownIconColor={currentTheme.textColor}
                accessibilityLabel={t('screen_advancedSearch_label_rating')}
              >
                <CustomDropdown.Item
                  label={t('screen_advancedSearch_rating_any')}
                  value=""
                />
                {options.rating.map(opt => (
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
            options={options.warnings}
            selected={draft.warnings}
            onSelect={set('warnings')}
            theme={currentTheme}
          />
          <CheckboxGroup
            title={t('screen_advancedSearch_label_categories')}
            options={options.categories}
            selected={draft.categories}
            onSelect={set('categories')}
            theme={currentTheme}
          />
          <AutocompleteInput
            field="characters"
            label={t('screen_advancedSearch_label_characters')}
            placeholder={t('screen_advancedSearch_placeholder_characters')}
            fetchSuggestions={fetchCharacterSuggestions}
            theme={currentTheme}
          />
          <AutocompleteInput
            field="relationships"
            label={t('screen_advancedSearch_label_relationships')}
            placeholder={t('screen_advancedSearch_placeholder_relationships')}
            fetchSuggestions={fetchRelationshipSuggestions}
            theme={currentTheme}
          />
          <AutocompleteInput
            field="additionalTags"
            label={t('screen_advancedSearch_label_additional_tags')}
            placeholder={t('screen_advancedSearch_placeholder_additional_tags')}
            fetchSuggestions={fetchFreeformSuggestions}
            theme={currentTheme}
          />
        </FilterSection>

        {(draft.canonicalTagName || hasExcludes) && (
          <FilterSection
            title={t('screen_advancedSearch_filter_exclude')}
            {...section('exclude')}
          >
            <AutocompleteInput
              field="excludedFandoms"
              label={t('screen_advancedSearch_label_exclude_fandoms')}
              placeholder={t('screen_advancedSearch_placeholder_fandoms')}
              fetchSuggestions={fetchFandomSuggestions}
              theme={{
                ...currentTheme,
                primaryColor: currentTheme.warningTextColor,
              }}
              redText={true}
            />
            <AutocompleteInput
              field="excludedCharacters"
              label={t('screen_advancedSearch_label_exclude_characters')}
              placeholder={t('screen_advancedSearch_placeholder_characters')}
              fetchSuggestions={fetchCharacterSuggestions}
              theme={{
                ...currentTheme,
                primaryColor: currentTheme.warningTextColor,
              }}
              redText={true}
            />
            <AutocompleteInput
              field="excludedRelationships"
              label={t('screen_advancedSearch_label_exclude_relationships')}
              placeholder={t('screen_advancedSearch_placeholder_relationships')}
              fetchSuggestions={fetchRelationshipSuggestions}
              theme={{
                ...currentTheme,
                primaryColor: currentTheme.warningTextColor,
              }}
              redText={true}
            />
            <AutocompleteInput
              field="excludedAdditionalTags"
              label={t('screen_advancedSearch_label_exclude_additional_tags')}
              placeholder={t(
                'screen_advancedSearch_placeholder_additional_tags',
              )}
              fetchSuggestions={fetchFreeformSuggestions}
              theme={{
                ...currentTheme,
                primaryColor: currentTheme.warningTextColor,
              }}
              redText={true}
            />
            <CheckboxGroup
              title={t('screen_advancedSearch_label_exclude_ratings')}
              options={options.excludedRatings}
              selected={draft.excludedRatings}
              onSelect={set('excludedRatings')}
              theme={currentTheme}
            />
            <CheckboxGroup
              title={t('screen_advancedSearch_label_exclude_warnings')}
              options={options.excludedWarnings}
              selected={draft.excludedWarnings}
              onSelect={set('excludedWarnings')}
              theme={currentTheme}
            />
          </FilterSection>
        )}

        <FilterSection
          title={t('screen_advancedSearch_filter_stats')}
          {...section('stats')}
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
              value={draft.hits}
              onChangeText={set('hits')}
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
              value={draft.kudos}
              onChangeText={set('kudos')}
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
              value={draft.comments}
              onChangeText={set('comments')}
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
              value={draft.bookmarks}
              onChangeText={set('bookmarks')}
              keyboardType={COMPARISON_KEYBOARD}
            />
          </View>
        </FilterSection>

        <FilterSection
          title={t('screen_advancedSearch_filter_search_options')}
          {...section('options')}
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
                selectedValue={draft.sortBy}
                onValueChange={set('sortBy')}
                style={{ color: currentTheme.textColor }}
                dropdownIconColor={currentTheme.textColor}
                accessibilityLabel={t('screen_advancedSearch_label_sort_by')}
              >
                {options.sortBy.map(opt => (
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
                selectedValue={draft.sortDirection}
                onValueChange={set('sortDirection')}
                style={{ color: currentTheme.textColor }}
                dropdownIconColor={currentTheme.textColor}
                accessibilityLabel={t('screen_advancedSearch_label_sort_direction')}
              >
                {options.sortDirection.map(opt => (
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
        <View style={styles.buttons}>
          <TouchableOpacity
            style={[
              styles.button,
              { backgroundColor: currentTheme.inputBackground },
            ]}
            onPress={handleClear}
            accessibilityRole="button"
          >
            <Text style={[styles.buttonText, { color: currentTheme.textColor }]}>
              {t('screen_advancedSearch_clear_button')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.button,
              styles.searchButton,
              { backgroundColor: currentTheme.accentFill },
            ]}
            onPress={handleSearch}
            accessibilityRole="button"
          >
            <Text style={[styles.buttonText, { color: currentTheme.onAccent }]}>
              {t('screen_advancedSearch_search_button')}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      </BringToTop.Provider>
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
  panelHeaderRow: { borderBottomWidth: 0, flexWrap: 'wrap', columnGap: 12, rowGap: 8 },
  headerTitle: { fontSize: 20, fontWeight: '600' },
  // The buttons stay together at the end instead of spreading over a wide window, also on a
  // second line where a narrow one has no room for them.
  headerTogether: { justifyContent: 'flex-end', columnGap: 16 },
  headerTitleTogether: { flexGrow: 1 },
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
  sectionNames: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4, marginRight: 10 },
  sectionTitle: { fontSize: 18, fontWeight: '600' },
  // As wide as its text, so that it goes to a line of its own before anything of it is cut. With
  // flexShrink as well, Yoga would count it as 0 wide and never break the line.
  sectionSummary: { flexGrow: 1, maxWidth: '100%', fontSize: 14 },
  sectionSummaryBeside: { textAlign: 'right' },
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
  // Beside each other, or one under the other where long words in large text need the room.
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  button: {
    minWidth: 118,
    padding: 15,
    borderRadius: radius.controlInner,
    alignItems: 'center',
  },
  searchButton: { flexGrow: 1 },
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
