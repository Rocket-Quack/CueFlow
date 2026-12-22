'use client';

import Markdown from 'react-markdown';
import { legalTemplate } from '../lib/legal';
import type { LegalSettings, Locale, PublicConfig } from '../lib/types';

export function LegalEditor({ value, onChange, locale }: { value: LegalSettings | undefined; onChange: (value: LegalSettings) => void; locale: Locale }) {
  const de = locale === 'de';
  const documents = { ...legalTemplate(), ...value };
  return <section className="legal-editor" aria-labelledby="legal-editor-title">
    <h2 id="legal-editor-title">{de ? 'Datenschutz & Impressum' : 'Privacy & legal notice'}</h2>
    <p className="hint">{de ? 'Diese Texte sind öffentlich und gelten für beide Sprachansichten. Trage die Angaben deines Betriebs ein. Überschriften, Listen und Links lassen sich mit Markdown formatieren; die Vorschau zeigt das Ergebnis. HTML und Bilder sind nicht erlaubt.' : 'These documents are public and shared by both language views. Enter your business details. Use Markdown for headings, lists and links, and check the preview. HTML and images are not allowed.'}</p>
    <p className="notice">{de ? 'Vor Veröffentlichung alle Platzhalter ersetzen und die Texte rechtlich prüfen lassen. Keine Passwörter oder vertraulichen Daten eintragen. Angaben zur Aufbewahrung müssen zu euren Abläufen passen: Buchungen werden nach ihrem Ende automatisch gelöscht, E-Mails, Protokolle und Backups nicht. Änderungen an diesen Texten ändern keine Löschfristen.' : 'Replace every placeholder and have the documents legally reviewed before publication. Do not enter passwords or confidential information. Retention details must match your practices: bookings are automatically deleted after they end, but emails, logs and backups are not. Editing these documents does not change deletion schedules.'}</p>
    {(['privacyMarkdown', 'imprintMarkdown'] as const).map(key => <section key={key} className="legal-markdown-editor">
      <label htmlFor={`legal-${key}`}>{key === 'privacyMarkdown' ? de ? 'Datenschutzerklärung (Markdown)' : 'Privacy notice (Markdown)' : de ? 'Impressum (Markdown)' : 'Legal notice (Markdown)'}<textarea id={`legal-${key}`} rows={20} maxLength={24000} value={documents[key]} onChange={event => onChange({ ...documents, [key]: event.target.value })} /></label>
      <details><summary>{de ? 'Vorschau' : 'Preview'}</summary><div className="legal-markdown"><Markdown skipHtml disallowedElements={['img']}>{documents[key]}</Markdown></div></details>
    </section>)}
  </section>;
}

export function LegalDocument({ config, kind, locale }: { config: PublicConfig; kind: 'privacy' | 'imprint'; locale: Locale }) {
  const markdown = config.legal?.[kind === 'privacy' ? 'privacyMarkdown' : 'imprintMarkdown'] ?? legalTemplate()[kind === 'privacy' ? 'privacyMarkdown' : 'imprintMarkdown'];
  return <article className="legal-document content-shell" id={kind === 'privacy' ? 'datenschutz' : 'impressum'}>
    <span className="eyebrow">{config.settings.venueName}</span>
    <h1>{kind === 'privacy' ? locale === 'de' ? 'Datenschutzerklärung' : 'Privacy notice' : locale === 'de' ? 'Impressum' : 'Legal notice'}</h1>
    <div className="legal-markdown"><Markdown skipHtml disallowedElements={['img']}>{markdown}</Markdown></div>
  </article>;
}
