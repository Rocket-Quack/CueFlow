'use client';

import Markdown from 'react-markdown';
import { legalTemplate } from '../lib/legal';
import type { LegalSettings, Locale, PublicConfig } from '../lib/types';

export function LegalEditor({ value, onChange, locale }: { value: LegalSettings | undefined; onChange: (value: LegalSettings) => void; locale: Locale }) {
  const de = locale === 'de';
  const documents = { ...legalTemplate(), ...value };
  return <section className="legal-editor" aria-labelledby="legal-editor-title">
    <h2 id="legal-editor-title">{de ? 'Datenschutz & Impressum' : 'Privacy & legal notice'}</h2>
    <p className="hint">{de ? 'Beide Texte werden als Markdown gespeichert und öffentlich formatiert angezeigt. Die Vorschau entspricht der Darstellung auf den Unterseiten. Überschriften, Listen, Hervorhebungen und Links werden unterstützt; HTML und eingebettete Bilder sind deaktiviert. Der Text gilt für beide Sprachansichten.' : 'Both documents are saved as Markdown and publicly displayed as formatted content. Preview uses the same rendering as the public pages. Headings, lists, emphasis and links are supported; HTML and embedded images are disabled. The text is shared by both language views.'}</p>
    <p className="notice">{de ? 'Vor Veröffentlichung alle Platzhalter ersetzen und den Inhalt rechtlich prüfen. Alle Angaben sind öffentlich – keine Zugangsdaten eintragen. Texte ändern keine technischen Löschregeln: Buchungen werden nach ihrem Ende automatisch bereinigt; E-Mails, Protokolle und Backups sind gesondert zu behandeln.' : 'Replace all placeholders and legally review the content before publication. All entries are public—never enter credentials. Editing text does not change deletion rules: bookings are automatically cleaned up after they end; emails, logs and backups need separate retention policies.'}</p>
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
