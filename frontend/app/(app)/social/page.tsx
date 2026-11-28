import Link from "next/link";

export default function SocialPage() {
  return (
    <div className="stack">
      <header className="page-head">
        <h1>Social</h1>
      </header>
      <div className="empty">
        <h2>Social drafts are not available yet</h2>
        <p>Handles are stored on the client profile. Drafting starts in a later phase.</p>
        <p><Link href="/profile">Open the client profile</Link></p>
      </div>
    </div>
  );
}
