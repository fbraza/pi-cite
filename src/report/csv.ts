/**
 * The output of Python's csv.DictWriter with the default "excel" dialect: QUOTE_MINIMAL, doubled
 * quotes and CRLF line endings. Header order comes from the first row's keys.
 */
function csvField(value: unknown, onlyField: boolean): string {
  const text = value === undefined || value === null
    ? ""
    : Array.isArray(value)
      ? value.join("; ")
      : typeof value === "boolean"
        ? (value ? "True" : "False")
        : String(value);
  // Python quotes a lone empty field so the row is not read back as a blank line.
  if (onlyField && text === "") return '""';
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(rows: readonly Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]!);
  const line = (values: unknown[]) => values.map((value) => csvField(value, values.length === 1)).join(",") + "\r\n";
  return line(headers) + rows.map((row) => line(headers.map((header) => row[header]))).join("");
}
