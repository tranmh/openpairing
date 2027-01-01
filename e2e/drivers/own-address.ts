/**
 * Headers with an address of their own: a whole suite registers from one
 * machine, more than the server takes from one address in 15 minutes.
 */
export function fromOwnAddress(headers: Record<string, string>): Record<string, string> {
  const part = () => Math.floor(Math.random() * 255);
  return { ...headers, "X-Forwarded-For": `10.${part()}.${part()}.${part()}` };
}
