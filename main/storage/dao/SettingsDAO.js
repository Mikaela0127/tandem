import { Settings } from '../models/settings';

const COLUMNS = [
  'theme',
  'isIncognitoMode',
  'viewMode',
  'fontSize',
  'useCustomSize',
  'font',
  'fontFamily',
  'useCustomFont',
];

export class SettingsDAO {
  constructor(db) {
    this.db = db;
  }

  /**
   * Retrieves the application settings from the storage.
   * If no settings exist, it returns a default Settings object.
   * @returns {Promise<Settings>} The application settings.
   */
  async getSettings() {
    try {
      const [results] = await this.db.executeSql(
        'SELECT * FROM settings WHERE id = 1',
      );
      if (results.rows.length > 0) {
        const data = results.rows.item(0);
        data.isIncognitoMode = Boolean(data.isIncognitoMode);
        data.useCustomSize = Boolean(data.useCustomSize);
        data.useCustomFont = Boolean(data.useCustomFont);
        console.log(data);
        return new Settings(data);
      }
      return new Settings({});
    } catch (error) {
      console.error('Error getting settings:', error);
      return new Settings({});
    }
  }

  /**
   * Writes the named settings and leaves the others as they are: more than one part of the app
   * writes here. The row is there since the database was opened.
   * @param {Partial<Settings>} changes
   */
  async updateSettings(changes) {
    const names = COLUMNS.filter(name => name in changes);
    if (names.length === 0) return;
    try {
      await this.db.executeSql(
        `UPDATE settings SET ${names.map(name => `${name} = ?`).join(', ')} WHERE id = 1`,
        names.map(name => (typeof changes[name] === 'boolean' ? Number(changes[name]) : changes[name])),
      );
    } catch (error) {
      console.error('Error saving settings:', error);
      throw error;
    }
  }
}
