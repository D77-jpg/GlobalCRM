const fs = require('node:fs');
const path = require('node:path');
const { NtExecutable, NtExecutableResource, Data, Resource } = require('resedit');

function parseVersionTuple(versionStr) {
  const parts = String(versionStr || '3.2.2')
    .replace(/[^0-9.]/g, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  while (parts.length < 4) parts.push(0);
  return parts.slice(0, 4);
}

/**
 * Stamps desktop/assets/icon.ico and Product/Version metadata directly onto the
 * packed Windows executable using pure-JS `resedit`, avoiding winCodeSign
 * macOS symlink extraction issues on Windows hosts without Developer Mode.
 */
function stampWindowsExecutable(exePath, icoPath, versionStr, productName = 'GlobalCRM') {
  const exeBuf = fs.readFileSync(exePath);
  const icoBuf = fs.readFileSync(icoPath);

  const exe = NtExecutable.from(exeBuf, { ignoreCert: true });
  const res = NtExecutableResource.from(exe);

  const iconFile = Data.IconFile.from(icoBuf);
  const existingGroups = Resource.IconGroupEntry.fromEntries(res.entries);
  const targetGroupId = existingGroups.length > 0 ? existingGroups[0].id : 1;
  const targetLang = existingGroups.length > 0 ? existingGroups[0].lang : 1033;

  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    targetGroupId,
    targetLang,
    iconFile.icons.map((item) => item.data),
  );

  const [major, minor, patch, build] = parseVersionTuple(versionStr);
  const viList = Resource.VersionInfo.fromEntries(res.entries);
  if (viList.length > 0) {
    const vi = viList[0];
    vi.setFileVersion(major, minor, patch, build, targetLang);
    vi.setProductVersion(major, minor, patch, build, targetLang);
    const langs = vi.getAllLanguagesForStringValues();
    const strLang = langs.length > 0 ? langs[0] : { lang: 1033, codepage: 1200 };
    vi.setStringValues(strLang, {
      ProductName: productName,
      FileDescription: `${productName} AI Sales Workspace`,
      CompanyName: productName,
      OriginalFilename: `${productName}.exe`,
      InternalName: productName,
      FileVersion: `${major}.${minor}.${patch}.${build}`,
      ProductVersion: String(versionStr || `${major}.${minor}.${patch}`),
    });
    vi.outputToResourceEntries(res.entries);
  }

  res.outputResource(exe);
  const outBuf = Buffer.from(exe.generate());
  fs.writeFileSync(exePath, outBuf);
}

async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const productFilename = context.packager?.appInfo?.productFilename || 'GlobalCRM';
  const versionStr = context.packager?.appInfo?.version || '3.2.2';
  const exePath = path.join(context.appOutDir, `${productFilename}.exe`);
  const icoPath = path.resolve(__dirname, '../assets/icon.ico');

  if (!fs.existsSync(exePath)) {
    throw new Error(`[after-pack-icon] Executable not found: ${exePath}`);
  }
  if (!fs.existsSync(icoPath)) {
    throw new Error(`[after-pack-icon] Icon file not found: ${icoPath}`);
  }

  stampWindowsExecutable(exePath, icoPath, versionStr, productFilename);
  console.log(`[after-pack-icon] Stamped ${path.basename(icoPath)} + v${versionStr} metadata into ${exePath}`);
}

module.exports = afterPack;
module.exports.stampWindowsExecutable = stampWindowsExecutable;
