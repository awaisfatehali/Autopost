import { APP_NAME } from "../config";

export function SiteFooter() {
  return (
    <footer className="site-foot">
      <p><span className="site-foot-name">{APP_NAME}</span> · © {new Date().getFullYear()}</p>
      <p>Private workspace for one client site.</p>
    </footer>
  );
}
