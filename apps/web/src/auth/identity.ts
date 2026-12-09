/**
 * FS-15-IDENT: the display form of the Employee ID on the change-password screen. The stored digits
 * are shown as they are (D024: leading zeros kept, no padding); the `EMP-` prefix is display only
 * (D049). An empty or missing value gives `undefined`, so the screen shows the name only.
 */
export function employeeIdLabel(hrEmployeeNo: string | undefined): string | undefined {
  if (hrEmployeeNo === undefined || hrEmployeeNo.trim() === '') return undefined;
  return `EMP-${hrEmployeeNo}`;
}

/** Up to two initials of the short name, for the decorative avatar. */
export function nameInitials(shortName: string): string {
  const letters = shortName
    .trim()
    .split(/\s+/)
    .map((word) => [...word][0] ?? '')
    .join('');
  return [...letters].slice(0, 2).join('').toUpperCase();
}
