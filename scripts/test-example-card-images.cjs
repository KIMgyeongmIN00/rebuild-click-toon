/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
};
const { EXAMPLE_PICTURES, exampleImage, exampleCardImage, exampleMarkImage } = require('../lib/home/example-feed.ts');

// The checked-in images are lossy VP8 WebP; read their bitstream dimensions.
function webpWidth(file) {
  const data = fs.readFileSync(file);
  assert.equal(data.toString('ascii', 0, 4), 'RIFF');
  assert.equal(data.toString('ascii', 8, 16), 'WEBPVP8 ');
  assert.equal(data.toString('hex', 23, 26), '9d012a');
  return data.readUInt16LE(26) & 0x3fff;
}

test('example card srcsets match real WebP widths while detail URLs retain the original JPG', () => {
  for (const picture of EXAMPLE_PICTURES) {
    const { src, srcSet } = exampleCardImage(picture);
    const fullWidth = picture.ratio === 2 / 3 ? 480 : 720;
    assert.equal(exampleImage(picture), `/ex-feed/${picture.id}.jpg`);
    assert.equal(src, `/ex-feed/${picture.id}-400.webp`);
    assert.equal(srcSet, `${src} 400w, /ex-feed/${picture.id}.webp ${fullWidth}w`);
    assert.equal(webpWidth(path.join('public', src)), 400);
    assert.equal(webpWidth(path.join('public', 'ex-feed', `${picture.id}.webp`)), fullWidth);
    assert.ok(fs.existsSync(path.join('public', exampleImage(picture))));
    const mark = path.join('public', exampleMarkImage(picture));
    assert.equal(webpWidth(mark), 96);
    assert.ok(fs.statSync(mark).size < 6000, `${mark} stays small`);
  }
});
