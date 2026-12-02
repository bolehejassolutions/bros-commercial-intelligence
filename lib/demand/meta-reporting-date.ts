const accountDate = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
});

export function demandMetaReportingDate(date: Date): string {
  const parts = Object.fromEntries(accountDate.formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
