export function parseRange(value) {
  return String(value)
    .split(",")
    .map((part) => {
      const [start, end] = part.trim().split("-").map(Number);
      const values = [];
      for (let current = start; current < end; current += 1) values.push(current);
      return values;
    })
    .flat();
}
