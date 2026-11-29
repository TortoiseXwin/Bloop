declare module '*.module.css' {
  const classes: Record<string, string>;
  export default classes;
}

interface ImportMeta {
  readonly env: Record<string, string | undefined>;
}