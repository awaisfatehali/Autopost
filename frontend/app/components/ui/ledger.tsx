"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";

export type LedgerColumn<T> = {
  key: string;
  label: string;
  sort?: (row: T) => string | number;
  render: (row: T) => ReactNode;
};

export function Ledger<T>({
  rows,
  columns,
  rowKey,
  pageSize = 5,
  expanded,
}: {
  rows: T[];
  columns: LedgerColumn<T>[];
  rowKey: (row: T) => string;
  pageSize?: number;
  expanded?: (row: T) => ReactNode;
}) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [direction, setDirection] = useState<"ascending" | "descending">("ascending");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const sorted = useMemo(() => {
    const column = columns.find((item) => item.key === sortKey);
    if (!column?.sort) return rows;
    const copy = [...rows];
    copy.sort((a, b) => {
      const left = column.sort?.(a);
      const right = column.sort?.(b);
      if (left === undefined || right === undefined) return 0;
      const result = left < right ? -1 : left > right ? 1 : 0;
      return direction === "ascending" ? result : -result;
    });
    return copy;
  }, [rows, columns, sortKey, direction]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pages - 1);
  const visible = sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);
  return (
    <div className="stack">
      <div className="ledger-wrap">
        <table className="ledger">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col" aria-sort={sortKey === column.key ? direction : "none"}>
                  {column.sort ? (
                    <button
                      type="button"
                      className="sort"
                      onClick={() => {
                        if (sortKey === column.key) {
                          setDirection((value) => value === "ascending" ? "descending" : "ascending");
                          return;
                        }
                        setSortKey(column.key);
                        setDirection("ascending");
                      }}
                    >
                      {column.label}
                    </button>
                  ) : column.label}
                </th>
              ))}
              {expanded ? <th scope="col"><span className="sr-only">Details</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (expanded ? 1 : 0)}>No rows match. Clear the search to see the full list.</td>
              </tr>
            ) : visible.map((row) => {
              const key = rowKey(row);
              const isOpen = open === key;
              return (
                <Fragment key={key}>
                  <tr>
                    {columns.map((column) => <td key={column.key}>{column.render(row)}</td>)}
                    {expanded ? (
                      <td>
                        <button type="button" className="btn btn-quiet" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>
                          {isOpen ? "Hide details" : "Show details"}
                        </button>
                      </td>
                    ) : null}
                  </tr>
                  {expanded && isOpen ? (
                    <tr>
                      <td colSpan={columns.length + 1}>{expanded(row)}</td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <button type="button" className="btn btn-secondary" disabled={safePage === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Previous page</button>
        <span>Page {safePage + 1} of {pages}</span>
        <button type="button" className="btn btn-secondary" disabled={safePage >= pages - 1} onClick={() => setPage((value) => value + 1)}>Next page</button>
      </div>
    </div>
  );
}
