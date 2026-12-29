const DAY = 86_400_000;
/** The calendar day a moment falls on, `offset` minutes east of UTC. */
export const dayOf = (ms: number, offset: number) => new Date(ms + offset * 60_000).toISOString().slice(0, 10);
export const dayStart = (day: string, offset: number) => Date.parse(day + "T00:00:00Z") - offset * 60_000;
export const addDays = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
export const yearBefore = (day: string) => `${Number(day.slice(0, 4)) - 1}${day.slice(4) === "-02-29" ? "-02-28" : day.slice(4)}`;
/** How much of the day that `now` falls on has passed, 0 to 1. */
export const dayPart = (now: number, offset: number) => (now - dayStart(dayOf(now, offset), offset)) / DAY;
