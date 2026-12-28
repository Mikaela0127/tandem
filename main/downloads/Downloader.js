import { fetchChapter } from '../web/worksScreen/fetchChapter';
import RNFS from 'react-native-fs';
import { DeviceEventEmitter } from 'react-native';
import { idNow } from '../storage/chapterIds';
import { forgetDownloads, isChapter } from './DownloadQueue';

// A restored library can have any ids: these are not to lead out of the folder.
const pathUnder = (workId, id) => {
  if (!isChapter({ workId, chapterId: id })) throw new Error(`Not a chapter: ${workId}/${id}`);
  return `${RNFS.DocumentDirectoryPath}/CO3/downloads/${workId}/${id}`;
};

// An open reader, a translation or a download on its way can still have the id of an only chapter.
export const buildPath = (workId, chapterId) => pathUnder(workId, idNow(chapterId));

// `signal` (optional): cancels the download while it waits for its turn at AO3; the
// rejection propagates and nothing is saved. It rejects as well when the files cannot be written.
export async function downloadChapter(workId, chapterId, signal) {
  const chapter = await fetchChapter(workId, chapterId, true, signal);
  // AO3 has another page in its place, as for one that the author has taken away.
  if (!chapter) throw new Error(`No chapter text for work ${workId}`);
  const [html, css] = chapter;
  await inTurn(() => saveFile(html, css, workId, chapterId));
}

// A text is saved, or moved, after the one before: a work that is opened twice at once, or while a text
// arrives, would take its own files away.
let lastTurn = Promise.resolve();
function inTurn(change) {
  const done = lastTurn.then(change);
  lastTurn = done.catch(() => {});
  return done;
}

const saveFile = async (html, css, workId, chapterId) => {
  const path = buildPath(workId, chapterId);
  const folder = `${RNFS.DocumentDirectoryPath}/CO3/downloads/${workId}`;

  // Up to 0.1.7 Android wrote every chapter of the work "7?view_adult=true" to a file "7": a path ends at
  // the "?" there. No folder can be made in its place, and mkdir does not say so.
  if ((await RNFS.exists(folder)) && (await RNFS.stat(folder)).isFile()) await RNFS.unlink(folder);
  await RNFS.mkdir(`${folder}/`);

  try {
    await RNFS.writeFile(path + ".html", html, 'utf8');
    await RNFS.writeFile(path + ".css", css, 'utf8');
  } catch (error) {
    // A full phone keeps the piece that had room, and the chapter would count as downloaded.
    for (const type of ['html', 'css']) await RNFS.unlink(`${path}.${type}`).catch(() => {});
    throw error;
  }
  console.log('Download successful');
};

export async function isDownloaded(workId, chapterId) {
  if (!isChapter({ workId, chapterId })) return false;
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

/** The files of a chapter that has another id now. If it has its text under that one already, the old ones go. */
export const moveDownloaded = (workId, from, to) =>
  inTurn(async () => {
    const hasOwn = await isDownloaded(workId, to);
    // One after the other: the next time finishes what was cut off here.
    for (const type of ['css', 'html']) {
      const [old, now] = [from, to].map(id => `${pathUnder(workId, id)}.${type}`);
      if (!(await RNFS.exists(old))) continue;
      if (hasOwn) {
        await RNFS.unlink(old);
        continue;
      }
      // One of the two alone is no text, and iOS moves nothing onto a file.
      if (await RNFS.exists(now)) await RNFS.unlink(now);
      await RNFS.moveFile(old, now);
    }
  });

export const deleteDownloaded = async (workId, chapterId) => {
  try {
    await inTurn(async () => {
      // Its files may still wait to be moved to the id that it has now.
      for (const path of new Set([pathUnder(workId, chapterId), buildPath(workId, chapterId)])) {
        for (const type of ['html', 'css']) {
          if (await RNFS.exists(`${path}.${type}`)) await RNFS.unlink(`${path}.${type}`);
        }
      }
    });
    // It can have failed once and have come in another way since.
    await forgetDownloads(chapterId);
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
  try {
    // Nothing was ever downloaded: that is not an error.
    await inTurn(async () => {
      if (await RNFS.exists(dlPath)) await RNFS.unlink(dlPath);
    });
  } catch (error) {
    return error;
  }
  await forgetDownloads();
  return undefined;
}
