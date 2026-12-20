export function stopWhenShortPage<T>(perPage = 100) {
  return (response: { data: T[] }, done: () => void): T[] => {
    const items = Array.isArray(response.data) ? response.data : [];
    if (items.length < perPage) {
      done();
    }
    return items;
  };
}
