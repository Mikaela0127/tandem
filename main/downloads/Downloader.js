import { fetchChapter } from '../web/worksScreen/fetchChapter';
import RNFS from 'react-native-fs';
import { DeviceEventEmitter } from 'react-native';

export function buildPath(workId, chapterId) {
  return `${RNFS.DocumentDirectoryPath}/CO3/downloads/${workId}/${chapterId}`;
}

// `signal` (optional): cancels the download while it waits for its turn at AO3; the
// rejection propagates and nothing is saved.
export async function downloadChapter(workId, chapterId, signal) {
  const [html, css] = await fetchChapter(workId, chapterId, true, signal);
  await saveFile(html, css, workId, chapterId);
}

const saveFile = async (html, css, workId, chapterId) => {
  const path = buildPath(workId, chapterId);

  try {
    await RNFS.mkdir(`${RNFS.DocumentDirectoryPath}/CO3/`);
    await RNFS.mkdir(`${RNFS.DocumentDirectoryPath}/CO3/downloads/`);
    await RNFS.mkdir(`${RNFS.DocumentDirectoryPath}/CO3/downloads/${workId}/`);

    await RNFS.writeFile(path + ".html", html, 'utf8');
    await RNFS.writeFile(path + ".css", css, 'utf8');
    console.log(`Download successful ${chapterId} from work ${workId} to ${path}.html and .css`);
  } catch (err) {
    console.log(err.message);
  }
};

export async function isDownloaded(workId, chapterId) {
  const path = buildPath(workId, chapterId);
  return await RNFS.exists(path + ".html") && await RNFS.exists(path + ".css");
}

export const getDownloaded = async (workId, chapterId) => {
  const path = buildPath(workId, chapterId);
  return [
    await RNFS.readFile(path + ".html", 'utf8'),
    await RNFS.readFile(path + '.css', 'utf8'),
  ];
}

/** The files of a chapter that has another id now, unless that one has its own. */
export async function moveDownloaded(workId, from, to) {
  const [old, now] = [buildPath(workId, from), buildPath(workId, to)];
  if (!(await RNFS.exists(`${old}.html`)) || (await isDownloaded(workId, to))) return;
  // The text last: while it is under the old id, the next time finishes what was cut off here.
  if (await RNFS.exists(`${old}.css`)) await RNFS.moveFile(`${old}.css`, `${now}.css`);
  await RNFS.moveFile(`${old}.html`, `${now}.html`);
}

export const deleteDownloaded = async (workId, chapterId) => {
  try {
    const path = buildPath(workId, chapterId);
    await RNFS.unlink(path + '.html');
    await RNFS.unlink(path + '.css');
    DeviceEventEmitter.emit('chapter_deleted', {
      chapterId: String(chapterId),
      success: true,
    });
  } catch (err) {
    DeviceEventEmitter.emit('chapter_deleted', {
      chapterId: String(chapterId),
      success: false,
    });
  }
}

export async function countDownloads() {
  const downloadsPath = `${RNFS.DocumentDirectoryPath}/CO3/downloads`;

  const exists = await RNFS.exists(downloadsPath);
  if (!exists) return { folderCount: 0, fileCount: 0, chapterCount: 0 };

  const workFolders = await RNFS.readDir(downloadsPath);
  const dirs = workFolders.filter(f => f.isDirectory());

  const counts = await Promise.all(
    dirs.map(folder => RNFS.readDir(folder.path).then(files => files.length)),
  );

  const fileCount = counts.reduce((sum, n) => sum + n, 0);

  return { folderCount: dirs.length, fileCount, chapterCount: fileCount / 2 };
}

export async function deleteAllDownloads() {
  const dlPath = `${RNFS.DocumentDirectoryPath}/CO3/downloads/`
  // Nothing was ever downloaded: that is not an error.
  if (!(await RNFS.exists(dlPath))) return undefined;
  return await RNFS.unlink(dlPath)
    .then(() => {
      return undefined;
    })
    .catch(error => {
      return error;
    });
}
