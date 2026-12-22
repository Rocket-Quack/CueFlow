import type { Metadata } from 'next';
import CueFlow from '../../components/CueFlow';

export const metadata: Metadata = {
  title: 'Reservation confirmation',
  robots: { index: false, follow: false },
};

export default function ConfirmationPage() {
  return <CueFlow initialMode="confirmation" />;
}
