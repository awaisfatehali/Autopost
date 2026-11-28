import { Pill } from "../components/pill";

export function Soon({ title, body }: { title: string; body: string }) {
  return (
    <div className="stack">
      <div className="row">
        <h1>{title}</h1>
        <Pill tone="improve">Coming soon</Pill>
      </div>
      <section className="panel">
        <p>{body}</p>
      </section>
    </div>
  );
}
