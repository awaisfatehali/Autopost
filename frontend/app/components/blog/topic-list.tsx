export function TopicList({ topics, onWrite }: { topics: string[]; onWrite: (topic: string) => void }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {topics.map((topic) => (
        <li key={topic} className="flex min-w-0 items-center gap-3">
          <span className="min-w-0 flex-1 break-words text-sm text-[var(--text)]">{topic}</span>
          <button type="button" className="btn btn-secondary min-h-11 shrink-0" onClick={() => onWrite(topic)}>Write this</button>
        </li>
      ))}
    </ul>
  );
}
