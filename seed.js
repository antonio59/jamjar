import 'dotenv/config';
import { createUser, getUserByUsername } from './server/database.js';

const parentPin = process.env.PARENT_PIN;
const cristinaPin = process.env.CRISTINA_PIN;
const isabellaPin = process.env.ISABELLA_PIN;
const sebastianoPin = process.env.SEBASTIANO_PIN;

if (!parentPin && !cristinaPin && !isabellaPin && !sebastianoPin) {
  console.error(
    'Error: Set at least one PIN env var (PARENT_PIN, CRISTINA_PIN, ISABELLA_PIN, SEBASTIANO_PIN)',
  );
  process.exit(1);
}

const accounts = [
  { username: 'parent', pin: parentPin, role: 'parent', profile: null, displayName: 'Parent', emoji: '👨‍👩‍👧‍👦' },
  { username: 'cristina', pin: cristinaPin, role: 'child', profile: 'yoto', displayName: 'Cristina', emoji: '👧' },
  { username: 'isabella', pin: isabellaPin, role: 'child', profile: 'dap', displayName: 'Isabella', emoji: '👩' },
  { username: 'sebastiano', pin: sebastianoPin, role: 'child', profile: 'sebastiano', displayName: 'Sebastiano', emoji: '🔊' },
];

console.log('Seeding database...');

for (const acc of accounts) {
  if (!acc.pin) continue;
  if (getUserByUsername(acc.username)) {
    console.log(`↩ ${acc.displayName} (${acc.username}) already exists — skipped`);
    continue;
  }
  createUser(acc.username, acc.pin, acc.role, acc.profile, acc.displayName, acc.emoji);
  console.log(`✅ ${acc.displayName} (${acc.profile || acc.role}) account created`);
}

console.log('\n🎉 Database seed complete!');
