'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const DIST = path.join(ROOT, 'dist');
fs.mkdirSync(DIST, { recursive: true });

function readPub(rel) {
  return fs.readFileSync(path.join(PUB, rel), 'utf8');
}

// 1. Build Standalone Playable Game HTML (Supports Solo Offline + LAN Create/Join)
let gameHtml = readPub('index.html');
const css = readPub('style.css');
const scriptsOrder = ['js/math.js', 'js/map.js', 'js/textures.js', 'js/renderer.js', 'js/models.js', 'js/audio.js', 'js/net.js', 'js/game.js'];
const bundledJs = scriptsOrder.map((f) => `/* === ${f} === */\n` + readPub(f)).join('\n\n');

gameHtml = gameHtml.replace('<link rel="stylesheet" href="style.css" />', `<style>\n${css}\n</style>`);
gameHtml = gameHtml.replace(
  /<script src="js\/math\.js"><\/script>[\s\S]*?<script src="js\/game\.js"><\/script>/,
  `<script>\n${bundledJs}\n</script>`
);

const gameOut = path.join(DIST, 'HTML-CS-运输船.html');
fs.writeFileSync(gameOut, gameHtml, 'utf8');

// 2. Build Standalone 3D Character Preview HTML
let previewHtml = readPub('preview.html');
const previewScripts = ['js/math.js', 'js/textures.js', 'js/renderer.js', 'js/models.js']
  .map((f) => `/* === ${f} === */\n` + readPub(f)).join('\n\n');
previewHtml = previewHtml.replace(
  /<script src="js\/math\.js"><\/script>[\s\S]*?<script src="js\/models\.js"><\/script>/,
  `<script>\n${previewScripts}\n</script>`
);
previewHtml = previewHtml.replace('href="/"', 'href="HTML-CS-运输船.html"');

const previewOut = path.join(DIST, 'HTML-CS-人物预览.html');
fs.writeFileSync(previewOut, previewHtml, 'utf8');

console.log(`Built standalone HTML files:`);
console.log(`  - ${gameOut} (${(fs.statSync(gameOut).size / 1024).toFixed(1)} KB)`);
console.log(`  - ${previewOut} (${(fs.statSync(previewOut).size / 1024).toFixed(1)} KB)`);
