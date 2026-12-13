/* eslint-disable no-console */
const path = require("node:path");
const sharp = require("sharp");

const map = {
  1: "birthday",
  2: "anniversary",
  3: "newyear",
  4: "christmas",
  5: "valentines",
  6: "feb23",
  7: "march8",
  8: "kids",
  9: "other",
};

(async () => {
  for (const [num, id] of Object.entries(map)) {
    const src = path.join(__dirname, `../design/1/${num}.png`);
    for (const w of [320, 640]) {
      const base = path.join(__dirname, `../apps/web/public/img/occasion-${id}-${w}`);
      const img = sharp(src).resize({ width: w });
      await img.clone().webp({ quality: 82 }).toFile(`${base}.webp`);
      await img.clone().avif({ quality: 55 }).toFile(`${base}.avif`);
    }
    console.log(id, "готово");
  }
})();
