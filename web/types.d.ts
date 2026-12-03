// The web version's welcome drawing, which the build (esbuild.config.mjs WEB) loads as the JSON it is.
declare module '*.excalidraw' {
  const drawing: unknown;
  export default drawing;
}
