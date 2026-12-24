// F52-j 비서가 만든 파일: 묻지 않고 내려받기 폴더에 저장하고(같은 이름은 번호) 다 받으면 그 폴더를 연다
const fs = require("node:fs");
const path = require("node:path");

exports.saveDownloads = (session, dir, show) => session.on("will-download", (_e, item) => {
  const { name, ext } = path.parse(path.basename(item.getFilename()) || "file");
  let to = path.join(dir, name + ext);
  for (let n = 1; fs.existsSync(to); n++) to = path.join(dir, `${name} (${n})${ext}`);
  item.setSavePath(to);
  item.once("done", (_x, state) => { if (state === "completed") show(to); });
});
