'use strict';
// Usage: npm run create-admin -- <username> "<Full Name>" <password> [admin|officer]
const auth = require('../src/auth');

const [username, fullName, password, role = 'officer'] = process.argv.slice(2);
if (!username || !fullName || !password) {
  console.error('Usage: npm run create-admin -- <username> "<Full Name>" <password> [admin|officer]');
  process.exit(1);
}
try {
  auth.createAdmin({ username: username.toLowerCase(), fullName, password, role });
  console.log(`Created ${role} account '${username.toLowerCase()}'.`);
} catch (err) {
  console.error('Could not create account:', err.message);
  process.exit(1);
}
