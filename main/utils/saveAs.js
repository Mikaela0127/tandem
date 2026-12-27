// The system's "save as" dialog, for a temporary file of the app's own. Used where the app
// cannot write to a folder that the reader looks into: on iOS, on a Mac, and on Android 10 and
// older.
import { NativeModules, Platform } from 'react-native';
import RNFS from 'react-native-fs';
import { errorCodes, isErrorWithCode, saveDocuments } from '@react-native-documents/picker';
import { IS_MAC } from './tablet';

// Android 10 does not empty a file the picker writes to: a backup saved over a larger one
// kept the end of the old one and could not be read. RNFS empties the file first.
async function replaceWhole(path, uri) {
  try {
    await RNFS.copyFile(path, uri);
  } catch (err) {
    // The place (a cloud folder, say) cannot open its files that way; nothing was changed,
    // and the picker's copy is complete. The same code says that our own file is gone.
    if (err?.code !== 'ENOENT' || !(await RNFS.exists(path))) throw err;
  }
}

// Offers the file at `path` (on iPhone and iPad also a folder) under its own name, and deletes
// it afterwards. Only Android needs the type. Returns false when the reader closes the dialog
// without saving.
export async function saveAs(path, mimeType) {
  try {
    // On a Mac the picker never answers if the file could not be written (ios/CO3/MacApp.swift).
    if (IS_MAC) return await NativeModules.TabletInput.savePanel(path);
    const [saved] = await saveDocuments({
      // A work's title can hold a "#", which would end the address there.
      sourceUris: [`file://${path.split('/').map(encodeURIComponent).join('/')}`],
      mimeType,
      fileName: path.slice(path.lastIndexOf('/') + 1),
      copy: true,
    });
    // A failed copy can come back as a field instead of a rejection.
    if (saved.error) throw new Error(saved.error);
    if (Platform.Version === 29) await replaceWhole(path, saved.uri);
    return true;
  } catch (err) {
    if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) return false;
    throw err;
  } finally {
    RNFS.unlink(path).catch(() => {});
  }
}
