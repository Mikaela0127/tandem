// Plain unit tests for non-UI modules, run in Node with the app's Babel config.
// React Native's Jest preset moved to @react-native/jest-preset (not installed);
// component tests would need it. node_modules is a symlink to node_modules.nosync,
// so the default ignore patterns do not match it.
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/__tests__'],
  testMatch: ['**/*.test.[jt]s'],
  setupFiles: ['<rootDir>/__tests__/helpers/noNetwork.js'],
  transformIgnorePatterns: ['/node_modules(\\.nosync)?/'],
  moduleNameMapper: { '\\.(png|jpe?g|gif)$': '<rootDir>/__tests__/helpers/imageStub.js' },
};
