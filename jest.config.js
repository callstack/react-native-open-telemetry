const project = {
  testEnvironment: 'node',
  transform: {'\\.[jt]sx?$': ['babel-jest', {presets: ['@react-native/babel-preset']}]},
};

module.exports = {
  projects: [
    {
      ...project,
      displayName: 'unit',
      testMatch: [
        '<rootDir>/{src,metro}/**/*.test.[jt]s',
        '<rootDir>/app.plugin.test.ts',
        '<rootDir>/tests/harness/**/*.test.ts',
        '<rootDir>/tests/package.test.ts',
      ],
    },
    {
      ...project,
      displayName: 'scenarios',
      setupFiles: ['<rootDir>/src/setup.ts'],
      testMatch: ['<rootDir>/tests/scenarios.test.ts'],
    },
    {
      ...project,
      displayName: 'backends',
      testMatch: ['<rootDir>/tests/backends.test.ts'],
    },
    {
      ...project,
      displayName: 'otlp',
      testMatch: ['<rootDir>/tests/otlp.test.ts'],
    },
  ],
};
