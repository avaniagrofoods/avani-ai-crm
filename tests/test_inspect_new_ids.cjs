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
  
  console.log('--- Checking templates on 1678274387028723 ---');
  const res1678 = await fetch('https://graph.facebook.com/v21.0/1678274387028723/message_templates', {
    headers: { Authorization: `Bearer ${token}` }
  });
  const data1678 = await res1678.json();
  console.log('1678274387028723 templates count:', data1678.data ? data1678.data.length : data1678);
  if (data1678.data) {
    data1678.data.forEach(t => console.log('  -', t.name, t.status, t.language));
  }

  console.log('\n--- Checking templates on 1062614709598311 ---');
  const res1062 = await fetch('https://graph.facebook.com/v21.0/1062614709598311/message_templates', {
    headers: { Authorization: `Bearer ${token}` }
  });
  const data1062 = await res1062.json();
  console.log('1062614709598311 templates count:', data1062.data ? data1062.data.length : data1062);
  if (data1062.data) {
    data1062.data.forEach(t => console.log('  -', t.name, t.status, t.language));
  }

  console.log('\n--- Checking subscribed_apps on 1678274387028723 ---');
  const resSub1678 = await fetch('https://graph.facebook.com/v21.0/1678274387028723/subscribed_apps', {
    headers: { Authorization: `Bearer ${token}` }
  });
  console.log('1678274387028723 subscribed_apps:', await resSub1678.json());
}
run();
