import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inlogmail, maakMailer } from '../src/mail.mjs';

const token = 'geheim-token-123';
const link = `https://uitvloed.nl/account/?token=${token}`;

test('de inlogmail bevat de link en niet het token in het onderwerp', () => {
  const mail = inlogmail(link);
  assert.equal(mail.onderwerp, 'Je inloglink voor uitvloed');
  assert.ok(!mail.onderwerp.includes(token));
  assert.ok(mail.tekst.includes(link));
  assert.ok(mail.html.includes(`href="${link}"`));
  assert.match(mail.tekst, /één keer/);
});

test('de mailer verstuurt de inlogmail via het transport', async () => {
  const verzonden = [];
  const transport = { async sendMail(mail) { verzonden.push(mail); } };
  const mailer = maakMailer({ afzender: 'uitvloed <post@uitvloed.nl>', transport });

  await mailer.stuur({ aan: 'lezer@voorbeeld.nl', ...inlogmail(link) });

  assert.equal(verzonden.length, 1);
  assert.equal(verzonden[0].from, 'uitvloed <post@uitvloed.nl>');
  assert.equal(verzonden[0].to, 'lezer@voorbeeld.nl');
  assert.equal(verzonden[0].subject, 'Je inloglink voor uitvloed');
  assert.ok(!verzonden[0].subject.includes(token));
  assert.ok(verzonden[0].text.includes(link));
  assert.ok(verzonden[0].html.includes(link));
});
