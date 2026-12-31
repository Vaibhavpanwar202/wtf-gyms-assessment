export type Gym = { id: string; name: string };
export type Member = { id: string; name: string };
export type Slot = {
  id: string; gymId: string; title: string; startsAt: string;
  capacity: number; confirmedCount: number; waitlistCount: number;
};
export type Status = 'CONFIRMED' | 'WAITLISTED' | 'CANCELLED' | 'CHECKED_IN' | 'NO_SHOW';
export type Booking = {
  id: string; slotId: string; memberId: string; status: Status;
  waitlistPosition: number | null; checkedInAt: string | null;
};
export type MyBooking = Booking & { title: string; gymId: string; startsAt: string };
export type Roster = {
  slot: Slot;
  counts: { confirmed: number; checkedIn: number; waitlisted: number; noShow: number };
  bookings: (Booking & { memberName: string; planEnd: string })[];
};

/** `unsure` means we don't know whether the server acted, so a retry must reuse its key. */
export class ApiError extends Error {
  constructor(message: string, public unsure: boolean) {
    super(message);
  }
}

export async function api<T>(path: string, options: { method?: string; headers?: Record<string, string> } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...options, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ApiError("We couldn't reach the server. Check your connection and try again.", true);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    const unsure = response.status >= 500 || body === null;
    throw new ApiError(unsure ? 'The server had a problem. Please try again.' : body.error.message, unsure);
  }
  return body as T;
}

function randomKey() {
  // randomUUID is missing on plain-http LAN addresses (for example, testing on a phone).
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

const storageName = (member: string, slot: string) => `booking-key:${member}:${slot}`;
export const forgetKey = (member: string, slot: string) => sessionStorage.removeItem(storageName(member, slot));

/** One key per booking attempt. It survives failures and reloads until we get a clear answer. */
export async function bookSlot(member: string, slot: string): Promise<Booking> {
  const name = storageName(member, slot);
  const key = sessionStorage.getItem(name) ?? randomKey();
  sessionStorage.setItem(name, key);
  try {
    const booking = await api<Booking>(`/api/slots/${slot}/bookings`, {
      method: 'POST',
      headers: { 'X-Member-Id': member, 'Idempotency-Key': key },
    });
    forgetKey(member, slot);
    return booking;
  } catch (error) {
    if (error instanceof ApiError && !error.unsure) forgetKey(member, slot);
    throw error;
  }
}
