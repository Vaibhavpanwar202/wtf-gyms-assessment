export class AppError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
  body() {
    return { error: { code: this.code, message: this.message } };
  }
}

export const forbidden = (message = 'You do not have access to do that.') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `That ${what} does not exist.`);
export const alreadyBooked = () => new AppError(409, 'ALREADY_BOOKED', 'You already have a booking for this class.');
export const slotStarted = () => new AppError(409, 'SLOT_STARTED', 'This class has already started.');
export const cancelClosed = () =>
  new AppError(409, 'CANCEL_WINDOW_CLOSED', 'Cancellation closes 60 minutes before the class starts.');
export const checkInClosed = () =>
  new AppError(409, 'CHECKIN_WINDOW_CLOSED', 'Check-in is open from 15 minutes before to 20 minutes after the start.');
