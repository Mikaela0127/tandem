import AsyncStorage from '@react-native-async-storage/async-storage';

// The category every library has. LibraryDAO files a work here when no other is named, and
// moves the works of a deleted category here.
export const DEFAULT_CATEGORY = 'Default';

// Up to 0.1.3 some screens wrote it in lower case, as a second category. The stored list and
// settings (and those in an older backup) may still say so; library.db is corrected by from8to9.
export const categoryName = name => (name === 'default' ? DEFAULT_CATEGORY : name);

// The stored list with the default category in it exactly once.
export function withDefaultCategory(stored) {
  const names = [...new Set((Array.isArray(stored) ? stored : []).map(categoryName))];
  return names.includes(DEFAULT_CATEGORY) ? names : [DEFAULT_CATEGORY, ...names];
}

export async function loadCategories() {
  try {
    const stored = await AsyncStorage.getItem('Categories');
    return withDefaultCategory(stored ? JSON.parse(stored) : []);
  } catch (error) {
    console.error('Error loading categories:', error);
    return [DEFAULT_CATEGORY];
  }
}
