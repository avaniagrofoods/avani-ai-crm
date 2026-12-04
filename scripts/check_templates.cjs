const https = require('https');
const fs = require('fs');

function fetchGraph(path, token) {
  return new Promise((resolve, reject) => {
    const url = `https://graph.facebook.com/v21.0/${path}${path.includes('?') ? '&' : '?'}access_token=${token}`;
    https.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(data) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: data });
        }
      });
    }).on('error', reject);
  });
}

async function main() {
  const envContent = fs.readFileSync('.env.local', 'utf8');
  let token = '';
  const match = envContent.match(/WHATSAPP_API_TOKEN=["']?([^"'\r\n]+)["']?/);
  if (match) token = match[1];

  console.log('--- Checking Templates for 1062614709598311 ---');
  const t1 = await fetchGraph('1062614709598311/message_templates?limit=100', token);
  console.log('Template count for 1062614709598311:', t1.data?.data?.length);
  if (t1.data?.data) {
    console.log('Templates sample:', t1.data.data.slice(0, 5).map(t => ({ name: t.name, status: t.status, category: t.category, language: t.language })));
  }

  console.log('--- Checking Templates for 1678274387028723 ---');
  const t2 = await fetchGraph('1678274387028723/message_templates?limit=100', token);
  console.log('Template count for 1678274387028723:', t2.data?.data?.length);
  if (t2.data?.data) {
    console.log('Templates:', t2.data.data.map(t => ({ name: t.name, status: t.status })));
  }
}

main().catch(console.error);
