// Minimal types for react-native-sqlite-storage, which ships none. Only what
// cacheDb.ts uses.
declare module 'react-native-sqlite-storage' {
  const SQLite: {
    enablePromise(enable: boolean): void;
    openDatabase(params: { name: string; location: 'default' | 'Library' | 'Documents' }): Promise<unknown>;
  };
  export default SQLite;
}
