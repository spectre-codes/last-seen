// Times and lengths of time in words. Everything in the time zone of the visitor's device.
const DAY: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
const HM: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: false };
export const clock = (ms: number, short = false): string => {
  const d = new Date(Math.round(ms / 60_000) * 60_000);
  return short ? d.toLocaleTimeString('en-GB', HM) : `${d.toLocaleDateString('en-GB', DAY)}, ${d.toLocaleTimeString('en-GB', HM)}`;
};
/** The day only if it is another one than `from`'s. */
export const later = (ms: number, from: number): string => clock(ms, new Date(ms).toDateString() === new Date(from).toDateString());
export const zone = (ms: number): string => new Intl.DateTimeFormat('en-GB', { timeZoneName: 'longOffset' }).formatToParts(ms).find((p) => p.type === 'timeZoneName')!.value.replace(/^GMT$/, 'UTC').replace('GMT', 'UTC');
export function minutes(m: number): string {
  const [h, r] = [Math.floor(Math.round(m) / 60), Math.round(m) % 60];
  return `${h ? `${h} h ` : ''}${r} min`;
}
/** For <input type="datetime-local">. */
export const local = (ms: number): string => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
