// What `vite/client` declares for an app: a CSS module's class names by their source names.
declare module "*.module.css" {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}
