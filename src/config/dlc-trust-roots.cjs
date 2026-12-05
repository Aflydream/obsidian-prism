// Obsidian Prism DLC 官方信任根常量（L0，零副作用）
'use strict';

const PERIODIC_3D_MIN_VERSION = '1.1.0';

const PERIODIC_3D_TRUSTED_FILES = Object.freeze({
  'pbr-grain-assets.js': Object.freeze(['42bb4854a3be43537f2c29a5218b5670bfd3a420028e3c6067fab994a3132a53']),
  'audio-fx.js': Object.freeze(['4a63607e6b214a3db938a930053e7054361412fcf14e62b22e169db826c42d09']),
  'oled-cyber-screen.js': Object.freeze(['023ff73b8273d15f843503a3bb26076cbad37b506cba5e04a981884dbefb70c8']),
  'keyboard-3d-gl.js': Object.freeze(['5e4c7d024256a85cf150746cc54ab72e9dbb3452fc44070b568a42ab1c4543f9']),
  'bento-ui.js': Object.freeze(['20c18df7a3ad8208d68bce44925cee50a9c9c6d4de2e59de81400c9b64dcae83']),
  'periodic-picker.js': Object.freeze(['2019437fb1133c7898c84904b92cf5e4347328e14dcc2f3763efa85d805820d9']),
});

const WGC_BRIDGE_REL = 'bin/obsidian-prism-wgc-bridge.exe';

// v1.0.0 signed legacy binary hash (keeps --token-only protocol compat).
// CI build-time updater (scripts/build-dlc-pack.mjs --register-wgc-exe / --register-wgc-sha256)
// appends v1.1.0+ SignPath-signed binary SHA-256 entries into WGC_TRUSTED_EXE_SHA256 below.
const WGC_TRUSTED_EXE_SHA256 = Object.freeze([
  '11a2cb29bef0986125dd916ec77bc45dd9ce8bd06b241499e0c3f99e997d4b83',
  '3ab6b34bfb54e2b1e402965aa47b46f85fff55e52d4574fbc4d0f44edc4e2cab',
  'd33dda446b2ee2c97b0b6d9c7ff68a9ee1bf6144ed22ac94bdd0a7c7dc0da78c',
  // WGC_TRUSTED_EXE_SHA256_APPEND_MARKER
]);

module.exports = {
  PERIODIC_3D_MIN_VERSION,
  PERIODIC_3D_TRUSTED_FILES,
  WGC_BRIDGE_REL,
  WGC_TRUSTED_EXE_SHA256,
};
