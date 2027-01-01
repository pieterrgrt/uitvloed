// Verstuurt de inlogmail en de berichten van het contactformulier. Zonder SMTP_URL wordt de link alleen in het logboek gezet (voor lokaal testen).
import nodemailer from 'nodemailer';

// Korter dan de 60 seconden van nginx, zodat de bezoeker onze eigen melding krijgt als de mailserver hangt.
export function metWachttijd(smtpUrl) {
  const url = new URL(smtpUrl);
  for (const [naam, ms] of [['connectionTimeout', 10000], ['greetingTimeout', 10000], ['socketTimeout', 20000]]) {
    if (!url.searchParams.has(naam)) url.searchParams.set(naam, ms);
  }
  return url.href;
}

export function maakMailer({ smtpUrl, afzender, transport }) {
  if (!smtpUrl && !transport) {
    return {
      async stuur({ aan, onderwerp, tekst }) {
        console.log(`[mail naar ${aan}] ${onderwerp}\n${tekst}`);
      },
    };
  }
  const post = transport ?? nodemailer.createTransport(metWachttijd(smtpUrl));
  return {
    async stuur({ aan, onderwerp, tekst, html, antwoordAan }) {
      await post.sendMail({ from: afzender, to: aan, subject: onderwerp, text: tekst, html, replyTo: antwoordAan });
    },
  };
}

// Bericht van het contactformulier. Alleen platte tekst: wat de bezoeker schreef, wordt nergens HTML.
export function contactmail({ naam, email, bericht }) {
  return { onderwerp: 'Contactformulier uitvloed', tekst: `Van: ${naam || '(geen naam)'} <${email}>\n\n${bericht}\n`, antwoordAan: email };
}

export function inlogmail(link) {
  const tekst = `Hallo,

Klik op deze link om in te loggen bij uitvloed:
${link}

De link werkt één keer en vervalt na 15 minuten. Heb je dit niet aangevraagd? Dan kun je deze mail negeren.

uitvloed · uitvloed.nl`;
  const html = `<div style="font-family: Georgia, serif; font-size: 18px; line-height: 1.5; color: #121211; max-width: 520px">
<p style="font-family: Helvetica, Arial, sans-serif; font-weight: 700; font-size: 34px; line-height: 1; letter-spacing: -2px; background: #dd9a22; color: #4a0f14; margin: 0 0 24px; padding: 40px 20px 14px">uitvloed</p>
<p>Klik op de knop om in te loggen.</p>
<p><a href="${link}" style="display: inline-block; background: #4a0f14; color: #f3c463; font-family: Helvetica, Arial, sans-serif; font-weight: 700; font-size: 17px; padding: 15px 26px; text-decoration: none">Inloggen</a></p>
<p style="font-size: 16px; color: #55544f">De link werkt één keer en vervalt na 15 minuten. Heb je dit niet aangevraagd? Dan kun je deze mail negeren.</p>
</div>`;
  return { onderwerp: 'Je inloglink voor uitvloed', tekst, html };
}

const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

// '2027-03-31' wordt '31 maart 2027'; iets anders geeft niets terug.
function datumTekst(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m && MAANDEN[Number(m[2]) - 1] ? `${Number(m[3])} ${MAANDEN[Number(m[2]) - 1]} ${m[1]}` : '';
}

// Bevestiging na een nieuwe reservering. Platte tekst.
export function reserveringsmail({ titel, auteur, nummer, einddatum, url }) {
  const boek = auteur ? `${titel} van ${auteur}` : titel;
  const eind = datumTekst(einddatum);
  const tekst = `Hallo,

Je hebt nummer ${nummer}, ${boek}, gereserveerd. Reserveren is gratis en je zit nergens aan vast.${eind ? `\n\nJe kunt reserveren tot ${eind}.` : ''}

Je kunt je reservering op elk moment annuleren via ${url}

uitvloed · uitvloed.nl`;
  return { onderwerp: `Je reservering van ${titel}`, tekst };
}

// Korte bevestiging na het annuleren van een reservering. Platte tekst.
export function annuleringsmail({ titel }) {
  const tekst = `Hallo,

Je reservering van ${titel} is geannuleerd. Je ontvangt hierover verder niets meer.

uitvloed · uitvloed.nl`;
  return { onderwerp: `Je reservering van ${titel} is geannuleerd`, tekst };
}
