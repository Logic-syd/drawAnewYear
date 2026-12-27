import {crc32,deflateSync} from "node:zlib";
function chunk(tag, b) {
  const name = Buffer.from(tag);
  const buf = Buffer.alloc(12 + b.length);
  buf.writeUInt32BE(b.length);
  name.copy(buf, 4);
  b.copy(buf, 8);
  buf.writeUInt32BE(crc32(buf.subarray(4, -4)), buf.length - 4);
  return buf;
}
// Losslessly reconstruct the already normalised 1440px test input. The Web
// Worker itself must produce *exactly* the 960px JPEG sent to the model.
export function png({ width: w, height: h, data }) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 6;
  const stride = w * 4,
    scan = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++)
    scan.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(scan, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
