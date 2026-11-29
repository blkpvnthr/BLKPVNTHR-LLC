/**
 * Minimal zero-dependency ZIP writer (STORE / no compression) — enough to build
 * valid .xlsx and .docx (OOXML) packages, which are just ZIP archives of XML.
 * STORE avoids pulling in a deflate dependency; admin exports are small.
 */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0 ^ -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

/**
 * Build a ZIP Buffer from entries [{ name, data }] where data is a string or Buffer.
 * All times are fixed (deterministic output; scripts run without Date in some envs).
 */
export function zipSync(entries) {
  const files = entries.map((e) => ({
    name: Buffer.from(e.name, 'utf8'),
    data: Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8')
  }));
  const chunks = [];
  const central = [];
  let offset = 0;
  const DOS_TIME = 0;
  const DOS_DATE = 0x21; // 1980-01-01

  for (const f of files) {
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // local file header sig
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // flags: UTF-8 filename
    local.writeUInt16LE(0, 8); // method: STORE
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18); // compressed size
    local.writeUInt32LE(f.data.length, 22); // uncompressed size
    local.writeUInt16LE(f.name.length, 26);
    local.writeUInt16LE(0, 28); // extra len
    chunks.push(local, f.name, f.data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); // central dir sig
    cd.writeUInt16LE(20, 4); // version made by
    cd.writeUInt16LE(20, 6); // version needed
    cd.writeUInt16LE(0x0800, 8); // flags
    cd.writeUInt16LE(0, 10); // method
    cd.writeUInt16LE(DOS_TIME, 12);
    cd.writeUInt16LE(DOS_DATE, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(f.data.length, 20);
    cd.writeUInt32LE(f.data.length, 24);
    cd.writeUInt16LE(f.name.length, 28);
    cd.writeUInt16LE(0, 30); // extra
    cd.writeUInt16LE(0, 32); // comment
    cd.writeUInt16LE(0, 34); // disk
    cd.writeUInt16LE(0, 36); // internal attrs
    cd.writeUInt32LE(0, 38); // external attrs
    cd.writeUInt32LE(offset, 42); // local header offset
    central.push(cd, f.name);
    offset += local.length + f.name.length + f.data.length;
  }

  const cdBuf = Buffer.concat(central);
  const cdOffset = offset;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); // end of central dir sig
  end.writeUInt16LE(files.length, 8); // entries this disk
  end.writeUInt16LE(files.length, 10); // total entries
  end.writeUInt32LE(cdBuf.length, 12); // cd size
  end.writeUInt32LE(cdOffset, 16); // cd offset
  return Buffer.concat([...chunks, cdBuf, end]);
}
