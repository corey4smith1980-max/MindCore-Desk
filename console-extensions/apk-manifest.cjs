/* eslint-disable */
'use strict';

/**
 * Minimal Android binary-XML (AXML) reader: pulls package / versionCode /
 * versionName out of an APK's AndroidManifest.xml without aapt.
 * The manifest entry is extracted with python3's zipfile (reads only the
 * central directory + that one entry, so a 200+ MB APK is not loaded in RAM).
 */
const { execFile } = require('child_process');

const RES_ID_VERSION_CODE = 0x0101021b;
const RES_ID_VERSION_NAME = 0x0101021c;

function extractManifestBytes(apkPath) {
    return new Promise((resolve, reject) => {
        const py = [
            'import sys, zipfile',
            'z = zipfile.ZipFile(sys.argv[1])',
            "sys.stdout.buffer.write(z.read('AndroidManifest.xml'))",
        ].join('\n');
        execFile('python3', ['-c', py, apkPath], { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024, timeout: 60000 }, (err, stdout, stderr) => {
            if (err) return reject(new Error('not a readable APK (could not open it as a zip with AndroidManifest.xml)'));
            resolve(stdout);
        });
    });
}

function readStringPool(buf, off) {
    const hdrSize = buf.readUInt16LE(off + 2);
    const stringCount = buf.readUInt32LE(off + 8);
    const flags = buf.readUInt32LE(off + 16);
    const stringsStart = buf.readUInt32LE(off + 20);
    const utf8 = (flags & 0x100) !== 0;
    const strings = [];
    for (let i = 0; i < stringCount; i += 1) {
        let p = off + stringsStart + buf.readUInt32LE(off + hdrSize + i * 4);
        if (utf8) {
            let n = buf[p++]; if (n & 0x80) n = ((n & 0x7f) << 8) | buf[p++];
            let b = buf[p++]; if (b & 0x80) b = ((b & 0x7f) << 8) | buf[p++];
            strings.push(buf.toString('utf8', p, p + b));
        } else {
            let n = buf.readUInt16LE(p); p += 2;
            if (n & 0x8000) { n = ((n & 0x7fff) << 16) | buf.readUInt16LE(p); p += 2; }
            strings.push(buf.toString('utf16le', p, p + n * 2));
        }
    }
    return strings;
}

function parseAxmlManifest(buf) {
    if (buf.length < 8 || buf.readUInt16LE(0) !== 0x0003) throw new Error('AndroidManifest.xml is not binary XML');
    let off = buf.readUInt16LE(2);
    let strings = [];
    let resIds = [];
    while (off + 8 <= buf.length) {
        const type = buf.readUInt16LE(off);
        const size = buf.readUInt32LE(off + 4);
        if (size < 8) break;
        if (type === 0x0001) {
            strings = readStringPool(buf, off);
        } else if (type === 0x0180) {
            const n = (size - 8) / 4;
            resIds = [];
            for (let i = 0; i < n; i += 1) resIds.push(buf.readUInt32LE(off + 8 + i * 4));
        } else if (type === 0x0102) {
            const nameIdx = buf.readInt32LE(off + 20);
            if (strings[nameIdx] === 'manifest') {
                const attrStart = buf.readUInt16LE(off + 24);
                const attrSize = buf.readUInt16LE(off + 26);
                const attrCount = buf.readUInt16LE(off + 28);
                const out = {};
                for (let i = 0; i < attrCount; i += 1) {
                    const a = off + 16 + attrStart + i * attrSize;
                    const aName = buf.readInt32LE(a + 4);
                    const rawVal = buf.readInt32LE(a + 8);
                    const dType = buf[a + 15];
                    const data = buf.readUInt32LE(a + 16);
                    let name = strings[aName];
                    if (resIds[aName] === RES_ID_VERSION_CODE) name = 'versionCode';
                    if (resIds[aName] === RES_ID_VERSION_NAME) name = 'versionName';
                    if (name !== 'versionCode' && name !== 'versionName' && name !== 'package') continue;
                    out[name] = dType === 0x03 ? strings[rawVal >= 0 ? rawVal : data] : (dType >= 0x10 && dType <= 0x1f ? data : strings[rawVal]);
                }
                return out;
            }
        }
        off += size;
    }
    throw new Error('manifest element not found in AndroidManifest.xml');
}

async function readApkManifest(apkPath) {
    const m = parseAxmlManifest(await extractManifestBytes(apkPath));
    const versionCode = Number(m.versionCode);
    if (!Number.isInteger(versionCode) || versionCode <= 0) throw new Error('APK has no usable versionCode');
    return { packageName: String(m.package || ''), versionCode, versionName: String(m.versionName || '') };
}

module.exports = { readApkManifest, parseAxmlManifest };
