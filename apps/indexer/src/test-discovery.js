export const DEFAULT_TEST_CONVENTIONS = Object.freeze({
  dirNames: ['test', 'tests', '__tests__'],
  fileSuffixes: ['.test.', '.spec.']
});

export function isTestFile(posixPath, conventions = DEFAULT_TEST_CONVENTIONS) {
  const dirNames = conventions.dirNames ?? DEFAULT_TEST_CONVENTIONS.dirNames;
  const fileSuffixes = conventions.fileSuffixes ?? DEFAULT_TEST_CONVENTIONS.fileSuffixes;

  const segments = posixPath.split('/');
  const fileName = segments[segments.length - 1];
  const dirSegments = segments.slice(0, -1);

  for (const dir of dirSegments) {
    if (dirNames.includes(dir)) {
      return true;
    }
  }

  for (const suffix of fileSuffixes) {
    if (fileName.includes(suffix)) {
      return true;
    }
  }

  return false;
}
