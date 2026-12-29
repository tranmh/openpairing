/**
 * A minimal valid PE32+ executable (one `.text` section holding `ret`, 1 KiB),
 * for the signing tests: osslsigncode signs and verifies it like any Windows
 * program, without the 87 MB node.exe of the build cache. Never run.
 */
export function tinyPe(marker = 0) {
  const b = Buffer.alloc(0x400);
  b.write("MZ", 0, "ascii");
  b.writeUInt32LE(0x40, 0x3c); // e_lfanew
  b.write("PE\0\0", 0x40, "binary");
  const coff = 0x44;
  b.writeUInt16LE(0x8664, coff); // x64
  b.writeUInt16LE(1, coff + 2); // one section
  b.writeUInt16LE(240, coff + 16); // optional header size (PE32+)
  b.writeUInt16LE(0x22, coff + 18); // executable, large address aware
  const opt = coff + 20;
  b.writeUInt16LE(0x20b, opt); // PE32+
  b.writeUInt32LE(0x200, opt + 4); // size of code
  b.writeUInt32LE(0x1000, opt + 16); // entry point
  b.writeUInt32LE(0x1000, opt + 20); // base of code
  b.writeBigUInt64LE(0x140000000n, opt + 24); // image base
  b.writeUInt32LE(0x1000, opt + 32); // section alignment
  b.writeUInt32LE(0x200, opt + 36); // file alignment
  b.writeUInt16LE(6, opt + 40); // OS version
  b.writeUInt16LE(6, opt + 48); // subsystem version
  b.writeUInt32LE(0x2000, opt + 56); // size of image
  b.writeUInt32LE(0x200, opt + 60); // size of headers
  b.writeUInt16LE(3, opt + 68); // console
  b.writeBigUInt64LE(0x100000n, opt + 72);
  b.writeBigUInt64LE(0x1000n, opt + 80);
  b.writeBigUInt64LE(0x100000n, opt + 88);
  b.writeBigUInt64LE(0x1000n, opt + 96);
  b.writeUInt32LE(16, opt + 108); // data directories (4 = the certificate table)
  const sec = opt + 240;
  b.write(".text", sec, "ascii");
  b.writeUInt32LE(0x10, sec + 8);
  b.writeUInt32LE(0x1000, sec + 12);
  b.writeUInt32LE(0x200, sec + 16);
  b.writeUInt32LE(0x200, sec + 20);
  b.writeUInt32LE(0x60000020, sec + 36); // code, execute, read
  b[0x200] = 0xc3; // ret
  b[0x201] = marker & 0xff;
  return b;
}
