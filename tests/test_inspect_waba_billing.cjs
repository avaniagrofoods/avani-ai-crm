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
  const wabaId = '1062614709598311';

  console.log('1. Querying WABA 1062614709598311 account_review_status, purchase_order_number...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/${wabaId}?fields=id,name,account_review_status,currency,timezone_id,message_template_namespace`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log('WABA detailed fields:', await res.json());
  } catch (e) {
    console.error(e);
  }

  console.log('\n2. Querying WABA 1062614709598311/extended_credit_lines...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/${wabaId}/extended_credit_lines`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log('WABA extended_credit_lines:', await res.json());
  } catch (e) {
    console.error(e);
  }

  console.log('\n3. Querying WABA 1062614709598311/assigned_users...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/${wabaId}/assigned_users`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log('WABA assigned_users:', await res.json());
  } catch (e) {
    console.error(e);
  }
}

run().catch(console.error);
