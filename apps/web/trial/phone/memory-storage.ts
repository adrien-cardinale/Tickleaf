/** localStorage or sessionStorage of one phone. The two phones share an origin: the real ones would mix them up. */
export function memoryStorage(values: Map<string, string>): Storage {
  return {
    get length() {
      return values.size
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(String(key)) ?? null,
    setItem: (key, value) => void values.set(String(key), String(value)),
    removeItem: (key) => void values.delete(String(key)),
    clear: () => values.clear(),
  }
}
