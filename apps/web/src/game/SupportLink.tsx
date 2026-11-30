/** The optional tip page. A plain link in a new tab: nothing is loaded from Ko-fi, so the site's CSP is unchanged. */
export const KOFI_URL = "https://ko-fi.com/markwickens";

export function SupportLink({ children = "Support the game on Ko-fi" }: { children?: React.ReactNode }) {
  return (
    <a className="scv-support" href={KOFI_URL} target="_blank" rel="noopener noreferrer" data-testid="support-link">
      {children}
    </a>
  );
}
