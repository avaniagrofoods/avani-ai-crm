const fs = require('fs');

function loadToken() {
  const lines = fs.readFileSync('.env.local', 'utf8').split('\n');
  let token = '';
  for (const l of lines) {
    if (l.startsWith('WHATSAPP_TOKEN=')) {
      token = l.slice(15).trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return token;
}

async function inspect() {
  const token = loadToken();
  const phoneId = '1147494668457940';

  console.log('Querying phone fields...');
  const res = await fetch(`https://graph.facebook.com/v25.0/${phoneId}?fields=id,verified_name,display_phone_number,quality_rating,name_status,code_verification_status`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const data = await res.json();
  console.log('Phone Node Response:', JSON.stringify(data, null, 2));

  console.log('\nQuerying /me to see token identity...');
  const meRes = await fetch(`https://graph.facebook.com/v25.0/me?fields=id,name`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const meData = await meRes.json();
  console.log('Me Response:', JSON.stringify(meData, null, 2));

  console.log('\nQuerying WABA 1041498365427699 with simple fields id,name...');
  try {
    const wabaSimple = await fetch(`https://graph.facebook.com/v25.0/1041498365427699?fields=id,name`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const d = await wabaSimple.json();
    console.log('WABA simple response:', JSON.stringify(d, null, 2));
  } catch (e) {
    console.error(e);
  }

  console.log('\nQuerying /debug_token...');
  try {
    const dbgRes = await fetch(`https://graph.facebook.com/v25.0/debug_token?input_token=${token}&access_token=${token}`);
    const dbgData = await dbgRes.json();
    if (dbgData.data) {
      console.log('Token App ID:', dbgData.data.app_id);
      console.log('Token Type:', dbgData.data.type);
      console.log('Is Valid:', dbgData.data.is_valid);
      console.log('Expires At:', dbgData.data.expires_at === 0 ? 'NEVER (Permanent)' : new Date(dbgData.data.expires_at * 1000).toISOString());
      console.log('Data Access Expires At:', dbgData.data.data_access_expires_at ? new Date(dbgData.data.data_access_expires_at * 1000).toISOString() : 'N/A');
      console.log('Scopes Granted:', dbgData.data.scopes);
    } else {
      console.log('Debug Token Error:', JSON.stringify(dbgData));
    }
  } catch (e) {
    console.error(e);
  }
}

inspect().catch(console.error);
