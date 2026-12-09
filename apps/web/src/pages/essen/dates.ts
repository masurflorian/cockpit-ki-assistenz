const WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const WDL = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const MON = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
];

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
export const addDays = (iso: string, n: number) => {
  const d = at(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const shortWeekday = (iso: string) => WD[at(iso).getUTCDay()] ?? "";
/** „Mittwoch, 18. November“ */
export const longDay = (iso: string) => {
  const d = at(iso);
  return `${WDL[d.getUTCDay()]}, ${d.getUTCDate()}. ${MON[d.getUTCMonth()]}`;
};
/** ISO-Kalenderwoche */
export const isoWeek = (iso: string) => {
  const d = at(iso);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return (
    1 +
    Math.round(((d.getTime() - first.getTime()) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7)
  );
};
/** „16. bis 22. November“ (Monat nur einmal, wenn gleich) */
export const range = (a: string, b: string) => {
  const x = at(a);
  const y = at(b);
  return x.getUTCMonth() === y.getUTCMonth()
    ? `${x.getUTCDate()}. bis ${y.getUTCDate()}. ${MON[y.getUTCMonth()]}`
    : `${x.getUTCDate()}. ${MON[x.getUTCMonth()]} bis ${y.getUTCDate()}. ${MON[y.getUTCMonth()]}`;
};
