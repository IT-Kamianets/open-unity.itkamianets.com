/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'open.unity.itkp',
  productName: 'Open Unity',
  artifactName: 'OpenUnity-${version}-${os}-${arch}.${ext}',
  directories: {
    output: 'dist',
    buildResources: 'assets',
  },
  files: [
    'build/**/*',
    'app/**/*',
    'generated/**/*',
    // `assets` is also the electron-builder `buildResources` directory, whose
    // contents are NOT packaged by default. Include it explicitly so the
    // splash screen (and any other runtime assets) ship in the app.
    'assets/**/*',
    'package.json',
    // Platform runtime + plugins, prepared by `capacitor-electron vendor`.
    { from: 'vendor/node_modules', to: 'node_modules' },
  ],
  // Installers and update metadata (latest*.yml) go to GitHub Releases.
  // electron-updater reads the same settings from app-update.yml at runtime.
  // The release tag is `v` + the version in electron/package.json.
  publish: {
    provider: 'github',
    owner: 'IT-Kamianets',
    repo: 'open-unity.itkamianets.com',
    releaseType: 'release',
  },
  // Auto-update targets: NSIS on Windows, zip on macOS, AppImage on Linux.
  win: {
    target: ['nsis'],
  },
  nsis: {
    oneClick: true,
    perMachine: false,
  },
  mac: {
    target: ['dmg', 'zip'],
    category: 'public.app-category.developer-tools',
  },
  linux: {
    target: ['AppImage', 'deb'],
    category: 'Development',
    maintainer: 'IT Kamianets',
  },
};
