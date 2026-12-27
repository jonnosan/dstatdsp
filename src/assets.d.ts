/** A file as a data: address inside a script, so that the page need not fetch it (its content policy allows no fetch). */
declare module "*?url&inline" {
  const address: string;
  export default address;
}
declare const __VERSION__: string;
declare const __BUILD__: string;
declare const __DEMO_ONLY__: boolean;
