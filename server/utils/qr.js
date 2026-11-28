"use strict";
// Minimal zero-dependency QR Code SVG generator (Byte mode, ECC-L, Auto Version 1-10)
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
let x = 1;
for (let i = 0; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function rsPoly(ecLen) {
  let p = [1];
  for (let i = 0; i < ecLen; i++) {
    const q = [1, EXP[i]];
    const next = new Array(p.length + 1).fill(0);
    for (let j = 0; j < p.length; j++) {
      next[j] ^= p[j];
      next[j + 1] ^= gfMul(p[j], q[1]);
    }
    p = next;
  }
  return p;
}

function rsEncode(data, ecLen) {
  const gen = rsPoly(ecLen);
  const res = [...data, ...new Array(ecLen).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = res[i];
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j++) {
      res[i + j] ^= gfMul(gen[j], factor);
    }
  }
  return res.slice(data.length);
}

// Version capacity & EC-L block tables (versions 1..10)
// [totalCodewords, ecPerBlock, blocksG1, dataG1, blocksG2, dataG2, alignPos]
const VER_L = [
  null,
  [26, 7, 1, 19, 0, 0, []],
  [44, 10, 1, 34, 0, 0, [6, 18]],
  [70, 15, 1, 55, 0, 0, [6, 22]],
  [100, 20, 1, 80, 0, 0, [6, 26]],
  [134, 26, 1, 108, 0, 0, [6, 30]],
  [172, 18, 2, 68, 0, 0, [6, 34]],
  [196, 20, 2, 78, 0, 0, [6, 22, 38]],
  [242, 24, 2, 97, 0, 0, [6, 24, 42]],
  [292, 30, 2, 116, 0, 0, [6, 26, 46]],
  [346, 18, 2, 68, 2, 69, [6, 28, 50]],
];

function chooseVersion(byteLen) {
  for (let v = 1; v <= 10; v++) {
    const [, , b1, d1, b2, d2] = VER_L[v];
    const capBytes = b1 * d1 + b2 * d2;
    const hdrBits = v < 10 ? 12 : 20;
    const neededBytes = Math.ceil((hdrBits + byteLen * 8 + 4) / 8);
    if (neededBytes <= capBytes) return v;
  }
  return 10;
}

function encodeQR(text) {
  const bytes = Buffer.from(String(text || ""), "utf8");
  const ver = chooseVersion(bytes.length);
  const [, ecLen, b1, d1, b2, d2, align] = VER_L[ver];
  const totalData = b1 * d1 + b2 * d2;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, ver < 10 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  for (let i = 0; i < 4 && bits.length < totalData * 8; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    codewords.push(val);
  }
  const pads = [0xec, 0x11];
  let pi = 0;
  while (codewords.length < totalData) {
    codewords.push(pads[pi++ % 2]);
  }

  const blocks = [];
  const ecBlocks = [];
  let off = 0;
  for (let i = 0; i < b1; i++) {
    const blk = codewords.slice(off, off + d1);
    off += d1;
    blocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecLen));
  }
  for (let i = 0; i < b2; i++) {
    const blk = codewords.slice(off, off + d2);
    off += d2;
    blocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecLen));
  }

  const finalBits = [];
  const maxD = Math.max(d1, d2);
  for (let i = 0; i < maxD; i++) {
    for (const blk of blocks) {
      if (i < blk.length) for (let b = 7; b >= 0; b--) finalBits.push((blk[i] >> b) & 1);
    }
  }
  for (let i = 0; i < ecLen; i++) {
    for (const ec of ecBlocks) {
      for (let b = 7; b >= 0; b--) finalBits.push((ec[i] >> b) & 1);
    }
  }

  const size = ver * 4 + 17;
  const grid = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  const setFixed = (r, c, v) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      grid[r][c] = v;
      reserved[r][c] = 1;
    }
  };
  const finder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const rr = r0 + dr, cc = c0 + dc;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const on = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFixed(rr, cc, on ? 1 : 0);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    setFixed(6, i, i % 2 === 0 ? 1 : 0);
    setFixed(i, 6, i % 2 === 0 ? 1 : 0);
  }
  setFixed(size - 8, 8, 1);

  for (const r of align) {
    for (const c of align) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const on = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setFixed(r + dr, c + dc, on ? 1 : 0);
        }
      }
    }
  }

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = 1;
    if (i < 7) reserved[size - 1 - i][8] = 1;
  }

  // Reserve and place 18-bit Version Information for Version >= 7 (ISO/IEC 18004)
  if (ver >= 7) {
    const VER_INFO = {
      7: 0x07c94,
      8: 0x085bc,
      9: 0x09a99,
      10: 0x0a4d3,
    };
    const bits18 = VER_INFO[ver] || 0;
    for (let i = 0; i < 18; i++) {
      const bit = (bits18 >> i) & 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFixed(r, c, bit);
      setFixed(c, r, bit);
    }
  }

  // Place data bits with Mask 0 ((r + c) % 2 === 0)
  let bitIdx = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const row = up ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (reserved[row][c]) continue;
        const bit = bitIdx < finalBits.length ? finalBits[bitIdx++] : 0;
        const masked = (row + c) % 2 === 0 ? bit ^ 1 : bit;
        grid[row][c] = masked;
      }
    }
    up = !up;
  }

  // Format bits for ECC-L (01) and Mask 0 (000) -> 01000 -> BCH(15,5) + mask 101010000010010 = 111011111000100
  const fmt = [1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0];
  const c1 = [0, 1, 2, 3, 4, 5, 7, 8];
  const r2 = [8, 7, 5, 4, 3, 2, 1, 0];
  for (let i = 0; i < 8; i++) grid[8][c1[i]] = fmt[i];
  for (let i = 0; i < 7; i++) grid[r2[i + 1]][8] = fmt[8 + i];
  for (let i = 0; i < 7; i++) grid[size - 1 - i][8] = fmt[i];
  for (let i = 0; i < 8; i++) grid[8][size - 8 + i] = fmt[7 + i];

  return { size, grid };
}

function generateQrSvg(text, pxSize = 220) {
  const { size, grid } = encodeQR(text);
  const quiet = 4;
  const total = size + quiet * 2;
  let paths = "";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c] === 1) {
        paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${pxSize}" height="${pxSize}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths}" fill="#000000"/></svg>`;
}

module.exports = { generateQrSvg };
