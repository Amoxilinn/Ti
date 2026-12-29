import sourceMap from 'json-source-map'
export function readJson(source: string, lines: Map<string, number>) {
  JSON.parse(source) // Enforce native JSON grammar before building source locations.
  const parsed = sourceMap.parse(source)
  for (const [key, v] of Object.entries(parsed.pointers))
    lines.set(key.slice(1).replaceAll('/', '.'), v.value.line + 1)
  return parsed.data
}
