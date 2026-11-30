export async function resolve(specifier, context, nextResolve) {
  const query = specifier.indexOf('?');
  if (query !== -1 && (specifier.startsWith('./') || specifier.startsWith('../'))) {
    return nextResolve(specifier.slice(0, query), context);
  }
  return nextResolve(specifier, context);
}
