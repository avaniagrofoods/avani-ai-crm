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

  console.log('1. Querying 1062614709598311 message_templates...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/1062614709598311/message_templates?limit=10`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const d = await res.json();
    console.log('1062614709598311 templates count:', d.data ? d.data.length : 0);
    if (d.data) {
      console.log('Sample templates from 1062614709598311:', d.data.slice(0, 3).map(t => ({ name: t.name, status: t.status, category: t.category })));
    } else {
      console.log('Templates error:', d);
    }
  } catch (e) {
    console.error(e);
  }

  console.log('\n2. Querying 1041498365427699 message_templates...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/1041498365427699/message_templates?limit=10`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const d = await res.json();
    console.log('1041498365427699 templates response:', d);
  } catch (e) {
    console.error(e);
  }

  console.log('\n3. Querying 1062614709598311 subscribed_apps...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/1062614709598311/subscribed_apps`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log('1062614709598311 subscribed_apps:', await res.json());
  } catch (e) {
    console.error(e);
  }

  console.log('\n4. Querying 1041498365427699 subscribed_apps...');
  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/1041498365427699/subscribed_apps`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log('1041498365427699 subscribed_apps:', await res.json());
  } catch (e) {
    console.error(e);
  }
}

run().catch(console.error);
