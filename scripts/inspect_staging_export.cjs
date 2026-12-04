const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const xlsxPath = path.join(__dirname, 'staging_export_apr042.xlsx');
if (!fs.existsSync(xlsxPath)) {
  console.error('File not found:', xlsxPath);
  process.exit(1);
}

const zip = new AdmZip(xlsxPath);
const zipEntries = zip.getEntries();

const wbEntry = zip.getEntry('xl/workbook.xml');
if (wbEntry) {
  const wbText = zip.readAsText(wbEntry);
  const sheetMatches = [...wbText.matchAll(/name="([^"]+)"/g)].map(m => m[1]);
  console.log('SHEETS_COUNT:', sheetMatches.length);
  console.log('SHEETS:', sheetMatches);
}

const ssEntry = zip.getEntry('xl/sharedStrings.xml');
if (ssEntry) {
  const ssText = zip.readAsText(ssEntry);
  const strings = [...ssText.matchAll(/<t[^>]*>([^<]+)<\/t>/g)].map(m => m[1]);
  console.log('SHARED_STRINGS_COUNT:', strings.length);
  console.log('FIRST_25_STRINGS:', strings.slice(0, 25));
}
