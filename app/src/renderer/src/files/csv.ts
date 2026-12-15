export interface Table {
  rows: string[][];
  more: number;
}

export function parseCsv(text: string, delimiter: string, maxRows = 1000): Table {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let total = 0;
  const endRow = () => {
    row.push(field);
    field = "";
    if (!(row.length === 1 && row[0] === "")) {
      total++;
      if (rows.length < maxRows) rows.push(row);
    }
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) { row.push(field); field = ""; }
    else if (c === "\n") endRow();
    else if (c !== "\r") field += c;
  }
  if (field !== "" || row.length) endRow();
  return { rows, more: total - rows.length };
}

export const delimiterFor = (path: string, firstLine: string): string => {
  if (path.toLowerCase().endsWith(".tsv")) return "\t";
  const count = (ch: string) => firstLine.split(ch).length;
  return count(";") > count(",") ? ";" : ",";
};
