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

async function run() {
  const token = loadToken();
  const phoneId = '1147494668457940';

  console.log('1. Querying Phone Number ID parent whatsapp_business_account...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/${phoneId}?fields=id,whatsapp_business_account`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log('Parent WABA query response:', await res.json());
  } catch (e) {
    console.error(e);
  }

  console.log('\n2. Querying 1062614709598311 fields...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/1062614709598311?fields=id,name,currency,timezone_id`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log('1062614709598311 response:', await res.json());
  } catch (e) {
    console.error(e);
  }

  console.log('\n3. Querying 1062614709598311/phone_numbers...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/1062614709598311/phone_numbers`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log('1062614709598311/phone_numbers response:', await res.json());
  } catch (e) {
    console.error(e);
  }

  console.log('\n4. Querying Business 130700309306240/owned_whatsapp_business_accounts...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/130700309306240/owned_whatsapp_business_accounts?fields=id,name,currency,timezone_id`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log('owned_whatsapp_business_accounts response:', await res.json());
  } catch (e) {
    console.error(e);
  }

  console.log('\n5. Querying Business 130700309306240/client_whatsapp_business_accounts...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/130700309306240/client_whatsapp_business_accounts?fields=id,name`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log('client_whatsapp_business_accounts response:', await res.json());
  } catch (e) {
    console.error(e);
  }
}

run().catch(console.error);
