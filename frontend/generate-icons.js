const fs = require('fs');
const path = require('path');

const publicDir = path.join(__dirname, 'public');

const makeSvg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
<stop offset="0%" style="stop-color:#667eea"/>
<stop offset="100%" style="stop-color:#764ba2"/>
</linearGradient></defs>
<rect width="${size}" height="${size}" rx="${Math.round(size*0.2)}" fill="url(#g)"/>
<text x="${size/2}" y="${size*0.58}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${Math.round(size*0.4)}" font-weight="bold" fill="white">B</text>
</svg>`;

// Write SVG files (rename to .png won't work for real, so update manifest to use SVG)
fs.writeFileSync(path.join(publicDir, 'icon-192x192.svg'), makeSvg(192));
fs.writeFileSync(path.join(publicDir, 'icon-512x512.svg'), makeSvg(512));
fs.writeFileSync(path.join(publicDir, 'favicon.svg'), makeSvg(32));
fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.svg'), makeSvg(180));

console.log('Icons created successfully');