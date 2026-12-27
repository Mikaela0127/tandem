// react-native-fs over a made-up disk, with what Android and iOS do differently (RNFSManager.java
// and .m of react-native-fs 2). For jest.mock: `() => require('../helpers/phoneFiles').phoneFiles()`.
export function phoneFiles(system = 'android') {
  // Path -> text, or null for a folder.
  const disk = new Map([['/doc', null]]);
  const plain = path => String(path).replace(/^file:\/\//, '').replace(/(.)\/+$/, '$1');
  const parent = path => plain(path).replace(/\/[^/]*$/, '');
  const isFolder = path => disk.get(path) === null;
  const refuse = (code, path) => {
    throw Object.assign(new Error(`${code}: no such file or directory, open '${path}'`), { code });
  };
  // Android opens files as a file: address, which ends at "?" and "#". Folders it takes as they are.
  const opened = path => (system === 'android' ? plain(path).replace(/[?#].*$/, '') : plain(path));
  const inside = path => [...disk.keys()].filter(other => other.startsWith(`${path}/`));

  const fs = {
    // For the tests: `fails(call, path)` may throw before a call does anything.
    disk,
    system,
    fails: () => {},
    DocumentDirectoryPath: '/doc',
    exists: async path => disk.has(plain(path)),
    async mkdir(path) {
      fs.fails('mkdir', path);
      const all = plain(path).split('/').slice(1).map((_, i, names) => `/${names.slice(0, i + 1).join('/')}`);
      for (const folder of all) {
        if (!disk.has(folder)) disk.set(folder, null);
        else if (!isFolder(folder)) {
          // Android only looks whether something is there.
          if (system === 'android' && folder === plain(path)) return;
          refuse('ENOTDIR', path);
        }
      }
    },
    async writeFile(path, text) {
      fs.fails('writeFile', path);
      const file = opened(path);
      if (!isFolder(parent(file)) || isFolder(file)) refuse('ENOENT', path);
      disk.set(file, text);
    },
    async readFile(path) {
      const file = opened(path);
      if (typeof disk.get(file) !== 'string') refuse('ENOENT', path);
      return disk.get(file);
    },
    async stat(path) {
      if (!disk.has(plain(path))) refuse('ENOENT', path);
      return { isFile: () => !isFolder(plain(path)), isDirectory: () => isFolder(plain(path)) };
    },
    async readDir(path) {
      if (!isFolder(plain(path))) refuse('ENOENT', path);
      return inside(plain(path))
        .filter(other => parent(other) === plain(path))
        .map(other => ({ name: other.split('/').pop(), path: other, isFile: () => !isFolder(other), isDirectory: () => isFolder(other) }));
    },
    async moveFile(from, to) {
      fs.fails('moveFile', from);
      const [old, now] = [plain(from), plain(to)];
      if (!disk.has(old) || !isFolder(parent(now))) refuse('ENOENT', from);
      if (disk.has(now) && (system === 'ios' || isFolder(now) || isFolder(old))) refuse('EEXIST', to);
      for (const path of [old, ...inside(old)]) {
        const what = disk.get(path);
        disk.delete(path);
        disk.set(now + path.slice(old.length), what);
      }
    },
    async unlink(path) {
      fs.fails('unlink', path);
      if (!disk.has(plain(path))) refuse('ENOENT', path);
      for (const gone of [plain(path), ...inside(plain(path))]) disk.delete(gone);
    },
  };
  return fs;
}
