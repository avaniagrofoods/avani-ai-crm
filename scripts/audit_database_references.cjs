const fs = require('fs');
const path = require('path');

function walk(dir, fileList = []) {
  fs.readdirSync(dir).forEach(file => {
    const fullPath = path.join(dir, file);
    if (fs.statSync(fullPath).isDirectory()) {
      if (file !== 'node_modules' && file !== '.next') walk(fullPath, fileList);
    } else if (file.endsWith('.ts') || file.endsWith('.tsx') || file.endsWith('.js') || file.endsWith('.cjs')) {
      fileList.push(fullPath);
    }
  });
  return fileList;
}

const files = walk('src');
const mongoUsage = [];
const clusterMatches = [];

files.forEach(f => {
  const c = fs.readFileSync(f, 'utf8');
  const hasMongo = c.includes('mongoose') || c.includes('mongodb') || c.includes('MONGODB_URI');
  const hasClusters = c.includes('rhpn2gh') || c.includes('xj6nhak') || c.includes('mlcxcp');
  if (hasMongo) mongoUsage.push(f);
  if (hasClusters) clusterMatches.push(f);
});

console.log('Files with MongoDB / Mongoose references in src/ (' + mongoUsage.length + '):');
console.log(mongoUsage.join('\n'));
console.log('\nFiles referencing Cluster IDs (rhpn2gh / xj6nhak / mlcxcp) in src/ (' + clusterMatches.length + '):');
console.log(clusterMatches.join('\n'));
