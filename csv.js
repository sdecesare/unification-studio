"use strict";

function parseCsv(input) {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  let closed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === "," || char === "\n") {
      row.push(value);
      value = "";
      closed = false;
      if (char === "\n") {
        rows.push(row);
        row = [];
      }
    } else if (closed) {
      throw Error("A closing quote must be followed by a comma or line break.");
    } else if (char === '"') {
      if (value) throw Error("Quotes inside an unquoted field must be escaped.");
      quoted = true;
    } else {
      value += char;
    }
  }
  if (quoted) throw Error("The CSV ends inside a quoted field.");
  if (row.length || value || closed) rows.push([...row, value]);
  if (!rows.length) throw Error("The CSV is empty.");
  if (rows.some(item => item.length !== rows[0].length)) {
    throw Error("Every CSV row must have the same number of fields.");
  }
  return rows;
}
