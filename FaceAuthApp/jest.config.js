module.exports = {
  preset: '@react-native/jest-preset',
  // These packages ship modern modules that Node can't load as they are.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation)/|react-native-)',
  ],
};
