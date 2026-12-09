'use client';

import { useRef, useState } from 'react';
import type { Table, RoomFeature, Locale, RoomSize } from '../lib/types';
import { roomBounds, roomContains, roomExtent } from '../lib/room';

type Selection = { kind: 'table' | 'feature'; id: string } | null;
type Props = {
  tables: Table[];
  features: RoomFeature[];
  locale: Locale;
  selected?: string;
  available?: string[];
  onSelect?: (id: string) => void;
  editable?: boolean;
  onChange?: (tables: Table[], features: RoomFeature[]) => void;
  room?: RoomSize;
  onRoomChange?: (room: RoomSize | undefined) => void;
};

export default function RoomMap({ tables, features, locale, selected, available, onSelect, editable, onChange, room, onRoomChange }: Props) {
  const de = locale === 'de';
  const [selection, setSelection] = useState<Selection>(null);
  const [sizeError, setSizeError] = useState('');
  const drag = useRef<{ selection: NonNullable<Selection>; dx: number; dy: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const selectedItem = selection?.kind === 'table' ? tables.find(t => t.id === selection.id) : features.find(f => f.id === selection?.id);
  const extent = roomExtent(tables, features);
  const viewport = room ? { x: 0, y: 0, ...room } : editable ? { x: 0, y: 0, width: Math.max(1000, extent.width), height: Math.max(650, extent.height) } : roomBounds(tables, features);
  const roomWidth = viewport.width, roomHeight = viewport.height;

  function update(patch: Partial<Table & RoomFeature>) {
    if (!selection || !onChange) return;
    onChange(selection.kind === 'table' ? tables.map(t => t.id === selection.id ? { ...t, ...patch } : t) : tables,
      selection.kind === 'feature' ? features.map(f => f.id === selection.id ? { ...f, ...patch } : f) : features);
  }
  function point(event: React.PointerEvent) {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const p = svg.createSVGPoint(); p.x = event.clientX; p.y = event.clientY;
    const matrix = svg.getScreenCTM();
    return matrix ? p.matrixTransform(matrix.inverse()) : { x: 0, y: 0 };
  }
  function start(event: React.PointerEvent<SVGGElement>, item: Table | RoomFeature, kind: 'table' | 'feature') {
    if (!editable) { if (kind === 'table' && (!available || available.includes(item.id))) onSelect?.(item.id); return; }
    event.preventDefault();
    const p = point(event); const next = { kind, id: item.id };
    setSelection(next); drag.current = { selection: next, dx: p.x - item.x, dy: p.y - item.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: React.PointerEvent) {
    if (!drag.current || !onChange) return;
    const p = point(event); const { selection: s, dx, dy } = drag.current;
    const patch = { x: Math.max(0, Math.round(p.x - dx)), y: Math.max(0, Math.round(p.y - dy)) };
    onChange(s.kind === 'table' ? tables.map(t => t.id === s.id ? { ...t, ...patch } : t) : tables,
      s.kind === 'feature' ? features.map(f => f.id === s.id ? { ...f, ...patch } : f) : features);
  }
  function add(kind: 'table' | 'wall' | 'window') {
    if (!onChange) return;
    const id = crypto.randomUUID();
    if (kind === 'table') onChange([...tables, { id, name: `${de ? 'Tisch' : 'Table'} ${tables.length + 1}`, x: 80, y: 80, width: 180, height: 100, rotation: 0, active: true }], features);
    else onChange(tables, [...features, { id, kind, x: 40, y: 40, width: 180, height: kind === 'wall' ? 16 : 10, rotation: 0 }]);
    setSelection({ kind: kind === 'table' ? 'table' : 'feature', id });
  }
  return <div className="room-wrap">
    {editable && <div className="toolbar"><button type="button" className="button secondary small" onClick={() => add('table')}>+ {de ? 'Tisch' : 'Table'}</button><button type="button" className="button secondary small" onClick={() => add('wall')}>+ {de ? 'Wand' : 'Wall'}</button><button type="button" className="button secondary small" onClick={() => add('window')}>+ {de ? 'Fenster' : 'Window'}</button></div>}
    {editable && onRoomChange && <section className="room-size-controls"><h3>{de ? 'Größe des Raumplans' : 'Room plan size'}</h3><div className="form-grid">{(['width', 'height'] as const).map(key => <label key={key}>{key === 'width' ? de ? 'Raumbreite' : 'Room width' : de ? 'Raumhöhe' : 'Room height'}<input type="number" min="200" max="12000" step="1" value={room?.[key] ?? viewport[key]} onChange={event => { if (!event.target.value) return; onRoomChange({ width: roomWidth, height: roomHeight, [key]: Number(event.target.value) }); setSizeError(''); }} /></label>)}</div><div className="toolbar"><button type="button" className="button secondary small" onClick={() => { if (!roomContains(tables, features, extent)) { setSizeError(de ? 'Ein gedrehtes Objekt ragt links oder oben über den Raum hinaus. Bitte verschiebe es zuerst nach innen.' : 'A rotated object extends beyond the top or left edge. Move it inside first.'); return; } onRoomChange(extent); setSizeError(''); }}>{de ? 'An Inhalt anpassen' : 'Fit to contents'}</button><button type="button" className="button secondary small" onClick={() => { onRoomChange(undefined); setSizeError(''); }}>{de ? 'Automatische Kundenansicht' : 'Automatic guest view'}</button></div><p className="hint">{de ? 'Feste Raumgröße oder automatische, kompakte Kundenansicht. Die automatische Ansicht entfernt leere Ränder; der Editor behält eine größere Arbeitsfläche. Änderungen werden erst beim Speichern veröffentlicht.' : 'Choose a fixed room size or an automatic compact guest view. Automatic view removes empty margins; the editor keeps a larger workspace. Changes are published only when saved.'}</p>{sizeError && <p className="notice error" role="alert">{sizeError}</p>}</section>}
    <svg ref={svgRef} className={`room-map ${editable ? 'editable' : ''}`} style={editable ? undefined : { maxWidth: `${560 * roomWidth / roomHeight}px`, marginInline: 'auto' }} viewBox={`${viewport.x} ${viewport.y} ${roomWidth} ${roomHeight}`} role="group" aria-label={de ? 'Raumplan' : 'Room map'} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <defs><pattern id="room-grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="currentColor" strokeWidth="1" opacity=".1" /></pattern></defs>
      <rect x={viewport.x + 3} y={viewport.y + 3} width={roomWidth - 6} height={roomHeight - 6} rx="16" fill="url(#room-grid)" stroke="currentColor" strokeOpacity=".2" strokeWidth="3" />
      {features.map(f => <g key={f.id} transform={`translate(${f.x} ${f.y}) rotate(${f.rotation} ${f.width / 2} ${f.height / 2})`} onPointerDown={e => start(e, f, 'feature')} className={selection?.id === f.id ? 'map-feature selected' : 'map-feature'}><rect width={f.width} height={f.height} rx="3" fill={f.kind === 'wall' ? '#738174' : '#9dd7df'} stroke={selection?.id === f.id ? '#e5c27b' : 'none'} strokeWidth="4" /><title>{f.kind === 'wall' ? (de ? 'Wand' : 'Wall') : (de ? 'Fenster' : 'Window')}</title></g>)}
      {tables.map(t => {
        const enabled = t.active && (!available || available.includes(t.id));
        const chosen = editable ? selection?.id === t.id : selected === t.id;
        return <g key={t.id} transform={`translate(${t.x} ${t.y}) rotate(${t.rotation} ${t.width / 2} ${t.height / 2})`} className={`map-table ${chosen ? 'selected' : ''} ${!enabled ? 'unavailable' : ''}`} role="button" tabIndex={editable || enabled ? 0 : -1} aria-label={`${t.name}${!enabled ? (de ? ', nicht verfügbar' : ', unavailable') : ''}`} aria-pressed={chosen} onPointerDown={e => start(e, t, 'table')} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (editable) setSelection({ kind: 'table', id: t.id }); else if (enabled) onSelect?.(t.id); } }}>
          <rect width={t.width} height={t.height} rx="12" fill="#624a2e" stroke={chosen ? '#f0d496' : '#927344'} strokeWidth={chosen ? 6 : 3} />
          <rect x="10" y="10" width={Math.max(1, t.width - 20)} height={Math.max(1, t.height - 20)} rx="7" fill={enabled ? '#24634b' : '#343c35'} />
          {[[10, 10], [t.width / 2, 8], [t.width - 10, 10], [10, t.height - 10], [t.width / 2, t.height - 8], [t.width - 10, t.height - 10]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="5" fill="#101b17" />)}
          <text x={t.width / 2} y={t.height / 2} dominantBaseline="middle" textAnchor="middle" fill="#f2eadc" fontSize="15" fontWeight="600">{t.name}</text>
        </g>;
      })}
    </svg>
    {!editable && <div className="map-legend"><span><i className="dot available" />{de ? 'Verfügbar' : 'Available'}</span><span><i className="dot chosen" />{de ? 'Deine Auswahl' : 'Your selection'}</span><span><i className="dot unavailable" />{de ? 'Nicht verfügbar' : 'Unavailable'}</span></div>}
    {editable && <><p className="hint">{de ? 'Objekt auswählen und ziehen. Position und Größe lassen sich auch exakt eingeben.' : 'Select and drag an object, or enter its exact position and size.'}</p>{selectedItem && <div className="object-editor">
      {selection?.kind === 'table' && <label>{de ? 'Name' : 'Name'}<input value={(selectedItem as Table).name} onChange={e => update({ name: e.target.value })} /></label>}
      {(['x', 'y', 'width', 'height', 'rotation'] as const).map(key => <label key={key}>{({ x: 'X', y: 'Y', width: de ? 'Breite' : 'Width', height: de ? 'Höhe' : 'Height', rotation: de ? 'Drehung (°)' : 'Rotation (°)' })[key]}<input type="number" min={key === 'rotation' ? undefined : key === 'width' || key === 'height' ? 1 : 0} value={selectedItem[key]} onChange={e => { if (e.target.value !== '') update({ [key]: Number(e.target.value) }); }} /></label>)}
      {selection?.kind === 'table' && <label className="checkbox"><input type="checkbox" checked={(selectedItem as Table).active} onChange={e => update({ active: e.target.checked })} />{de ? 'Aktiv' : 'Active'}</label>}
      <button type="button" className="button danger small" onClick={() => { if (!selection || !onChange) return; if (window.confirm(de ? 'Dieses Objekt entfernen?' : 'Remove this object?')) { onChange(selection.kind === 'table' ? tables.filter(t => t.id !== selection.id) : tables, selection.kind === 'feature' ? features.filter(f => f.id !== selection.id) : features); setSelection(null); } }}>{de ? 'Objekt entfernen' : 'Remove object'}</button>
    </div>}</>}
  </div>;
}
