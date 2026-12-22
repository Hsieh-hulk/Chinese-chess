/** Local storage that may be blocked by the browser; what cannot be kept lasts as long as the page. */
export const storage = {
  read(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch (error) {
      console.warn(`Cannot read ${key}`, error);
      return null;
    }
  },
  /** Null removes the entry. */
  write(key: string, value: string | null): void {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (error) {
      console.warn(`Cannot save ${key}`, error);
    }
  },
};
