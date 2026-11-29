export function makeProfileAvatar(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x1_0000_0000
  }
  const palettes: ReadonlyArray<readonly [string, string, string]> = [['#d9f47b', '#405a35', '#f6f6ed'], ['#b9d9ff', '#345477', '#fff9ea'], ['#f4c2a3', '#754738', '#f7ead8'], ['#d2c1fa', '#54427d', '#fcf8ea']]
  const palette = palettes[Math.floor(next() * palettes.length)] ?? ['#d9f47b', '#405a35', '#f6f6ed']
  const x = Math.floor(8 + next() * 32)
  const y = Math.floor(8 + next() * 32)
  const radius = Math.floor(7 + next() * 9)
  const rotate = Math.floor(next() * 90)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="24" fill="${palette[0]}"/><circle cx="${x}" cy="${y}" r="${radius}" fill="${palette[1]}"/><path d="M5 38 Q24 ${Math.floor(13 + next() * 25)} 43 10 L48 48H0Z" fill="${palette[2]}" transform="rotate(${rotate} 24 24)"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
