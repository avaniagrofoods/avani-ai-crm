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

  console.log('--- 1. Querying Phone Number 1147494668457940 ---');
  const phoneRes = await fetchGraph('1147494668457940?fields=id,display_phone_number,verified_name,quality_rating,code_verification_status,account_mode,platform_type', token);
  console.log('Phone Result:', JSON.stringify(phoneRes, null, 2));

  console.log('--- 2. Querying WABA 1062614709598311 ---');
  const wabaRes = await fetchGraph('1062614709598311?fields=id,name,currency,timezone_id,message_template_namespace,phone_numbers{id,display_phone_number,verified_name,quality_rating}', token);
  console.log('WABA 1062614709598311 Result:', JSON.stringify(wabaRes, null, 2));

  console.log('--- 3. Querying WABA 1678274387028723 ---');
  const waba2Res = await fetchGraph('1678274387028723?fields=id,name,currency,timezone_id,phone_numbers{id,display_phone_number,verified_name}', token);
  console.log('WABA 1678274387028723 Result:', JSON.stringify(waba2Res, null, 2));

  console.log('--- 4. Querying Business Portfolio 130700309306240 ---');
  const bizRes = await fetchGraph('130700309306240?fields=id,name,primary_page,vertical', token);
  console.log('Business Portfolio Result:', JSON.stringify(bizRes, null, 2));
}

main().catch(console.error);
