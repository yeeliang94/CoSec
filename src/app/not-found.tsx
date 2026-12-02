import { RecordUnavailable } from '@/components/ui/access';

// A missing record and one outside the reader's access read the same (prototype section 9).
export default function NotFound() {
  return <RecordUnavailable listHref="/resolutions" listLabel="Resolutions" />;
}
