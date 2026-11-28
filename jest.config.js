module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/jest.setup.js'],
  testPathIgnorePatterns: ['/node_modules/', '/agents/', '/android/', '/ios/', '/dist/'],
  moduleNameMapper: {
    '^@env/(.*)$': '<rootDir>/src/environments/test/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
