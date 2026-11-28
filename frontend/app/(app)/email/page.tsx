export default function EmailPage() {
  return (
    <div className="stack">
      <header className="page-head">
        <h1>Weekly email</h1>
      </header>
      <div className="empty">
        <h2>No weekly email yet</h2>
        <p>The weekly note is sent after a crawl. Nothing is queued.</p>
      </div>
    </div>
  );
}