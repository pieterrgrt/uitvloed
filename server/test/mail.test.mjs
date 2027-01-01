import { test } from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import { annuleringsmail, contactmail, inlogmail, reserveringsmail, maakMailer, metWachttijd } from '../src/mail.mjs';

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

test('het contactbericht krijgt de bezoeker als antwoordadres', async () => {
  const verzonden = [];
  const mailer = maakMailer({ afzender: 'uitvloed <post@uitvloed.nl>', transport: { async sendMail(mail) { verzonden.push(mail); } } });
  await mailer.stuur({ aan: 'post@voorbeeld.nl', ...contactmail({ naam: '', email: 'ada@voorbeeld.nl', bericht: 'Hoi' }) });
  assert.equal(verzonden[0].replyTo, 'ada@voorbeeld.nl');
  assert.equal(verzonden[0].text, 'Van: (geen naam) <ada@voorbeeld.nl>\n\nHoi\n');
});

test('de verbinding met de mailserver heeft een korte wachttijd en houdt de inloggegevens', () => {
  const { options } = nodemailer.createTransport(metWachttijd('smtp://ada:ge%40heim@mail.voorbeeld.nl:587')).transporter;
  assert.equal(options.connectionTimeout, 10000);
  assert.equal(options.socketTimeout, 20000);
  assert.equal(options.host, 'mail.voorbeeld.nl');
  assert.deepEqual([options.auth.user, options.auth.pass], ['ada', 'ge@heim']);
});

test('de reserveringsmail noemt boek, einddatum en de link om te annuleren', () => {
  const mail = reserveringsmail({ titel: 'De stille kade', auteur: 'Marieke Vondel', nummer: 7, einddatum: '2027-03-31', url: 'https://uitvloed.nl/account/' });
  assert.equal(mail.onderwerp, 'Je reservering van De stille kade');
  assert.match(mail.tekst, /De stille kade van Marieke Vondel/);
  assert.match(mail.tekst, /gratis/);
  assert.match(mail.tekst, /31 maart 2027/);
  assert.ok(mail.tekst.includes('https://uitvloed.nl/account/'));
  assert.equal(mail.html, undefined);
});

test('de reserveringsmail laat de einddatum weg als die ontbreekt', () => {
  const mail = reserveringsmail({ titel: 'X', auteur: '', nummer: 1, url: 'https://uitvloed.nl/account/' });
  assert.doesNotMatch(mail.tekst, /tot /);
});

test('de annuleringsmail noemt de titel', () => {
  const mail = annuleringsmail({ titel: 'De stille kade' });
  assert.match(mail.onderwerp, /geannuleerd/);
  assert.match(mail.tekst, /De stille kade/);
});
