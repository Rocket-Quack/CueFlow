export type Locale = 'en' | 'de';
export interface Table { id: string; name: string; x: number; y: number; width: number; height: number; rotation: number; active: boolean }
export interface RoomFeature { id: string; kind: 'wall' | 'window'; x: number; y: number; width: number; height: number; rotation: number }
export interface Closure { id: string; startDate: string; endDate: string; note: string }
export interface Settings { venueName: string; venueSlogan?: string; timezone: string; openingHours: { day: number; open: string; close: string; closed: boolean }[]; durations: number[]; slotInterval: number; holdMinutes: number; bookingDays: number; closures?: Closure[] }
export interface Reservation { id: string; tableId: string; firstName: string; lastName: string; email: string; phone: string; start: string; end: string; status: 'pending' | 'confirmed' | 'cancelled'; locale: Locale }
export interface ReservationConfirmation { reservation: Reservation; tableName: string; timezone: string }
export interface LegalSettings { privacyMarkdown?: string; imprintMarkdown?: string }
export interface RoomSize { width: number; height: number }
export interface PublicConfig { settings: Settings; tables: Table[]; features: RoomFeature[]; room?: RoomSize; legal?: LegalSettings; logo?: string }
export type Role = 'admin' | 'cashier';
